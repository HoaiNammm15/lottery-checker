const express = require("express");
const cors = require("cors");
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const path = require("path");
const {
  STATIONS,
  CANONICAL_STATIONS,
  STATION_REGIONS,
  WEEKLY_SCHEDULE,
  PRIZE_STRUCTURES,
  resolveCanonicalStation,
} = require("./metadata");
const {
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
} = require("./db");
const {
  crawlRegion,
  crawlLottery,
  buildResultUrl,
  validateStationPrizes,
} = require("./scrape");

dayjs.extend(utc);

const app = express();
const PORT = process.env.PORT || 3001;

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const AUTO_CRAWL_ENABLED = process.env.AUTO_CRAWL !== "false";
const AUTO_CRAWL_INTERVAL_MINUTES = Number(process.env.AUTO_CRAWL_INTERVAL_MINUTES || 1440);
const CRAWL_SWITCH_HOUR = 17;
const CRAWL_SWITCH_MINUTE = 30;

let autoCrawlRunning = false;

function isValidDate(value) {
  if (!DATE_REGEX.test(value)) return false;
  const parsed = dayjs(value);
  return parsed.isValid() && parsed.format("YYYY-MM-DD") === value;
}

function normalizeRequestedStation(value) {
  return resolveCanonicalStation(value);
}

function getCrawlDate(now = dayjs().utcOffset(7)) {
  const switched =
    now.hour() > CRAWL_SWITCH_HOUR ||
    (now.hour() === CRAWL_SWITCH_HOUR && now.minute() >= CRAWL_SWITCH_MINUTE);

  return switched
    ? now.format("YYYY-MM-DD")
    : now.subtract(1, "day").format("YYYY-MM-DD");
}

function hasPrizeData(prizes) {
  if (!prizes || typeof prizes !== "object") return false;
  return Object.values(prizes).some((numbers) => Array.isArray(numbers) && numbers.length > 0);
}

async function ensureLatestResults(date, station) {
  const cachedPrizes = await getResultsByDateStation(date, station);
  const region = STATION_REGIONS[station] || "nam";
  const dq = validateStationPrizes(region, cachedPrizes);

  // Skip HTTP scrape when warehouse already holds a DQ-complete draw set
  if (dq.isComplete) {
    return;
  }

  try {
    await crawlAndStore(date, station);
  } catch (error) {
    if (hasPrizeData(cachedPrizes)) {
      return;
    }
    throw error;
  }
}

async function crawlAndStore(date, station) {
  const { url, results, allStationsOnPage } = await crawlLottery(date, station);

  if (Object.keys(results).length === 0) {
    const err = new Error("Could not parse lottery results from source page");
    err.statusCode = 404;
    err.url = url;
    throw err;
  }

  // Persist all sibling stations present on the regional HTML page (12x efficiency win)
  await saveRegionalResults(date, allStationsOnPage);
  const inserted = Object.values(results).reduce((acc, arr) => acc + arr.length, 0);
  return { url, results, inserted };
}

