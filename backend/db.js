const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const sqlite3 = require("sqlite3");
const { open } = require("sqlite");
const { Pool } = require("pg");
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const {
  CANONICAL_STATIONS_META,
  CANONICAL_STATIONS,
  STATION_REGIONS,
  STATION_NAMES,
  DAY_NAMES_VN,
  REGION_LABELS_VN,
  PRIZE_ORDER,
  PRIZE_STRUCTURES,
  TAX_THRESHOLD_VND,
  TAX_RATE,
  TICKET_PRICE_VND,
  resolveCanonicalStation,
  computePrizeTax,
  getTheoreticalRegionEV,
} = require("./metadata");

dayjs.extend(utc);

// Auto-load root .env locally (zero extra dependency; Vercel injects env vars natively)
(function loadDotEnv() {
  if (process.env.DATABASE_URL) return;
  const envPaths = [path.join(__dirname, "../.env"), path.join(__dirname, ".env")];
  for (const p of envPaths) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
      if (key && !process.env[key]) process.env[key] = val;
    }
  }
})();

const DATABASE_URL = process.env.DATABASE_URL || "";
const IS_POSTGRES = /^postgres(ql)?:\/\//i.test(DATABASE_URL);
const isVercel = !!process.env.VERCEL;
const SQLITE_PATH = isVercel
  ? "/tmp/lottery.sqlite"
  : path.join(__dirname, "lottery.sqlite");
const SEED_GZ_PATH = path.join(__dirname, "warehouse_seed.sqlite.gz");

function hydrateSqliteSeedIfNeeded() {
  if (IS_POSTGRES) return;
  try {
    if (!fs.existsSync(SQLITE_PATH) && fs.existsSync(SEED_GZ_PATH)) {
      const compressed = fs.readFileSync(SEED_GZ_PATH);
      const rawSqlite = zlib.gunzipSync(compressed);
      fs.writeFileSync(SQLITE_PATH, rawSqlite);
      console.log(`[db] Hydrated Star Schema seed -> ${SQLITE_PATH} (${rawSqlite.length} bytes)`);
    }
  } catch (err) {
    console.error("[db] Seed hydration warning:", err.message);
  }
}

let adapter = null;
let initPromise = null;

function toPgParams(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

/* ─────────── Exact Chi-Square Survival Function Q(df/2, chi2/2) ─────────── */

function logGamma(z) {
  const g = 7;
  const c = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) {
    x += c[i] / (z + i);
  }
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

function gammaIncompleteUpper(a, x) {
  if (x <= 0) return 1.0;
  if (x < a + 1.0) {
    // Series representation for P(a, x), return 1 - P(a, x)
    let ap = a;
    let sum = 1.0 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1.0;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-13) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }
  // Lentz continued fraction for Q(a, x)
  const FPMIN = 1e-30;
  let b = x + 1.0 - a;
  let c = 1.0 / FPMIN;
  let d = 1.0 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2.0;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1.0) < 1e-13) break;
  }
  const q = Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
  return Math.max(0, Math.min(1, q));
}

function chiSquarePValue(chi2, df) {
  if (df <= 0 || chi2 < 0 || !Number.isFinite(chi2)) return 1.0;
  return gammaIncompleteUpper(df / 2.0, chi2 / 2.0);
}

/* ─────────── Dual Database Adapter (PostgreSQL & SQLite) ─────────── */

async function createAdapter() {
  if (IS_POSTGRES) {
    const isLocal = DATABASE_URL.includes("localhost") || DATABASE_URL.includes("127.0.0.1");
    const pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
    });

    return {
      engine: "postgresql",
      async exec(sql) {
        await pool.query(sql);
      },
      async run(sql, params = []) {
        const res = await pool.query(toPgParams(sql), params);
        return { changes: res.rowCount || 0 };
      },
      async all(sql, params = []) {
        const res = await pool.query(toPgParams(sql), params);
        return res.rows;
      },
      async get(sql, params = []) {
        const res = await pool.query(toPgParams(sql), params);
        return res.rows[0] || null;
      },
      async transaction(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const tx = {
            run: async (sql, params = []) => {
              const r = await client.query(toPgParams(sql), params);
              return { changes: r.rowCount || 0 };
            },
            all: async (sql, params = []) => {
              const r = await client.query(toPgParams(sql), params);
              return r.rows;
            },
            get: async (sql, params = []) => {
              const r = await client.query(toPgParams(sql), params);
              return r.rows[0] || null;
            },
          };
          const out = await fn(tx);
          await client.query("COMMIT");
          return out;
        } catch (err) {
          await client.query("ROLLBACK");
          throw err;
        } finally {
          client.release();
        }
      },
    };
  }

  hydrateSqliteSeedIfNeeded();
  const sqliteConn = await open({
    filename: SQLITE_PATH,
    driver: sqlite3.Database,
  });
  await sqliteConn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

  return {
    engine: "sqlite",
    async exec(sql) {
      await sqliteConn.exec(sql);
    },
    async run(sql, params = []) {
      return sqliteConn.run(sql, params);
    },
    async all(sql, params = []) {
      return sqliteConn.all(sql, params);
    },
    async get(sql, params = []) {
      return (await sqliteConn.get(sql, params)) || null;
    },
    async transaction(fn) {
      await sqliteConn.exec("BEGIN TRANSACTION");
      try {
        const out = await fn(sqliteConn);
        await sqliteConn.exec("COMMIT");
        return out;
      } catch (err) {
        await sqliteConn.exec("ROLLBACK");
        throw err;
      }
    },
  };
}

function buildDateDimensionRow(dateStr) {
  const d = dayjs(dateStr);
  const dow = d.day();
  const month = d.month() + 1;
  return {
    date_key: dateStr,
    day_of_week: dow,
    day_name_vn: DAY_NAMES_VN[dow],
    day_of_month: d.date(),
    month,
    quarter: Math.ceil(month / 3),
    year: d.year(),
    is_weekend: dow === 0 || dow === 6 ? 1 : 0,
  };
}

async function ensureDateRow(tx, dateStr) {
  const row = buildDateDimensionRow(dateStr);
  await tx.run(
    `INSERT INTO dim_date (date_key, day_of_week, day_name_vn, day_of_month, month, quarter, year, is_weekend)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (date_key) DO NOTHING`,
    [
      row.date_key,
      row.day_of_week,
      row.day_name_vn,
      row.day_of_month,
      row.month,
      row.quarter,
      row.year,
      row.is_weekend,
    ]
  );
}

