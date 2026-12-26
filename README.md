# CheckXoSo — Vietnam Lottery Data Platform (DE + DA Observatory)

End-to-end data engineering and statistical analytics platform for Vietnam's 3-region traditional lottery (**36 canonical stations across Miền Nam, Miền Trung, Miền Bắc**), combining an interactive ticket checker with an automated **Star Schema Data Warehouse**, **SciPy Chi-Square ($\chi^2$) randomness auditing**, **Gambler's Fallacy empirical testing**, **Financial EV / Tax ROI backtesting**, and **User Search Telemetry**.

---

## Key Data Engineering & Data Analytics Highlights

### 1. Data Engineering (DE)
* **Star Schema Warehouse (`sql/01_star_schema.sql`)**: Normalized dimensional model (`dim_date`, `dim_station`, `dim_prize_structure`, `fact_draw_results`, `fact_ticket_checks`, `etl_pipeline_runs`, `analytics_randomness_audit`) running seamlessly on **Cloud PostgreSQL (Neon / Supabase)** via `DATABASE_URL` or local **SQLite WAL** fallback.
* **12× Extraction Optimization (`pipeline/etl.py`)**: Replaced per-station scraping (36 HTTP requests/day) with single-pass regional table batching (3 HTTP requests/day) + concurrent backfill workers and idempotent `(date_key, station_code, prize_code, draw_seq)` upserts.
* **Data Quality Gate & Real Empirical Domain Discovery**:
  * Enforces exact physical draw counts (**18 draws/station** for Miền Nam & Miền Trung, **27 draws/station** for Miền Bắc) and per-tier digit lengths before committing, achieving **100% DQ completeness** across `2,394` station-sessions (`46,341` draws, automatically accounting for XSMB's 4-day Tết Nguyên Đán pause: `361/365` days).
  * Replaced `Set()` deduplication with explicit `draw_seq` Fact grain (`(date_key, station_code, prize_code, draw_seq)`), uncovering a real domain insight from `46,341` draws: intra-tier draws (e.g., XSMB Giải 7) exhibit `0` duplicates vs `21.3` expected under sampling with replacement ($p < 10^{-8}$), empirically confirming the official *re-spin on intra-tier collision* rule, while preserving real cross-tier collisions (e.g., `54678` winning both `G4` and `G3` in Vũng Tàu on `2026-12-08`).
* **Scheduled CI/CD Orchestration (`.github/workflows/daily_lottery_etl.yml`)**: Automated GitHub Actions cron pipeline executing after each regional draw (`16:45`, `17:45`, `18:45` GMT+7) with automated unit assertions.

### 2. Data Analytics (DA)
* **Statistical Randomness Auditing**: Automated **Chi-Square ($\chi^2$) Goodness-of-Fit** tests (`scipy.stats.chisquare`, $\text{df}=99$ for `00–99` loto and $\text{df}=9$ for positional digits) evaluating uniformity across all 36 stations, paired with an interactive 10×10 deviation heatmap.
* **Advanced SQL Window Functions (`sql/02_analytical_views.sql`)**: Solves the *Gaps & Islands* waiting-time problem (`DENSE_RANK` + `LAG`) to compare empirical drought streaks (*"Lô gan"*) against the theoretical geometric survival curve $S(k) = (0.99^M)^k$ and debunk the *Gambler's Fallacy* via conditional next-session hit rates.
* **Financial EV & PIT Tax Backtesting**: Simulates multi-year fixed-number purchasing strategies incorporating Vietnam's 10% Personal Income Tax on prize payouts exceeding `10,000,000 VND`, contrasting empirical PnL curves against mathematical Expected Value (EV).
* **Product Telemetry & Human Number Bias**: Tracks anonymized user ticket checks (`fact_ticket_checks`) to quantify cultural lucky-number bias (`39, 79, 68, 86, 88...`) and birthday bias (`01–31`) vs uniform `1%` baselines.

---

## Quick Start

### 1. Install & Backfill Historical Warehouse
```bash
npm run build
pip install -r pipeline/requirements.txt

# Run parser & Data Quality unit tests + backfill 365 days (~46,000+ ball draws)
python pipeline/etl.py --self-test
python pipeline/etl.py --days 365
```

### 2. Run Full-Stack Application Locally
```bash
npm run dev
```
* **Frontend (Ticket Checker + DA/DE Analytics Lab)**: `http://localhost:5173`
* **Backend API**: `http://localhost:3001`

### 3. Connect to Cloud PostgreSQL (Supabase / Neon) & Power BI
Set `DATABASE_URL` in your environment (Vercel Environment Variables & GitHub Actions Secrets):
```bash
export DATABASE_URL="postgresql://user:password@ep-host.neon.tech/neondb?sslmode=require"
python pipeline/etl.py --days 365
```
Once populated, connect **Power BI**, **Looker Studio**, or **Metabase** directly to PostgreSQL and query the pre-built analytical views in `sql/02_analytical_views.sql`.

### 4. Run Automated Platform Verification
```bash
npm run verify
```