async function runAutoCrawl() {
  if (autoCrawlRunning) return;
  autoCrawlRunning = true;

  const date = getCrawlDate();
  let successRegions = 0;
  let stationsSaved = 0;
  let failedRegions = 0;

  console.log(`[auto-crawl] start regional batch for ${date}`);

  for (const region of ["nam", "trung", "bac"]) {
    try {
      const { stationsMap } = await crawlRegion(date, region);
      const count = Object.keys(stationsMap).length;
      if (count > 0) {
        await saveRegionalResults(date, stationsMap);
        successRegions += 1;
        stationsSaved += count;
      }
    } catch (error) {
      const notFound = error.response?.status === 404 || error.statusCode === 404;
      if (!notFound) {
        failedRegions += 1;
        console.error(`[auto-crawl] failed region=${region}: ${error.message}`);
      }
    }
  }

  console.log(
    `[auto-crawl] done for ${date} | regions_ok=${successRegions}/3, stations_saved=${stationsSaved}, failed=${failedRegions}`
  );
  autoCrawlRunning = false;
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../frontend/dist")));

app.get("/health", (_, res) => {
  res.json({
    ok: true,
    service: "checkxoso-data-platform",
    time: new Date().toISOString(),
  });
});

app.post("/api/crawl", async (req, res) => {
  try {
    const { date, station } = req.body || {};
    const canonicalStation = normalizeRequestedStation(station);

    if (!date || !station) {
      return res.status(400).json({ error: "date and station are required" });
    }
    if (!isValidDate(date)) {
      return res.status(400).json({ error: "date must be in YYYY-MM-DD format" });
    }
    if (!CANONICAL_STATIONS.includes(canonicalStation)) {
      return res.status(400).json({
        error: `station must be one of: ${STATIONS.join(", ")}`,
      });
    }

    const { url, results, inserted } = await crawlAndStore(date, canonicalStation);
    const region = STATION_REGIONS[canonicalStation] || "nam";
    const dq = validateStationPrizes(region, results);

    return res.json({
      success: true,
      url,
      inserted,
      station: canonicalStation,
      dataQuality: dq,
      prizes: results,
    });
  } catch (error) {
    if (error.response?.status === 404) {
      return res.status(404).json({
        error: "Chưa có kết quả cho ngày/đài này trên nguồn dữ liệu.",
        detail: `Không tìm thấy trang kết quả: ${error.crawlUrl || ""}`.trim(),
      });
    }
    if (error.statusCode === 404) {
      return res.status(404).json({
        error: "Không đọc được dữ liệu từ trang kết quả.",
        detail: error.url || error.message,
      });
    }
    return res.status(500).json({ error: "crawl failed", detail: error.message });
  }
});

app.get("/api/check", async (req, res) => {
  const startTime = Date.now();
  try {
    const { date, station, number, quantity } = req.query;
    const canonicalStation = normalizeRequestedStation(station);

    if (!date || !station || !number) {
      return res.status(400).json({ error: "date, station and number are required" });
    }
    if (!isValidDate(date)) {
      return res.status(400).json({ error: "date must be in YYYY-MM-DD format" });
    }
    if (!CANONICAL_STATIONS.includes(canonicalStation)) {
      return res.status(400).json({
        error: `station must be one of: ${STATIONS.join(", ")}`,
      });
    }

    await ensureLatestResults(date, canonicalStation);

    const cleanNumber = String(number).trim();
    const qty = Math.max(1, Number(quantity) || 1);
    const region = STATION_REGIONS[canonicalStation] || "nam";
    const prizesMap = await getResultsByDateStation(date, canonicalStation);
    const evalRes = evaluateTicketAgainstPrizes(region, cleanNumber, prizesMap);
    const latencyMs = Date.now() - startTime;

    // Non-blocking Product Analytics event logging into fact_ticket_checks
    logTicketCheck({
      date,
      station: canonicalStation,
      number: cleanNumber,
      quantity: qty,
      hit: evalRes.hit,
      bestPrize: evalRes.best_prize || null,
      payoutGross: evalRes.grossAmount * qty,
      latencyMs,
    });

    if (!evalRes.hit) {
      return res.json({ hit: false });
    }
    return res.json({
      hit: true,
      best_prize: evalRes.best_prize,
      prizes: evalRes.prizes,
    });
  } catch (error) {
    if (error.response?.status === 404) {
      return res.status(404).json({
        error: "Chưa có kết quả cho ngày/đài này trên nguồn dữ liệu.",
        detail: `Không tìm thấy trang kết quả: ${error.crawlUrl || ""}`.trim(),
      });
    }
    if (error.statusCode === 404) {
      return res.status(404).json({
        error: "Không đọc được dữ liệu từ trang kết quả.",
        detail: error.url || error.message,
      });
    }
    return res.status(500).json({ error: "check failed", detail: error.message });
  }
});

app.get("/api/results", async (req, res) => {
  try {
    const { date, station } = req.query;
    const canonicalStation = normalizeRequestedStation(station);

    if (!date || !station) {
      return res.status(400).json({ error: "date and station are required" });
    }
    if (!isValidDate(date)) {
      return res.status(400).json({ error: "date must be in YYYY-MM-DD format" });
    }
    if (!CANONICAL_STATIONS.includes(canonicalStation)) {
      return res.status(400).json({
        error: `station must be one of: ${STATIONS.join(", ")}`,
      });
    }

    await ensureLatestResults(date, canonicalStation);
    const prizes = await getResultsByDateStation(date, canonicalStation);

    return res.json({
      date,
      station: canonicalStation,
      prizes,
    });
  } catch (error) {
    if (error.response?.status === 404) {
      return res.status(404).json({
        error: "Chưa có kết quả cho ngày/đài này trên nguồn dữ liệu.",
        detail: `Không tìm thấy trang kết quả: ${error.crawlUrl || ""}`.trim(),
      });
    }
    if (error.statusCode === 404) {
      return res.status(404).json({
        error: "Không đọc được dữ liệu từ trang kết quả.",
        detail: error.url || error.message,
      });
    }
    return res.status(500).json({ error: "load results failed", detail: error.message });
  }
});

app.get("/api/available-stations", async (req, res) => {
  try {
    const { date } = req.query;
    if (!date) {
      return res.status(400).json({ error: "date is required" });
    }
    if (!isValidDate(date)) {
      return res.status(400).json({ error: "date must be in YYYY-MM-DD format" });
    }

    const dayOfWeek = dayjs(date).day();
    const schedule = WEEKLY_SCHEDULE[dayOfWeek];
    if (!schedule) {
      return res.status(400).json({ error: "Lịch ngày không hợp lệ" });
    }

    const nowVn = dayjs().utcOffset(7);
    const todayStr = nowVn.format("YYYY-MM-DD");
    const isToday = date === todayStr;
    const isPast = dayjs(date).isBefore(dayjs(todayStr));

    const checkAvailability = (stationCode) => {
      if (isPast) return true;
      if (!isToday) return false;

      const region = STATION_REGIONS[stationCode] || "nam";
      const hour = nowVn.hour();
      const minute = nowVn.minute();

      if (region === "nam") return hour > 16 || (hour === 16 && minute >= 15);
      if (region === "trung") return hour > 17 || (hour === 17 && minute >= 15);
      if (region === "bac") return hour > 18 || (hour === 18 && minute >= 15);
      return false;
    };

    const stationsList = [];
    for (const reg of ["nam", "trung", "bac"]) {
      for (const st of schedule[reg]) {
        stationsList.push({
          station: st,
          available: checkAvailability(st),
          url: buildResultUrl(date, st),
        });
      }
    }

    return res.json({ date, stations: stationsList });
  } catch (error) {
    return res.status(500).json({
      error: "load available stations failed",
      detail: error.message,
    });
  }
});

/* ────────────────────── DA / DE Analytics Endpoints ────────────────────── */

app.get("/api/analytics/overview", async (_, res) => {
  try {
    const data = await getWarehouseOverview();
    return res.json(data);
  } catch (error) {
    return res.status(500).json({ error: "analytics overview failed", detail: error.message });
  }
});

app.get("/api/analytics/randomness", async (req, res) => {
  try {
    const region = ["nam", "trung", "bac"].includes(req.query.region) ? req.query.region : "nam";
    const station = req.query.station ? normalizeRequestedStation(req.query.station) : "";
    const data = await getRandomnessAndHeatmap({ region, station });
    return res.json(data);
  } catch (error) {
    return res.status(500).json({ error: "randomness audit failed", detail: error.message });
  }
});

app.get("/api/analytics/logan", async (req, res) => {
  try {
    const region = ["nam", "trung", "bac"].includes(req.query.region) ? req.query.region : "nam";
    const station = req.query.station ? normalizeRequestedStation(req.query.station) : "";
    const data = await getLoGanAndGamblersFallacy({ region, station });
    return res.json(data);
  } catch (error) {
    return res.status(500).json({ error: "lo gan analysis failed", detail: error.message });
  }
});

app.get("/api/analytics/backtest", async (req, res) => {
  try {
    const {
      station = "xshcm",
      number = "123456",
      quantity = "1",
      startDate = "",
      endDate = "",
    } = req.query;
    const canonicalStation = normalizeRequestedStation(station);
    if (!CANONICAL_STATIONS.includes(canonicalStation)) {
      return res.status(400).json({ error: "Đài xổ số không hợp lệ." });
    }
    if (startDate && !isValidDate(startDate)) {
      return res.status(400).json({ error: "startDate phải ở định dạng YYYY-MM-DD" });
    }
    if (endDate && !isValidDate(endDate)) {
      return res.status(400).json({ error: "endDate phải ở định dạng YYYY-MM-DD" });
    }
    const data = await runHistoricalBacktest({
      station: canonicalStation,
      ticketNumber: number,
      quantity: Number(quantity) || 1,
      startDate,
      endDate,
    });
    return res.json(data);
  } catch (error) {
    return res.status(500).json({ error: "historical backtest failed", detail: error.message });
  }
});

app.get("/api/analytics/telemetry", async (_, res) => {
  try {
    const data = await getTelemetryAnalytics();
    return res.json(data);
  } catch (error) {
    return res.status(500).json({ error: "telemetry query failed", detail: error.message });
  }
});

// React SPA fallback
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api") || req.path === "/health") {
    return next();
  }
  res.sendFile(path.join(__dirname, "../frontend/dist/index.html"));
});

module.exports = app;

if (require.main === module) {
  initDb()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Backend listening on http://localhost:${PORT}`);
      });

      if (AUTO_CRAWL_ENABLED) {
        const minutes = Math.max(5, AUTO_CRAWL_INTERVAL_MINUTES);
        const intervalMs = minutes * 60 * 1000;
        runAutoCrawl().catch((error) => {
          console.error(`[auto-crawl] initial run failed: ${error.message}`);
        });
        setInterval(() => {
          runAutoCrawl().catch((error) => {
            console.error(`[auto-crawl] scheduled run failed: ${error.message}`);
          });
        }, intervalMs);
        console.log(`[auto-crawl] enabled, interval=${minutes} minutes`);
      }
    })
    .catch((error) => {
      console.error("Failed to start backend:", error);
      process.exit(1);
    });
}