function deriveNumberAttributes(rawNumber) {
  const s = String(rawNumber).trim();
  const loto = s.slice(-2).padStart(2, "0");
  const head = Number(loto[0]) || 0;
  const tail = Number(loto[1]) || 0;
  let digitSum = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i) - 48;
    if (code >= 0 && code <= 9) digitSum += code;
  }
  return { winning_number: s, last_2_digits: loto, head_digit: head, tail_digit: tail, digit_sum: digitSum };
}

async function seedDimensions(conn) {
  await conn.transaction(async (tx) => {
    for (const st of CANONICAL_STATIONS_META) {
      await tx.run(
        `INSERT INTO dim_station (station_code, station_name, region, region_name_vn, schedule_days)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (station_code) DO UPDATE SET
           station_name = EXCLUDED.station_name,
           region = EXCLUDED.region,
           region_name_vn = EXCLUDED.region_name_vn,
           schedule_days = EXCLUDED.schedule_days`,
        [st.code, st.name, st.region, REGION_LABELS_VN[st.region], st.days.join(",")]
      );
    }

    for (const [region, tiers] of Object.entries(PRIZE_STRUCTURES)) {
      for (const tier of tiers) {
        await tx.run(
          `INSERT INTO dim_prize_structure (
             region, prize_code, prize_name_vn, prize_rank,
             expected_draws, digit_length, prize_amount_vnd, tax_threshold_vnd, tax_rate
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (region, prize_code) DO UPDATE SET
             prize_name_vn = EXCLUDED.prize_name_vn,
             prize_rank = EXCLUDED.prize_rank,
             expected_draws = EXCLUDED.expected_draws,
             digit_length = EXCLUDED.digit_length,
             prize_amount_vnd = EXCLUDED.prize_amount_vnd`,
          [
            region,
            tier.code,
            tier.name,
            tier.rank,
            tier.draws,
            tier.digits,
            tier.amount,
            TAX_THRESHOLD_VND,
            TAX_RATE,
          ]
        );
      }
    }
  });
}

async function migrateLegacySqliteIfNeeded(conn) {
  if (conn.engine !== "sqlite") return;
  const legacy = await conn.get(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='lottery_results'"
  );
  if (!legacy) return;

  const existingFacts = await conn.get("SELECT COUNT(*) AS cnt FROM fact_draw_results");
  if (existingFacts && Number(existingFacts.cnt) > 0) return;

  const legacyRows = await conn.all(
    "SELECT date, station, prize, number, created_at FROM lottery_results ORDER BY id ASC"
  );
  if (legacyRows.length === 0) return;

  // Group by canonical (date, station, prize) so alias duplicates like xsct + xscantho are merged cleanly
  const grouped = new Map();
  for (const r of legacyRows) {
    const canonical = resolveCanonicalStation(r.station);
    if (!CANONICAL_STATIONS.includes(canonical)) continue;
    const key = `${r.date}|${canonical}`;
    if (!grouped.has(key)) {
      grouped.set(key, { date: r.date, station: canonical, sourceStation: r.station, prizes: {} });
    }
    const entry = grouped.get(key);
    // Keep rows from the first station variant encountered for that (date, canonical)
    if (entry.sourceStation !== r.station) continue;
    if (!entry.prizes[r.prize]) entry.prizes[r.prize] = [];
    entry.prizes[r.prize].push(String(r.number).trim());
  }

  for (const entry of grouped.values()) {
    await saveResults(entry.date, entry.station, entry.prizes);
  }
}

