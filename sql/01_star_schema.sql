-- ============================================================================
-- CheckXoSo Data Warehouse: Star Schema DDL (PostgreSQL / Supabase / Neon)
-- Supports Automated ELT, Statistical Randomness Auditing & Product Telemetry
-- ============================================================================

-- 1. DIMENSION: Date Calendar
CREATE TABLE IF NOT EXISTS dim_date (
    date_key        TEXT PRIMARY KEY,           -- Format: YYYY-MM-DD
    day_of_week     INTEGER NOT NULL,           -- 0 (Sun) .. 6 (Sat)
    day_name_vn     TEXT NOT NULL,
    day_of_month    INTEGER NOT NULL,
    month           INTEGER NOT NULL,
    quarter         INTEGER NOT NULL,
    year            INTEGER NOT NULL,
    is_weekend      INTEGER NOT NULL            -- 1 if Sat/Sun else 0
);

-- 2. DIMENSION: Canonical Lottery Stations (36 Official Stations across 3 Regions)
CREATE TABLE IF NOT EXISTS dim_station (
    station_code    TEXT PRIMARY KEY,           -- Canonical code e.g. 'xshcm', 'xsmb'
    station_name    TEXT NOT NULL,              -- Display name e.g. 'TP. Hồ Chí Minh'
    region          TEXT NOT NULL,              -- 'nam' | 'trung' | 'bac'
    region_name_vn  TEXT NOT NULL,
    schedule_days   TEXT NOT NULL               -- Comma-separated DOW e.g. '1,6'
);

-- 3. DIMENSION: Prize Structure & Tax Rules per Region
CREATE TABLE IF NOT EXISTS dim_prize_structure (
    region              TEXT NOT NULL,
    prize_code          TEXT NOT NULL,          -- 'DB', 'SubDB', 'G1'..'G8', 'KK'
    prize_name_vn       TEXT NOT NULL,
    prize_rank          INTEGER NOT NULL,
    expected_draws      INTEGER NOT NULL,       -- Physical ball draws (0 for derived SubDB/KK)
    digit_length        INTEGER NOT NULL,       -- Expected digits per draw (2..6)
    prize_amount_vnd    BIGINT NOT NULL,        -- Gross payout per 10,000 VND ticket
    tax_threshold_vnd   BIGINT NOT NULL DEFAULT 10000000,
    tax_rate            REAL NOT NULL DEFAULT 0.10,
    PRIMARY KEY (region, prize_code)
);

-- 4. FACT: Granular Lottery Draw Results (Grain: 1 physical ball draw)
-- Note: draw_seq preserves duplicate winning numbers within the same prize tier
-- (fixes the 5.89% Birthday Paradox data-loss bug in XSMB G7 caused by Set deduplication).
CREATE TABLE IF NOT EXISTS fact_draw_results (
    draw_id         BIGSERIAL PRIMARY KEY,
    date_key        TEXT NOT NULL REFERENCES dim_date(date_key),
    station_code    TEXT NOT NULL REFERENCES dim_station(station_code),
    region          TEXT NOT NULL,
    prize_code      TEXT NOT NULL,
    draw_seq        INTEGER NOT NULL,           -- 1..expected_draws within (date, station, prize)
    winning_number  TEXT NOT NULL,              -- Zero-padded exact string e.g. '04258'
    last_2_digits   TEXT NOT NULL,              -- Loto 2-digit tail '00'..'99'
    head_digit      INTEGER NOT NULL,           -- Tens digit of loto (0..9)
    tail_digit      INTEGER NOT NULL,           -- Units digit of loto (0..9)
    digit_sum       INTEGER NOT NULL,           -- Sum of all digits in winning_number
    ingested_at     TEXT NOT NULL,
    UNIQUE (date_key, station_code, prize_code, draw_seq)
);

CREATE INDEX IF NOT EXISTS idx_fact_draw_date_station
    ON fact_draw_results(date_key, station_code);

CREATE INDEX IF NOT EXISTS idx_fact_draw_region_loto
    ON fact_draw_results(region, last_2_digits, date_key);

CREATE INDEX IF NOT EXISTS idx_fact_draw_station_loto
    ON fact_draw_results(station_code, last_2_digits, date_key);

-- 5. FACT: Anonymized User Ticket Check Telemetry (Product Analytics)
CREATE TABLE IF NOT EXISTS fact_ticket_checks (
    check_id        BIGSERIAL PRIMARY KEY,
    checked_at      TEXT NOT NULL,              -- UTC ISO timestamp
    checked_hour_vn INTEGER NOT NULL,           -- 0..23 Vietnam local hour
    date_key        TEXT NOT NULL,              -- Queried draw date
    station_code    TEXT NOT NULL,
    region          TEXT NOT NULL,
    ticket_length   INTEGER NOT NULL,
    last_2_digits   TEXT NOT NULL,              -- Privacy-safe 2-digit tail for bias analysis
    ticket_qty      INTEGER NOT NULL DEFAULT 1,
    is_hit          INTEGER NOT NULL,           -- 1 if won any prize else 0
    best_prize      TEXT,
    payout_gross    BIGINT NOT NULL DEFAULT 0,
    latency_ms      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_fact_checks_checked_at
    ON fact_ticket_checks(checked_at);

CREATE INDEX IF NOT EXISTS idx_fact_checks_loto
    ON fact_ticket_checks(last_2_digits);

-- 6. OBSERVABILITY: Automated ELT Pipeline Runs & Data Quality Audit Log
CREATE TABLE IF NOT EXISTS etl_pipeline_runs (
    run_id              BIGSERIAL PRIMARY KEY,
    run_mode            TEXT NOT NULL,          -- 'backfill' | 'daily' | 'live_fallback'
    started_at          TEXT NOT NULL,
    finished_at         TEXT NOT NULL,
    date_from           TEXT NOT NULL,
    date_to             TEXT NOT NULL,
    pages_fetched       INTEGER NOT NULL DEFAULT 0,
    stations_validated  INTEGER NOT NULL DEFAULT 0,
    rows_upserted       INTEGER NOT NULL DEFAULT 0,
    dq_anomalies        INTEGER NOT NULL DEFAULT 0,
    status              TEXT NOT NULL,          -- 'success' | 'partial' | 'failed'
    notes               TEXT
);

-- 7. GOLD MART: Precomputed Chi-Square Randomness Audit Summary
CREATE TABLE IF NOT EXISTS analytics_randomness_audit (
    scope_type      TEXT NOT NULL,              -- 'region' | 'station'
    scope_key       TEXT NOT NULL,              -- 'nam'/'trung'/'bac' or station_code
    scope_label     TEXT NOT NULL,
    total_draws     INTEGER NOT NULL,
    distinct_days   INTEGER NOT NULL,
    chi2_loto_100   REAL NOT NULL,              -- Chi-square statistic across 00..99 (df=99)
    p_value_loto    REAL NOT NULL,
    chi2_tail_10    REAL NOT NULL,              -- Chi-square statistic across tail 0..9 (df=9)
    p_value_tail    REAL NOT NULL,
    is_uniform_95   INTEGER NOT NULL,           -- 1 if p_value_loto >= 0.05 else 0
    hottest_loto    TEXT NOT NULL,
    coldest_loto    TEXT NOT NULL,
    updated_at      TEXT NOT NULL,
    PRIMARY KEY (scope_type, scope_key)
);
