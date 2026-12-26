-- ============================================================================
-- CheckXoSo Analytical SQL Views (CTEs, Window Functions, Gaps & Islands)
-- Compatible with PostgreSQL 14+ and SQLite 3.35+
-- ============================================================================

-- 1. Data Quality Completeness View: Verifies every (date, station) matches
--    exact expected physical draw counts (18 for MN/MT, 27 for MB).
CREATE VIEW IF NOT EXISTS vw_dq_station_completeness AS
WITH expected_per_region AS (
    SELECT
        region,
        SUM(expected_draws) AS expected_total_draws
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


-- 2. Loto 00-99 Frequency & Deviation vs Uniform Distribution (E = N / 100)
CREATE VIEW IF NOT EXISTS vw_loto_frequency_by_region AS
WITH region_totals AS (
    SELECT
        region,
        COUNT(*) AS total_region_draws
    FROM fact_draw_results
    GROUP BY region
),
loto_counts AS (
    SELECT
        region,
        last_2_digits,
        head_digit,
        tail_digit,
        COUNT(*) AS observed_count,
        MAX(date_key) AS last_seen_date
    FROM fact_draw_results
    GROUP BY region, last_2_digits, head_digit, tail_digit
)
SELECT
    c.region,
    c.last_2_digits,
    c.head_digit,
    c.tail_digit,
    c.observed_count,
    t.total_region_draws,
    ROUND(t.total_region_draws / 100.0, 2) AS expected_uniform_count,
    ROUND((c.observed_count * 100.0) / t.total_region_draws, 4) AS empirical_pct,
    ROUND(
        ((c.observed_count - (t.total_region_draws / 100.0)) *
         (c.observed_count - (t.total_region_draws / 100.0))) /
        (t.total_region_draws / 100.0),
        4
    ) AS chi2_component,
    c.last_seen_date
FROM loto_counts c
JOIN region_totals t ON t.region = c.region;


-- 3. Gaps & Islands ("Lo Gan"): Consecutive station-draw appearances & waiting streaks
--    Demonstrates DENSE_RANK + LAG Window Functions over station draw sequence.
CREATE VIEW IF NOT EXISTS vw_station_loto_gaps AS
WITH station_draw_sessions AS (
    SELECT
        station_code,
        date_key,
        DENSE_RANK() OVER (PARTITION BY station_code ORDER BY date_key ASC) AS session_seq
    FROM (
        SELECT DISTINCT station_code, date_key
        FROM fact_draw_results
    ) d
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
      ON s.station_code = f.station_code
     AND s.date_key = f.date_key
)
SELECT
    station_code,
    region,
    last_2_digits,
    date_key,
    session_seq,
    LAG(date_key) OVER (
        PARTITION BY station_code, last_2_digits
        ORDER BY session_seq ASC
    ) AS prev_seen_date,
    (session_seq - LAG(session_seq) OVER (
        PARTITION BY station_code, last_2_digits
        ORDER BY session_seq ASC
    ) - 1) AS missed_sessions_gap
FROM loto_appearances;


-- 4. Product Telemetry: Human Number Selection Bias vs 1.00% Uniform Baseline
CREATE VIEW IF NOT EXISTS vw_user_search_bias AS
WITH total_checks AS (
    SELECT COUNT(*) AS grand_total
    FROM fact_ticket_checks
)
SELECT
    c.last_2_digits,
    COUNT(*) AS search_count,
    SUM(c.ticket_qty) AS total_tickets_checked,
    SUM(c.is_hit) AS winning_checks,
    ROUND((COUNT(*) * 100.0) / CASE WHEN t.grand_total = 0 THEN 1 ELSE t.grand_total END, 2) AS share_pct,
    ROUND(((COUNT(*) * 100.0) / CASE WHEN t.grand_total = 0 THEN 1 ELSE t.grand_total END) - 1.0, 2) AS bias_vs_uniform_pct
FROM fact_ticket_checks c
CROSS JOIN total_checks t
GROUP BY c.last_2_digits, t.grand_total;