async function initDb() {
  if (adapter) return adapter;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const conn = await createAdapter();
    const autoPk =
      conn.engine === "postgresql" ? "BIGSERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
    const bigIntType = conn.engine === "postgresql" ? "BIGINT" : "INTEGER";
    const viewPrefix =
      conn.engine === "postgresql" ? "CREATE OR REPLACE VIEW" : "CREATE VIEW IF NOT EXISTS";

    await conn.exec(`
      CREATE TABLE IF NOT EXISTS dim_date (
        date_key        TEXT PRIMARY KEY,
        day_of_week     INTEGER NOT NULL,
        day_name_vn     TEXT NOT NULL,
        day_of_month    INTEGER NOT NULL,
        month           INTEGER NOT NULL,
        quarter         INTEGER NOT NULL,
        year            INTEGER NOT NULL,
        is_weekend      INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS dim_station (
        station_code    TEXT PRIMARY KEY,
        station_name    TEXT NOT NULL,
        region          TEXT NOT NULL,
        region_name_vn  TEXT NOT NULL,
        schedule_days   TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS dim_prize_structure (
        region              TEXT NOT NULL,
        prize_code          TEXT NOT NULL,
        prize_name_vn       TEXT NOT NULL,
        prize_rank          INTEGER NOT NULL,
        expected_draws      INTEGER NOT NULL,
        digit_length        INTEGER NOT NULL,
        prize_amount_vnd    ${bigIntType} NOT NULL,
        tax_threshold_vnd   ${bigIntType} NOT NULL DEFAULT 10000000,
        tax_rate            REAL NOT NULL DEFAULT 0.10,
        PRIMARY KEY (region, prize_code)
      );

      CREATE TABLE IF NOT EXISTS fact_draw_results (
        draw_id         ${autoPk},
        date_key        TEXT NOT NULL REFERENCES dim_date(date_key),
        station_code    TEXT NOT NULL REFERENCES dim_station(station_code),
        region          TEXT NOT NULL,
        prize_code      TEXT NOT NULL,
        draw_seq        INTEGER NOT NULL,
        winning_number  TEXT NOT NULL,
        last_2_digits   TEXT NOT NULL,
        head_digit      INTEGER NOT NULL,
        tail_digit      INTEGER NOT NULL,
        digit_sum       INTEGER NOT NULL,
        ingested_at     TEXT NOT NULL,
        UNIQUE (date_key, station_code, prize_code, draw_seq)
      );

      CREATE INDEX IF NOT EXISTS idx_fact_draw_date_station
        ON fact_draw_results(date_key, station_code);

      CREATE INDEX IF NOT EXISTS idx_fact_draw_region_loto
        ON fact_draw_results(region, last_2_digits, date_key);

      CREATE INDEX IF NOT EXISTS idx_fact_draw_station_loto
        ON fact_draw_results(station_code, last_2_digits, date_key);

      CREATE TABLE IF NOT EXISTS fact_ticket_checks (
        check_id        ${autoPk},
        checked_at      TEXT NOT NULL,
        checked_hour_vn INTEGER NOT NULL,
        date_key        TEXT NOT NULL,
        station_code    TEXT NOT NULL,
        region          TEXT NOT NULL,
        ticket_length   INTEGER NOT NULL,
        last_2_digits   TEXT NOT NULL,
        ticket_qty      INTEGER NOT NULL DEFAULT 1,
        is_hit          INTEGER NOT NULL,
        best_prize      TEXT,
        payout_gross    ${bigIntType} NOT NULL DEFAULT 0,
        latency_ms      INTEGER NOT NULL DEFAULT 0
      );

      CREATE INDEX IF NOT EXISTS idx_fact_checks_checked_at
        ON fact_ticket_checks(checked_at);

      CREATE INDEX IF NOT EXISTS idx_fact_checks_loto
        ON fact_ticket_checks(last_2_digits);

      CREATE TABLE IF NOT EXISTS etl_pipeline_runs (
        run_id              ${autoPk},
        run_mode            TEXT NOT NULL,
        started_at          TEXT NOT NULL,
        finished_at         TEXT NOT NULL,
        date_from           TEXT NOT NULL,
        date_to             TEXT NOT NULL,
        pages_fetched       INTEGER NOT NULL DEFAULT 0,
        stations_validated  INTEGER NOT NULL DEFAULT 0,
        rows_upserted       INTEGER NOT NULL DEFAULT 0,
        dq_anomalies        INTEGER NOT NULL DEFAULT 0,
        status              TEXT NOT NULL,
        notes               TEXT
      );

      CREATE TABLE IF NOT EXISTS analytics_randomness_audit (
        scope_type      TEXT NOT NULL,
        scope_key       TEXT NOT NULL,
        scope_label     TEXT NOT NULL,
        total_draws     INTEGER NOT NULL,
        distinct_days   INTEGER NOT NULL,
        chi2_loto_100   REAL NOT NULL,
        p_value_loto    REAL NOT NULL,
        chi2_tail_10    REAL NOT NULL,
        p_value_tail    REAL NOT NULL,
        is_uniform_95   INTEGER NOT NULL,
        hottest_loto    TEXT NOT NULL,
        coldest_loto    TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        PRIMARY KEY (scope_type, scope_key)
      );

      ${viewPrefix} vw_dq_station_completeness AS
      WITH expected_per_region AS (
        SELECT region, SUM(expected_draws) AS expected_total_draws
        FROM dim_prize_structure
        GROUP BY region
      ),
      actual_per_station_day AS (
        SELECT
          f.date_key,
          f.station_code,
          s.station_name,
          f.region,
          COUNT(*) AS actual_draws,
          COUNT(DISTINCT f.winning_number) AS distinct_numbers
        FROM fact_draw_results f
        JOIN dim_station s ON s.station_code = f.station_code
        GROUP BY f.date_key, f.station_code, s.station_name, f.region
      )
      SELECT
        a.date_key,
        a.station_code,
        a.station_name,
        a.region,
        a.actual_draws,
        e.expected_total_draws,
        (a.actual_draws - a.distinct_numbers) AS duplicate_numbers_preserved,
        CASE WHEN a.actual_draws = e.expected_total_draws THEN 1 ELSE 0 END AS is_dq_valid
      FROM actual_per_station_day a
      JOIN expected_per_region e ON e.region = a.region;

      ${viewPrefix} vw_station_loto_gaps AS
      WITH station_draw_sessions AS (
        SELECT
          station_code,
          date_key,
          DENSE_RANK() OVER (PARTITION BY station_code ORDER BY date_key ASC) AS session_seq
        FROM (SELECT DISTINCT station_code, date_key FROM fact_draw_results) d
      ),
      loto_appearances AS (
        SELECT DISTINCT
          f.station_code,
          f.region,
          f.last_2_digits,
          f.date_key,
          s.session_seq
        FROM fact_draw_results f
        JOIN station_draw_sessions s
          ON s.station_code = f.station_code AND s.date_key = f.date_key
      )
      SELECT
        station_code,
        region,
        last_2_digits,
        date_key,
        session_seq,
        LAG(date_key) OVER (
          PARTITION BY station_code, last_2_digits ORDER BY session_seq ASC
        ) AS prev_seen_date,
        (session_seq - LAG(session_seq) OVER (
          PARTITION BY station_code, last_2_digits ORDER BY session_seq ASC
        ) - 1) AS missed_sessions_gap
      FROM loto_appearances;
    `);

    await seedDimensions(conn);
    adapter = conn;
    await migrateLegacySqliteIfNeeded(conn);
    return conn;
  })();

  return initPromise;
}

/* ─────────── Transactional Write & Core Ticket Checking ─────────── */

