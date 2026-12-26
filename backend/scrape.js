const axios = require("axios");
const cheerio = require("cheerio");
const dayjs = require("dayjs");
const utc = require("dayjs/plugin/utc");
const {
  STATION_REGIONS,
  PRIZE_STRUCTURES,
  resolveCanonicalStation,
} = require("./metadata");

dayjs.extend(utc);

const BASE_URL = "https://xosodaiphat.com";
const VALID_PHYSICAL_PRIZES = new Set(["DB", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8"]);

function normalizePrize(raw) {
  if (!raw) return "";
  let cleaned = String(raw).toUpperCase().replace(/\s+/g, "").replace(/\./g, "");

  // Reject XSMB special symbol code row ("Mã ĐB" / "Ký hiệu ĐB")
  if (
    cleaned.includes("MÃĐB") ||
    cleaned.includes("MADB") ||
    cleaned.includes("KÝHIỆU") ||
    cleaned.includes("KYHIEU")
  ) {
    return "";
  }

  if (
    cleaned === "ĐB" ||
    cleaned === "DB" ||
    cleaned === "GĐB" ||
    cleaned === "GDB" ||
    cleaned.includes("ĐẶCBIỆT") ||
    cleaned.includes("DACBIET")
  ) {
    return "DB";
  }

  cleaned = cleaned.replace("GIẢI", "G").replace("GIAI", "G");
  return VALID_PHYSICAL_PRIZES.has(cleaned) ? cleaned : "";
}

/**
 * Extracts individual physical draw numbers from a prize cell WITHOUT Set deduplication.
 * Preserves exact duplicate draws within the same prize tier (e.g., XSMB G7 Birthday Paradox).
 */
function extractCellNumbers($, cell, expectedDigits) {
  const spans = $(cell).find("span");
  const rawTokens = [];

  if (spans.length > 0) {
    spans.each((_, el) => {
      const txt = $(el).text().trim();
      if (txt) rawTokens.push(txt);
    });
  } else {
    const txt = $(cell).text().trim();
    if (txt) rawTokens.push(...txt.split(/\s+/));
  }

  const numbers = [];
  for (const token of rawTokens) {
    const matches = token.match(/\d{2,6}/g);
    if (!matches) continue;
    for (const num of matches) {
      if (!expectedDigits || num.length === expectedDigits) {
        numbers.push(num);
      }
    }
  }
  return numbers;
}

function buildRegionUrl(date, region) {
  const todayStr = dayjs().utcOffset(7).format("YYYY-MM-DD");
  const isToday = date === todayStr;

  if (isToday) {
    if (region === "nam") return `${BASE_URL}/xsmn-xo-so-mien-nam.html`;
    if (region === "trung") return `${BASE_URL}/xsmt-xo-so-mien-trung.html`;
    return `${BASE_URL}/xsmb-xo-so-mien-bac.html`;
  }

  const dateText = dayjs(date).format("DD-MM-YYYY");
  if (region === "nam") return `${BASE_URL}/xsmn-${dateText}.html`;
  if (region === "trung") return `${BASE_URL}/xsmt-${dateText}.html`;
  return `${BASE_URL}/xsmb-${dateText}.html`;
}

function buildResultUrl(date, station) {
  const canonical = resolveCanonicalStation(station);
  const region = STATION_REGIONS[canonical] || "nam";
  return buildRegionUrl(date, region);
}

/**
 * Parses ALL stations present in a regional table in a single pass (12x fewer HTTP requests).
 * Returns { [canonicalStation]: { DB: [...], G1: [...], ... } }
 */
function parseRegionalTable($, region) {
  const stationResults = {};
  const mainTable = $("table").first();
  if (mainTable.length === 0) return stationResults;

  const rows = mainTable.find("tr");
  if (rows.length === 0) return stationResults;

  const expectedDigitsMap = {};
  for (const tier of PRIZE_STRUCTURES[region] || []) {
    if (tier.draws > 0) expectedDigitsMap[tier.code] = tier.digits;
  }

  if (region === "bac") {
    const prizes = {};
    rows.each((_, tr) => {
      const cells = $(tr).find("th, td");
      if (cells.length < 2) return;
      const prizeCode = normalizePrize($(cells[0]).text());
      if (!prizeCode) return;
      const nums = extractCellNumbers($, cells[1], expectedDigitsMap[prizeCode]);
      if (nums.length > 0) {
        prizes[prizeCode] = nums;
      }
    });
    if (Object.keys(prizes).length > 0) {
      stationResults.xsmb = prizes;
    }
    return stationResults;
  }

  // Miền Nam / Miền Trung multi-column regional table
  const headerCells = $(rows[0]).find("th, td");
  const colToStation = {};

  headerCells.each((idx, cell) => {
    if (idx === 0) return;
    const href = $(cell).find("a").attr("href") || "";
    const slugMatch = href.match(/\/(xs[a-z0-9]+)-/i);
    const labelText = $(cell).text().trim();
    const resolved = slugMatch
      ? resolveCanonicalStation(slugMatch[1])
      : resolveCanonicalStation(labelText);
    const finalCode = STATION_REGIONS[resolved] ? resolved : resolveCanonicalStation(labelText);
    if (STATION_REGIONS[finalCode]) {
      colToStation[idx] = finalCode;
      stationResults[finalCode] = {};
    }
  });

  for (let r = 1; r < rows.length; r++) {
    const cells = $(rows[r]).find("th, td");
    if (cells.length < 2) continue;
    const prizeCode = normalizePrize($(cells[0]).text());
    if (!prizeCode) continue;

    for (const [colIdxStr, stCode] of Object.entries(colToStation)) {
      const colIdx = Number(colIdxStr);
      if (colIdx >= cells.length) continue;
      const nums = extractCellNumbers($, cells[colIdx], expectedDigitsMap[prizeCode]);
      if (nums.length > 0) {
        stationResults[stCode][prizeCode] = nums;
      }
    }
  }

  // Prune empty station objects (e.g. before live draw begins)
  for (const stCode of Object.keys(stationResults)) {
    if (Object.keys(stationResults[stCode]).length === 0) {
      delete stationResults[stCode];
    }
  }

  return stationResults;
}

/**
 * Validates extracted prizes for a single station against dim_prize_structure rules.
 */
function validateStationPrizes(region, prizesMap) {
  const tiers = (PRIZE_STRUCTURES[region] || []).filter((t) => t.draws > 0);
  const issues = [];
  let totalDraws = 0;
  let expectedTotal = 0;

  for (const tier of tiers) {
    expectedTotal += tier.draws;
    const arr = prizesMap[tier.code] || [];
    totalDraws += arr.length;
    if (arr.length !== tier.draws) {
      issues.push(`${tier.code}: expected ${tier.draws} draws, got ${arr.length}`);
    }
    for (const num of arr) {
      if (String(num).length !== tier.digits) {
        issues.push(`${tier.code}: invalid digit length '${num}' (expected ${tier.digits})`);
      }
    }
  }

  return {
    isComplete: issues.length === 0 && totalDraws === expectedTotal,
    totalDraws,
    expectedTotal,
    issues,
  };
}

async function crawlRegion(date, region) {
  const url = buildRegionUrl(date, region);
  let response;
  try {
    response = await axios.get(url, {
      timeout: 15000,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      },
    });
  } catch (error) {
    error.crawlUrl = url;
    throw error;
  }

  const $ = cheerio.load(response.data);
  $("script, style, noscript").remove();
  const stationsMap = parseRegionalTable($, region);

  return {
    url,
    region,
    stationsMap,
  };
}

async function crawlLottery(date, station) {
  const canonical = resolveCanonicalStation(station);
  const region = STATION_REGIONS[canonical] || "nam";
  const { url, stationsMap } = await crawlRegion(date, region);

  return {
    url,
    results: stationsMap[canonical] || {},
    allStationsOnPage: stationsMap,
  };
}

module.exports = {
  crawlRegion,
  crawlLottery,
  buildRegionUrl,
  buildResultUrl,
  validateStationPrizes,
};
