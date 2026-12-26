const assert = require("assert");
const http = require("http");
const app = require("./server");
const { initDb, chiSquarePValue } = require("./db");

async function fetchJson(baseUrl, path) {
  const res = await fetch(`${baseUrl}${path}`);
  const body = await res.json();
  assert.strictEqual(res.status, 200, `Expected 200 for ${path}, got ${res.status}: ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  // 1. Numerical check: chiSquarePValue matches SciPy reference values
  const pUniform = chiSquarePValue(99.0, 99);
  assert(Math.abs(pUniform - 0.48119) < 0.002, `Unexpected p-value for chi2=99, df=99: ${pUniform}`);

  await initDb();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 2. Verify Warehouse Overview
    const overview = await fetchJson(baseUrl, "/api/analytics/overview");
    assert(overview.totalDraws > 1000, `Expected >1000 draws, got ${overview.totalDraws}`);
    assert.strictEqual(overview.dqPassRatePct, 100, `Expected 100% DQ pass rate, got ${overview.dqPassRatePct}`);
    assert(overview.duplicatesPreserved > 0, "Expected preserved intra-tier duplicates > 0");

    // 3. Verify Chi-Square & 10x10 Heatmap
    const rand = await fetchJson(baseUrl, "/api/analytics/randomness?region=bac");
    assert.strictEqual(rand.heatmapCells.length, 100, "Heatmap must contain 100 cells (00..99)");
    assert(rand.chiSquareTest.loto100.pValue >= 0 && rand.chiSquareTest.loto100.pValue <= 1);

    // 4. Verify SQL Window Function Lo Gan & Gambler's Fallacy audit
    const logan = await fetchJson(baseUrl, "/api/analytics/logan?region=bac&station=xsmb");
    assert(logan.totalSessions > 100, "Expected >100 XSMB sessions");
    assert.strictEqual(logan.topLoGan.length, 12);
    assert(logan.survivalCurve.length > 5);

    // 5. Verify Historical Financial Backtest
    const bt = await fetchJson(baseUrl, "/api/analytics/backtest?station=xshcm&number=686868&quantity=2");
    assert(bt.sessionsCount > 50, "Expected >50 TPHCM sessions in 1-year backfill");
    assert.strictEqual(bt.totalInvested, bt.sessionsCount * 2 * 10000);

    // 6. Verify Live Ticket Check + Product Telemetry Event Ingestion
    const checkDate = overview.maxDate;
    await fetchJson(baseUrl, `/api/check?date=${checkDate}&station=xsmb&number=86868&quantity=2`);
    await fetchJson(baseUrl, `/api/check?date=${checkDate}&station=xsmb&number=39779&quantity=1`);
    // Give non-blocking telemetry insert a brief tick
    await new Promise((r) => setTimeout(r, 80));

    const telemetry = await fetchJson(baseUrl, "/api/analytics/telemetry");
    assert(telemetry.totalChecks >= 2, `Expected >=2 logged ticket checks, got ${telemetry.totalChecks}`);

    console.log(
      `[Verify OK] Draws=${overview.totalDraws} | Days=${overview.totalDays} | ` +
        `DQ=${overview.dqPassRatePct}% | DuplicatesRescued=${overview.duplicatesPreserved} | ` +
        `XSMB_Chi2_p=${rand.chiSquareTest.loto100.pValue} | LoggedChecks=${telemetry.totalChecks}`
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("[Verify FAILED]", err);
  process.exit(1);
});