async function saveResults(date, station, resultsMap) {
  const conn = await initDb();
  const canonicalStation = resolveCanonicalStation(station);
  if (!CANONICAL_STATIONS.includes(canonicalStation)) {
    throw new Error(`Unknown canonical station: ${canonicalStation}`);
  }
  const region = STATION_REGIONS[canonicalStation] || "nam";
  const now = dayjs().utc().format("YYYY-MM-DD HH:mm:ss");

  return conn.transaction(async (tx) => {
    await ensureDateRow(tx, date);

    // Idempotent replacement for (date, canonicalStation) — NO 30-day historical purge!
    await tx.run(
      "DELETE FROM fact_draw_results WHERE date_key = ? AND station_code = ?",
      [date, canonicalStation]
    );

    let inserted = 0;
    for (const [prizeCode, numbers] of Object.entries(resultsMap || {})) {
      if (!Array.isArray(numbers)) continue;
      for (let i = 0; i < numbers.length; i++) {
        const attr = deriveNumberAttributes(numbers[i]);
        await tx.run(
          `INSERT INTO fact_draw_results (
             date_key, station_code, region, prize_code, draw_seq,
             winning_number, last_2_digits, head_digit, tail_digit, digit_sum, ingested_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            date,
            canonicalStation,
            region,
            prizeCode,
            i + 1,
            attr.winning_number,
            attr.last_2_digits,
            attr.head_digit,
            attr.tail_digit,
            attr.digit_sum,
            now,
          ]
        );
        inserted += 1;
      }
    }
    return inserted;
  });
}

async function saveRegionalResults(date, stationsMap) {
  let totalInserted = 0;
  for (const [stCode, prizes] of Object.entries(stationsMap || {})) {
    if (Object.keys(prizes).length > 0) {
      totalInserted += await saveResults(date, stCode, prizes);
    }
  }
  return totalInserted;
}

/**
 * Pure domain evaluator shared between single ticket checks and multi-year historical backtesting.
 * Counts multiple hits within the same prize tier accurately (e.g. duplicate G7 draws).
 */
function evaluateTicketAgainstPrizes(region, ticketStr, prizesMap) {
  const ticket = String(ticketStr).trim();
  const prizeCounts = {};
  const addHit = (p) => {
    prizeCounts[p] = (prizeCounts[p] || 0) + 1;
  };

  const dbNumbers = prizesMap.DB || [];
  const dbNumber = dbNumbers[0] ? String(dbNumbers[0]).trim() : null;

  if (dbNumber) {
    if (ticket === dbNumber) {
      addHit("DB");
    } else if (region === "bac") {
      if (ticket.length === 5 && dbNumber.length === 5) {
        if (ticket.slice(1) === dbNumber.slice(1) && ticket[0] !== dbNumber[0]) {
          addHit("SubDB");
        } else if (ticket.slice(3) === dbNumber.slice(3)) {
          addHit("KK");
        }
      }
    } else if (ticket.length === 6 && dbNumber.length === 6) {
      if (ticket.slice(1) === dbNumber.slice(1) && ticket[0] !== dbNumber[0]) {
        addHit("SubDB");
      } else if (ticket[0] === dbNumber[0]) {
        let diffCount = 0;
        for (let i = 1; i < 6; i++) {
          if (ticket[i] !== dbNumber[i]) diffCount++;
        }
        if (diffCount === 1) {
          addHit("KK");
        }
      }
    }
  }

  const mainCategories =
    region === "bac"
      ? ["G1", "G2", "G3", "G4", "G5", "G6", "G7"]
      : ["G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8"];

  for (const prize of mainCategories) {
    const list = prizesMap[prize] || [];
    for (const num of list) {
      const resultNumber = String(num).trim();
      if (ticket.length >= resultNumber.length && ticket.endsWith(resultNumber)) {
        addHit(prize);
      }
    }
  }

  const matchedKeys = Object.keys(prizeCounts);
  if (matchedKeys.length === 0) {
    return { hit: false, prizes: [], prizeCounts: {}, grossAmount: 0, taxAmount: 0, netAmount: 0 };
  }

  const amountLookup = {};
  for (const t of PRIZE_STRUCTURES[region] || PRIZE_STRUCTURES.nam) {
    amountLookup[t.code] = t.amount;
  }

  const sortedUnique = PRIZE_ORDER.filter((p) => prizeCounts[p] > 0);
  // Expand prizes list if a single ticket won multiple instances of the same prize tier
  const expandedPrizes = [];
  let grossAmount = 0;
  let taxAmount = 0;

  for (const p of sortedUnique) {
    const count = prizeCounts[p];
    const unitAmt = amountLookup[p] || 0;
    const unitTax = computePrizeTax(unitAmt);
    for (let c = 0; c < count; c++) {
      expandedPrizes.push(p);
      grossAmount += unitAmt;
      taxAmount += unitTax;
    }
  }

  return {
    hit: true,
    best_prize: sortedUnique[0],
    prizes: expandedPrizes,
    prizeCounts,
    grossAmount,
    taxAmount,
    netAmount: grossAmount - taxAmount,
  };
}

async function getResultsByDateStation(date, station) {
  const conn = await initDb();
  const canonicalStation = resolveCanonicalStation(station);
  const rows = await conn.all(
    `SELECT prize_code, winning_number
     FROM fact_draw_results
     WHERE date_key = ? AND station_code = ?
     ORDER BY prize_code ASC, draw_seq ASC`,
    [date, canonicalStation]
  );

  const map = {};
  for (const prize of PRIZE_ORDER) {
    map[prize] = [];
  }
  for (const row of rows) {
    if (!map[row.prize_code]) map[row.prize_code] = [];
    map[row.prize_code].push(String(row.winning_number));
  }
  return map;
}

async function checkNumber(date, station, number) {
  const canonicalStation = resolveCanonicalStation(station);
  const region = STATION_REGIONS[canonicalStation] || "nam";
  const prizes = await getResultsByDateStation(date, canonicalStation);
  const evalRes = evaluateTicketAgainstPrizes(region, number, prizes);

  if (!evalRes.hit) {
    return { hit: false };
  }
  return {
    hit: true,
    best_prize: evalRes.best_prize,
    prizes: evalRes.prizes,
  };
}

async function logTicketCheck({
  date,
  station,
  number,
  quantity = 1,
  hit = false,
  bestPrize = null,
  payoutGross = 0,
  latencyMs = 0,
}) {
  try {
    const conn = await initDb();
    const canonicalStation = resolveCanonicalStation(station);
    const region = STATION_REGIONS[canonicalStation] || "nam";
    const cleanNum = String(number || "").trim();
    if (cleanNum.length < 2) return;

    const nowVn = dayjs().utcOffset(7);
    const loto = cleanNum.slice(-2).padStart(2, "0");

    await conn.run(
      `INSERT INTO fact_ticket_checks (
         checked_at, checked_hour_vn, date_key, station_code, region,
         ticket_length, last_2_digits, ticket_qty, is_hit, best_prize, payout_gross, latency_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        dayjs().utc().toISOString(),
        nowVn.hour(),
        date,
        canonicalStation,
        region,
        cleanNum.length,
        loto,
        Math.max(1, Number(quantity) || 1),
        hit ? 1 : 0,
        bestPrize || null,
        payoutGross,
        Math.max(0, Math.round(latencyMs)),
      ]
    );
  } catch (err) {
    // Non-blocking telemetry: never fail user ticket check if event logging errors
    console.error("[telemetry] failed to log check:", err.message);
  }
}

/* ─────────── DA / DE Warehouse Analytics Queries ─────────── */

async function getWarehouseOverview() {
  const conn = await initDb();
  const summary = await conn.get(`
    SELECT
      COUNT(*) AS total_draws,
      COUNT(DISTINCT date_key) AS total_days,
      COUNT(DISTINCT station_code) AS active_stations,
      MIN(date_key) AS min_date,
      MAX(date_key) AS max_date
    FROM fact_draw_results
  `);

  const dqSummary = await conn.get(`
    SELECT
      COUNT(*) AS total_station_sessions,
      SUM(is_dq_valid) AS valid_sessions,
      SUM(duplicate_numbers_preserved) AS duplicates_preserved
    FROM vw_dq_station_completeness
  `);

  const regionBreakdown = await conn.all(`
    SELECT
      region,
      COUNT(*) AS draws,
      COUNT(DISTINCT date_key) AS days,
      COUNT(DISTINCT station_code) AS stations
    FROM fact_draw_results
    GROUP BY region
    ORDER BY draws DESC
  `);

  const latestRun = await conn.get(`
    SELECT
      run_id, run_mode, started_at, finished_at, date_from, date_to,
      pages_fetched, stations_validated, rows_upserted, dq_anomalies, status, notes
    FROM etl_pipeline_runs
    ORDER BY run_id DESC
    LIMIT 1
  `);

  const recentRuns = await conn.all(`
    SELECT
      run_id, run_mode, started_at, finished_at, date_from, date_to,
      pages_fetched, stations_validated, rows_upserted, dq_anomalies, status
    FROM etl_pipeline_runs
    ORDER BY run_id DESC
    LIMIT 6
  `);

  const checksCountRow = await conn.get(`SELECT COUNT(*) AS cnt FROM fact_ticket_checks`);

  const totalSessions = Number(dqSummary?.total_station_sessions || 0);
  const validSessions = Number(dqSummary?.valid_sessions || 0);
  const dqPassRatePct =
    totalSessions > 0 ? Number(((validSessions / totalSessions) * 100).toFixed(2)) : 100;

  return {
    storageEngine: conn.engine === "postgresql" ? "Cloud PostgreSQL (Star Schema)" : "SQLite Warehouse (Star Schema)",
    totalDraws: Number(summary?.total_draws || 0),
    totalDays: Number(summary?.total_days || 0),
    activeStations: Number(summary?.active_stations || 0),
    minDate: summary?.min_date || null,
    maxDate: summary?.max_date || null,
    totalStationSessions: totalSessions,
    validStationSessions: validSessions,
    dqPassRatePct,
    duplicatesPreserved: Number(dqSummary?.duplicates_preserved || 0),
    totalUserChecks: Number(checksCountRow?.cnt || 0),
    regionBreakdown: regionBreakdown.map((r) => ({
      region: r.region,
      label: REGION_LABELS_VN[r.region] || r.region,
      draws: Number(r.draws),
      days: Number(r.days),
      stations: Number(r.stations),
      theoreticalEv: getTheoreticalRegionEV(r.region),
    })),
    latestEtlRun: latestRun || null,
    recentEtlRuns: recentRuns,
  };
}

async function getRandomnessAndHeatmap({ region = "nam", station = "" } = {}) {
  const conn = await initDb();
  const canonicalStation = station ? resolveCanonicalStation(station) : "";
  const filterByStation = canonicalStation && CANONICAL_STATIONS.includes(canonicalStation);

  const whereClause = filterByStation ? "WHERE station_code = ?" : "WHERE region = ?";
  const params = [filterByStation ? canonicalStation : region];

  const lotoRows = await conn.all(
    `SELECT
       last_2_digits,
       COUNT(*) AS cnt,
       MAX(date_key) AS last_seen
     FROM fact_draw_results
     ${whereClause}
     GROUP BY last_2_digits`,
    params
  );

  const spanRow = await conn.get(
    `SELECT
       COUNT(*) AS total_draws,
       COUNT(DISTINCT date_key) AS distinct_days,
       MIN(date_key) AS min_date,
       MAX(date_key) AS max_date
     FROM fact_draw_results
     ${whereClause}`,
    params
  );

  const totalDraws = Number(spanRow?.total_draws || 0);
  const expectedPerLoto = totalDraws / 100.0;
  const countsMap = new Map();
  const lastSeenMap = new Map();
  for (const r of lotoRows) {
    countsMap.set(String(r.last_2_digits).padStart(2, "0"), Number(r.cnt));
    lastSeenMap.set(String(r.last_2_digits).padStart(2, "0"), r.last_seen);
  }

  const headCounts = Array(10).fill(0);
  const tailCounts = Array(10).fill(0);
  const cells = [];
  let chi2Loto = 0;

  for (let n = 0; n < 100; n++) {
    const loto = String(n).padStart(2, "0");
    const head = Math.floor(n / 10);
    const tail = n % 10;
    const obs = countsMap.get(loto) || 0;
    headCounts[head] += obs;
    tailCounts[tail] += obs;

    const comp = expectedPerLoto > 0 ? ((obs - expectedPerLoto) ** 2) / expectedPerLoto : 0;
    chi2Loto += comp;

    cells.push({
      loto,
      head,
      tail,
      count: obs,
      expected: Number(expectedPerLoto.toFixed(2)),
      pct: totalDraws > 0 ? Number(((obs / totalDraws) * 100).toFixed(3)) : 0,
      deviationPct:
        expectedPerLoto > 0
          ? Number((((obs - expectedPerLoto) / expectedPerLoto) * 100).toFixed(1))
          : 0,
      lastSeen: lastSeenMap.get(loto) || null,
    });
  }

  const expectedDigit = totalDraws / 10.0;
  let chi2Head = 0;
  let chi2Tail = 0;
  for (let d = 0; d < 10; d++) {
    if (expectedDigit > 0) {
      chi2Head += ((headCounts[d] - expectedDigit) ** 2) / expectedDigit;
      chi2Tail += ((tailCounts[d] - expectedDigit) ** 2) / expectedDigit;
    }
  }

  const pValueLoto = totalDraws >= 100 ? chiSquarePValue(chi2Loto, 99) : 1.0;
  const pValueHead = totalDraws >= 50 ? chiSquarePValue(chi2Head, 9) : 1.0;
  const pValueTail = totalDraws >= 50 ? chiSquarePValue(chi2Tail, 9) : 1.0;

  const sortedByCount = [...cells].sort((a, b) => b.count - a.count || a.loto.localeCompare(b.loto));
  const topHot = sortedByCount.slice(0, 8);
  const topCold = [...cells]
    .sort((a, b) => a.count - b.count || a.loto.localeCompare(b.loto))
    .slice(0, 8);

  // Station-level Chi-square leaderboard within the chosen region
  const stationAudits = await conn.all(
    `SELECT
       scope_key, scope_label, total_draws, distinct_days,
       chi2_loto_100, p_value_loto, chi2_tail_10, p_value_tail,
       is_uniform_95, hottest_loto, coldest_loto, updated_at
     FROM analytics_randomness_audit
     WHERE scope_type = 'station'
       AND scope_key IN (SELECT station_code FROM dim_station WHERE region = ?)
     ORDER BY p_value_loto ASC`,
    [filterByStation ? STATION_REGIONS[canonicalStation] : region]
  );

  return {
    scope: filterByStation ? "station" : "region",
    scopeKey: filterByStation ? canonicalStation : region,
    scopeLabel: filterByStation
      ? STATION_NAMES[canonicalStation]
      : REGION_LABELS_VN[region] || region,
    totalDraws,
    distinctDays: Number(spanRow?.distinct_days || 0),
    minDate: spanRow?.min_date || null,
    maxDate: spanRow?.max_date || null,
    expectedPerLoto: Number(expectedPerLoto.toFixed(2)),
    chiSquareTest: {
      loto100: {
        df: 99,
        statistic: Number(chi2Loto.toFixed(3)),
        criticalValue95: 123.225,
        pValue: Number(pValueLoto.toFixed(4)),
        isUniform95: pValueLoto >= 0.05,
      },
      head10: {
        df: 9,
        statistic: Number(chi2Head.toFixed(3)),
        criticalValue95: 16.919,
        pValue: Number(pValueHead.toFixed(4)),
        isUniform95: pValueHead >= 0.05,
      },
      tail10: {
        df: 9,
        statistic: Number(chi2Tail.toFixed(3)),
        criticalValue95: 16.919,
        pValue: Number(pValueTail.toFixed(4)),
        isUniform95: pValueTail >= 0.05,
      },
    },
    heatmapCells: cells,
    headDistribution: headCounts.map((cnt, digit) => ({
      digit,
      count: cnt,
      expected: Number(expectedDigit.toFixed(1)),
    })),
    tailDistribution: tailCounts.map((cnt, digit) => ({
      digit,
      count: cnt,
      expected: Number(expectedDigit.toFixed(1)),
    })),
    topHot,
    topCold,
    stationAudits,
  };
}

async function getLoGanAndGamblersFallacy({ region = "nam", station = "" } = {}) {
  const conn = await initDb();
  const defaultStation =
    region === "bac" ? "xsmb" : region === "trung" ? "xsdanang" : "xshcm";
  const canonicalStation =
    station && CANONICAL_STATIONS.includes(resolveCanonicalStation(station))
      ? resolveCanonicalStation(station)
      : defaultStation;
  const stRegion = STATION_REGIONS[canonicalStation] || region;
  const drawsPerSession = stRegion === "bac" ? 27 : 18;
  // Probability a specific 2-digit tail does NOT appear in a single session of M draws
  const missProbPerSession = Math.pow(0.99, drawsPerSession);
  const hitProbPerSession = 1 - missProbPerSession;

  // Fetch ordered distinct session dates for this station
  const sessionRows = await conn.all(
    `SELECT DISTINCT date_key
     FROM fact_draw_results
     WHERE station_code = ?
     ORDER BY date_key ASC`,
    [canonicalStation]
  );
  const totalSessions = sessionRows.length;
  const dateToSeq = new Map();
  sessionRows.forEach((r, idx) => dateToSeq.set(r.date_key, idx + 1));

  // Query all distinct (date_key, last_2_digits) appearances for this station
  const appRows = await conn.all(
    `SELECT DISTINCT date_key, last_2_digits
     FROM fact_draw_results
     WHERE station_code = ?
     ORDER BY date_key ASC`,
    [canonicalStation]
  );

  const appearancesByLoto = new Map();
  for (let i = 0; i < 100; i++) {
    appearancesByLoto.set(String(i).padStart(2, "0"), []);
  }
  for (const r of appRows) {
    const loto = String(r.last_2_digits).padStart(2, "0");
    const seq = dateToSeq.get(r.date_key);
    if (seq && appearancesByLoto.has(loto)) {
      appearancesByLoto.get(loto).push({ seq, date: r.date_key });
    }
  }

  // 1. Current Active Drought ("Lô gan hiện tại") & Historical Max Drought per loto
  const currentDroughts = [];
  const allCompletedGaps = [];

  for (const [loto, list] of appearancesByLoto.entries()) {
    let maxGap = 0;
    let prevSeq = 0;
    for (const item of list) {
      const gap = item.seq - prevSeq - 1;
      if (prevSeq > 0) {
        allCompletedGaps.push(gap);
      }
      if (gap > maxGap) maxGap = gap;
      prevSeq = item.seq;
    }
    const currentGap = totalSessions - prevSeq;
    if (currentGap > maxGap) maxGap = currentGap;
    const lastSeenDate = list.length > 0 ? list[list.length - 1].date : null;

    currentDroughts.push({
      loto,
      currentMissedSessions: currentGap,
      maxHistoricalGap: maxGap,
      appearancesCount: list.length,
      lastSeenDate,
      // Theoretical probability of missing at least currentGap sessions: q^k
      survivalProbPct: Number((Math.pow(missProbPerSession, currentGap) * 100).toFixed(2)),
    });
  }

  currentDroughts.sort(
    (a, b) =>
      b.currentMissedSessions - a.currentMissedSessions ||
      b.maxHistoricalGap - a.maxHistoricalGap
  );

  // 2. Survival Curve Comparison: Empirical P(Gap >= k) vs Theoretical Geometric q^k
  const maxK = Math.min(25, Math.max(12, Math.floor(totalSessions * 0.4)));
  const survivalCurve = [];
  const totalGaps = allCompletedGaps.length;

  for (let k = 0; k <= maxK; k++) {
    const empCount = allCompletedGaps.filter((g) => g >= k).length;
    const empPct = totalGaps > 0 ? (empCount / totalGaps) * 100 : 0;
    const theoPct = Math.pow(missProbPerSession, k) * 100;
    survivalCurve.push({
      k,
      empiricalSurvivalPct: Number(empPct.toFixed(2)),
      theoreticalSurvivalPct: Number(theoPct.toFixed(2)),
    });
  }

  // 3. Gambler's Fallacy Empirical Test:
  // Given a number has missed k consecutive sessions, what is its ACTUAL hit rate on session k+1?
  // By memorylessness of geometric distribution, P(Hit next | Missed >= k) == 1 - q (constant!)
  const hitSetBySeq = new Map();
  for (let s = 1; s <= totalSessions; s++) hitSetBySeq.set(s, new Set());
  for (const [loto, list] of appearancesByLoto.entries()) {
    for (const item of list) hitSetBySeq.get(item.seq).add(loto);
  }

  const thresholds = [0, 3, 5, 8, 10, 15];
  const fallacyBuckets = thresholds.map((minStreak) => ({
    minStreak,
    label: minStreak === 0 ? "Tất cả kỳ (Baseline)" : `Đang gan ≥ ${minStreak} kỳ`,
    opportunities: 0,
    nextSessionHits: 0,
  }));

  const streakTracker = new Array(100).fill(0);
  for (let s = 1; s <= totalSessions; s++) {
    const hitsToday = hitSetBySeq.get(s);
    for (let n = 0; n < 100; n++) {
      const loto = String(n).padStart(2, "0");
      const currentStreak = streakTracker[n];
      const didHit = hitsToday.has(loto);

      // Only evaluate once we have observed enough warmup sessions
      if (s > 15) {
        for (const bucket of fallacyBuckets) {
          if (currentStreak >= bucket.minStreak) {
            bucket.opportunities += 1;
            if (didHit) bucket.nextSessionHits += 1;
          }
        }
      }
      streakTracker[n] = didHit ? 0 : currentStreak + 1;
    }
  }

  const gamblersFallacyAudit = fallacyBuckets
    .filter((b) => b.opportunities >= 25)
    .map((b) => ({
      label: b.label,
      minStreak: b.minStreak,
      sampleSize: b.opportunities,
      nextHits: b.nextSessionHits,
      empiricalHitRatePct: Number(((b.nextSessionHits / b.opportunities) * 100).toFixed(2)),
      theoreticalHitRatePct: Number((hitProbPerSession * 100).toFixed(2)),
    }));

  return {
    station: canonicalStation,
    stationName: STATION_NAMES[canonicalStation] || canonicalStation,
    region: stRegion,
    totalSessions,
    drawsPerSession,
    theoreticalHitProbPct: Number((hitProbPerSession * 100).toFixed(2)),
    theoreticalMissProbPct: Number((missProbPerSession * 100).toFixed(2)),
    topLoGan: currentDroughts.slice(0, 12),
    survivalCurve,
    gamblersFallacyAudit,
  };
}

async function runHistoricalBacktest({
  station = "xshcm",
  ticketNumber = "123456",
  quantity = 1,
  startDate = "",
  endDate = "",
} = {}) {
  const conn = await initDb();
  const canonicalStation = resolveCanonicalStation(station);
  if (!CANONICAL_STATIONS.includes(canonicalStation)) {
    throw new Error("Invalid station for backtest");
  }
  const region = STATION_REGIONS[canonicalStation] || "nam";
  const requiredDigits = region === "bac" ? 5 : 6;
  const cleanTicket = String(ticketNumber || "")
    .replace(/\D/g, "")
    .slice(-requiredDigits)
    .padStart(requiredDigits, "0");
  const qty = Math.max(1, Math.min(1000, Number(quantity) || 1));

  const clauses = ["station_code = ?"];
  const params = [canonicalStation];
  if (startDate) {
    clauses.push("date_key >= ?");
    params.push(startDate);
  }
  if (endDate) {
    clauses.push("date_key <= ?");
    params.push(endDate);
  }

  const rows = await conn.all(
    `SELECT date_key, prize_code, winning_number
     FROM fact_draw_results
     WHERE ${clauses.join(" AND ")}
     ORDER BY date_key ASC, draw_seq ASC`,
    params
  );

  const byDate = new Map();
  for (const r of rows) {
    if (!byDate.has(r.date_key)) byDate.set(r.date_key, {});
    const pMap = byDate.get(r.date_key);
    if (!pMap[r.prize_code]) pMap[r.prize_code] = [];
    pMap[r.prize_code].push(String(r.winning_number));
  }

  let totalInvested = 0;
  let totalGrossWon = 0;
  let totalTaxPaid = 0;
  let totalNetWon = 0;
  let winningSessions = 0;
  const prizeBreakdown = {};
  const winningHistory = [];
  const equityCurve = [];

  for (const [dateKey, prizesMap] of byDate.entries()) {
    const sessionCost = TICKET_PRICE_VND * qty;
    totalInvested += sessionCost;

    const evalRes = evaluateTicketAgainstPrizes(region, cleanTicket, prizesMap);
    const sessionGross = evalRes.grossAmount * qty;
    const sessionTax = evalRes.taxAmount * qty;
    const sessionNet = evalRes.netAmount * qty;

    totalGrossWon += sessionGross;
    totalTaxPaid += sessionTax;
    totalNetWon += sessionNet;

    if (evalRes.hit) {
      winningSessions += 1;
      for (const [pCode, pCnt] of Object.entries(evalRes.prizeCounts)) {
        prizeBreakdown[pCode] = (prizeBreakdown[pCode] || 0) + pCnt;
      }
      winningHistory.push({
        date: dateKey,
        prizes: evalRes.prizes,
        grossWon: sessionGross,
        taxPaid: sessionTax,
        netWon: sessionNet,
      });
    }

    equityCurve.push({
      date: dateKey,
      invested: totalInvested,
      netReturn: totalNetWon,
      cumulativePnl: totalNetWon - totalInvested,
      didWin: evalRes.hit,
    });
  }

  const sessionsCount = byDate.size;
  const netProfit = totalNetWon - totalInvested;
  const roiPct =
    totalInvested > 0 ? Number(((netProfit / totalInvested) * 100).toFixed(2)) : 0;

  return {
    station: canonicalStation,
    stationName: STATION_NAMES[canonicalStation] || canonicalStation,
    region,
    ticketSimulated: cleanTicket,
    quantityPerSession: qty,
    sessionsCount,
    dateFrom: sessionsCount > 0 ? equityCurve[0].date : null,
    dateTo: sessionsCount > 0 ? equityCurve[equityCurve.length - 1].date : null,
    totalTicketsBought: sessionsCount * qty,
    totalInvested,
    totalGrossWon,
    totalTaxPaid,
    totalNetWon,
    netProfit,
    roiPct,
    winningSessions,
    empiricalHitRatePct:
      sessionsCount > 0 ? Number(((winningSessions / sessionsCount) * 100).toFixed(2)) : 0,
    theoreticalBenchmark: getTheoreticalRegionEV(region),
    prizeBreakdown,
    winningHistory: winningHistory.slice(-30).reverse(),
    equityCurve,
  };
}

const LUCKY_VIETNAMESE_LOTOS = new Set([
  "39", "79", // Thần Tài nhỏ / lớn
  "68", "86", // Lộc Phát / Phát Lộc
  "38", "78", // Ông Địa
  "66", "88", "99", // Kép đẹp
  "52", "72",
]);

async function getTelemetryAnalytics() {
  const conn = await initDb();
  const totals = await conn.get(`
    SELECT
      COUNT(*) AS total_checks,
      COALESCE(SUM(ticket_qty), 0) AS total_tickets,
      COALESCE(SUM(is_hit), 0) AS total_hits,
      COALESCE(ROUND(AVG(latency_ms), 1), 0) AS avg_latency_ms
    FROM fact_ticket_checks
  `);

  const totalChecks = Number(totals?.total_checks || 0);

  const topSearchedLotos = await conn.all(`
    SELECT
      last_2_digits AS loto,
      COUNT(*) AS checks,
      SUM(ticket_qty) AS tickets,
      SUM(is_hit) AS hits
    FROM fact_ticket_checks
    GROUP BY last_2_digits
    ORDER BY checks DESC, tickets DESC
    LIMIT 12
  `);

  const hourlyTraffic = await conn.all(`
    SELECT
      checked_hour_vn AS hour_vn,
      COUNT(*) AS checks
    FROM fact_ticket_checks
    GROUP BY checked_hour_vn
    ORDER BY checked_hour_vn ASC
  `);

  const topStations = await conn.all(`
    SELECT
      c.station_code,
      COALESCE(s.station_name, c.station_code) AS station_name,
      c.region,
      COUNT(*) AS checks
    FROM fact_ticket_checks c
    LEFT JOIN dim_station s ON s.station_code = c.station_code
    GROUP BY c.station_code, s.station_name, c.region
    ORDER BY checks DESC
    LIMIT 8
  `);

  const allLotoChecks = await conn.all(`
    SELECT last_2_digits AS loto, COUNT(*) AS checks
    FROM fact_ticket_checks
    GROUP BY last_2_digits
  `);

  let luckyChecks = 0;
  let birthdayRangeChecks = 0; // 01..31
  for (const row of allLotoChecks) {
    const cnt = Number(row.checks);
    const num = Number(row.loto);
    if (LUCKY_VIETNAMESE_LOTOS.has(row.loto)) luckyChecks += cnt;
    if (num >= 1 && num <= 31) birthdayRangeChecks += cnt;
  }

  // Expected uniform share: 11 lucky numbers = 11%, 31 birthday numbers = 31%
  const luckySharePct = totalChecks > 0 ? Number(((luckyChecks / totalChecks) * 100).toFixed(2)) : 0;
  const birthdaySharePct =
    totalChecks > 0 ? Number(((birthdayRangeChecks / totalChecks) * 100).toFixed(2)) : 0;

  const hourlyMap = new Map(hourlyTraffic.map((r) => [Number(r.hour_vn), Number(r.checks)]));
  const full24Hours = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    label: `${String(h).padStart(2, "0")}:00`,
    checks: hourlyMap.get(h) || 0,
  }));

  return {
    totalChecks,
    totalTicketsChecked: Number(totals?.total_tickets || 0),
    totalWinningChecks: Number(totals?.total_hits || 0),
    winCheckRatePct:
      totalChecks > 0
        ? Number(((Number(totals?.total_hits || 0) / totalChecks) * 100).toFixed(2))
        : 0,
    avgLatencyMs: Number(totals?.avg_latency_ms || 0),
    humanBiasMetrics: {
      luckyNumbersCount: LUCKY_VIETNAMESE_LOTOS.size,
      luckyExpectedUniformPct: 11.0,
      luckyActualSharePct: luckySharePct,
      luckyLiftRatio: totalChecks > 0 ? Number((luckySharePct / 11.0).toFixed(2)) : 1.0,
      birthdayExpectedUniformPct: 31.0,
      birthdayActualSharePct: birthdaySharePct,
      birthdayLiftRatio: totalChecks > 0 ? Number((birthdaySharePct / 31.0).toFixed(2)) : 1.0,
    },
    topSearchedLotos: topSearchedLotos.map((r) => ({
      loto: r.loto,
      checks: Number(r.checks),
      tickets: Number(r.tickets),
      hits: Number(r.hits),
      sharePct: totalChecks > 0 ? Number(((Number(r.checks) / totalChecks) * 100).toFixed(2)) : 0,
      isCulturalLucky: LUCKY_VIETNAMESE_LOTOS.has(r.loto),
    })),
    hourlyDistribution: full24Hours,
    topStations: topStations.map((r) => ({
      station: r.station_code,
      stationName: r.station_name,
      region: r.region,
      checks: Number(r.checks),
    })),
  };
}

module.exports = {
  initDb,
  saveResults,
  saveRegionalResults,
  checkNumber,
  evaluateTicketAgainstPrizes,
  getResultsByDateStation,
  logTicketCheck,
  getWarehouseOverview,
  getRandomnessAndHeatmap,
  getLoGanAndGamblersFallacy,
  runHistoricalBacktest,
  getTelemetryAnalytics,
  chiSquarePValue,
  PRIZE_ORDER,
  STATION_REGIONS,
};
