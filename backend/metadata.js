/**
 * Single Source of Truth for Vietnam 3-Region Lottery Metadata.
 * Shared across Scraper, Star Schema Dimension Seeding, and Express API.
 */

const CANONICAL_STATIONS_META = [
  // Miền Nam (21 stations - 18 physical draws/session)
  { code: "xsag", name: "An Giang", region: "nam", days: [4], aliases: [] },
  { code: "xsbaclieu", name: "Bạc Liêu", region: "nam", days: [2], aliases: ["xsbl"] },
  { code: "xsbentre", name: "Bến Tre", region: "nam", days: [2], aliases: ["xsbtr"] },
  { code: "xsbinhduong", name: "Bình Dương", region: "nam", days: [5], aliases: ["xsbd"] },
  { code: "xsbinhphuoc", name: "Bình Phước", region: "nam", days: [6], aliases: ["xsbp"] },
  { code: "xsbinhthuan", name: "Bình Thuận", region: "nam", days: [4], aliases: ["xsbth"] },
  { code: "xscamau", name: "Cà Mau", region: "nam", days: [1], aliases: ["xscm"] },
  { code: "xscantho", name: "Cần Thơ", region: "nam", days: [3], aliases: ["xsct"] },
  { code: "xsdalat", name: "Đà Lạt", region: "nam", days: [0], aliases: ["xsdl", "xslamdong"] },
  { code: "xsdongnai", name: "Đồng Nai", region: "nam", days: [3], aliases: ["xsdn"] },
  { code: "xsdongthap", name: "Đồng Tháp", region: "nam", days: [1], aliases: ["xsdt"] },
  { code: "xshaugiang", name: "Hậu Giang", region: "nam", days: [6], aliases: ["xshg"] },
  { code: "xshcm", name: "TPHCM", region: "nam", days: [1, 6], aliases: ["xstp", "xshochiminh"] },
  { code: "xskiengiang", name: "Kiên Giang", region: "nam", days: [0], aliases: ["xskg"] },
  { code: "xslongan", name: "Long An", region: "nam", days: [6], aliases: ["xsla"] },
  { code: "xssoctrang", name: "Sóc Trăng", region: "nam", days: [3], aliases: ["xsst"] },
  { code: "xstayninh", name: "Tây Ninh", region: "nam", days: [4], aliases: ["xstn"] },
  { code: "xstiengiang", name: "Tiền Giang", region: "nam", days: [0], aliases: ["xstg"] },
  { code: "xstravinh", name: "Trà Vinh", region: "nam", days: [5], aliases: ["xstv"] },
  { code: "xsvinhlong", name: "Vĩnh Long", region: "nam", days: [5], aliases: ["xsvl"] },
  { code: "xsvungtau", name: "Vũng Tàu", region: "nam", days: [2], aliases: ["xsvt"] },

  // Miền Trung (14 stations - 18 physical draws/session)
  { code: "xsquangbinh", name: "Quảng Bình", region: "trung", days: [4], aliases: ["xsqb"] },
  { code: "xsquangtri", name: "Quảng Trị", region: "trung", days: [4], aliases: ["xsqt"] },
  { code: "xshue", name: "Thừa Thiên Huế", region: "trung", days: [0, 1], aliases: ["xstth"] },
  { code: "xsdanang", name: "Đà Nẵng", region: "trung", days: [3, 6], aliases: ["xsdna", "xsdng"] },
  { code: "xsquangnam", name: "Quảng Nam", region: "trung", days: [2], aliases: ["xsqna", "xsqnm"] },
  { code: "xsquangngai", name: "Quảng Ngãi", region: "trung", days: [6], aliases: ["xsqng"] },
  { code: "xsbinhdinh", name: "Bình Định", region: "trung", days: [4], aliases: ["xsbdi"] },
  { code: "xsphuyen", name: "Phú Yên", region: "trung", days: [1], aliases: ["xspy"] },
  { code: "xskhanhhoa", name: "Khánh Hòa", region: "trung", days: [0, 3], aliases: ["xskh"] },
  { code: "xsninhthuan", name: "Ninh Thuận", region: "trung", days: [5], aliases: ["xsnt"] },
  { code: "xsdaklak", name: "Đắk Lắk", region: "trung", days: [2], aliases: ["xsdlk"] },
  { code: "xsdaknong", name: "Đắk Nông", region: "trung", days: [6], aliases: ["xsdno"] },
  { code: "xsgialai", name: "Gia Lai", region: "trung", days: [5], aliases: ["xsgl"] },
  { code: "xskontum", name: "Kon Tum", region: "trung", days: [0], aliases: ["xskt"] },

  // Miền Bắc (1 unified regional code - 27 physical draws/session)
  { code: "xsmb", name: "Miền Bắc", region: "bac", days: [0, 1, 2, 3, 4, 5, 6], aliases: ["xshn", "xstd"] },
];

const REGION_LABELS_VN = {
  nam: "Miền Nam",
  trung: "Miền Trung",
  bac: "Miền Bắc",
};

const DAY_NAMES_VN = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
];

const PRIZE_ORDER = ["DB", "SubDB", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "KK"];

// Physical & derived prize structure per region (used for DQ checks + EV calculation)
// Ticket face value: 10,000 VND. South/Central ticket space = 1,000,000 (6 digits); North = 100,000 (5 digits).
const PRIZE_STRUCTURES = {
  nam: [
    { code: "DB", name: "Giải đặc biệt", rank: 1, draws: 1, digits: 6, amount: 2000000000, winTicketsPer1M: 1 },
    { code: "SubDB", name: "Giải phụ đặc biệt", rank: 2, draws: 0, digits: 6, amount: 50000000, winTicketsPer1M: 9 },
    { code: "G1", name: "Giải nhất", rank: 3, draws: 1, digits: 5, amount: 30000000, winTicketsPer1M: 10 },
    { code: "G2", name: "Giải nhì", rank: 4, draws: 1, digits: 5, amount: 15000000, winTicketsPer1M: 10 },
    { code: "G3", name: "Giải ba", rank: 5, draws: 2, digits: 5, amount: 10000000, winTicketsPer1M: 20 },
    { code: "G4", name: "Giải tư", rank: 6, draws: 7, digits: 5, amount: 3000000, winTicketsPer1M: 70 },
    { code: "G5", name: "Giải năm", rank: 7, draws: 1, digits: 4, amount: 1000000, winTicketsPer1M: 100 },
    { code: "G6", name: "Giải sáu", rank: 8, draws: 3, digits: 4, amount: 400000, winTicketsPer1M: 300 },
    { code: "G7", name: "Giải bảy", rank: 9, draws: 1, digits: 3, amount: 200000, winTicketsPer1M: 1000 },
    { code: "G8", name: "Giải tám", rank: 10, draws: 1, digits: 2, amount: 100000, winTicketsPer1M: 10000 },
    { code: "KK", name: "Giải khuyến khích", rank: 11, draws: 0, digits: 6, amount: 6000000, winTicketsPer1M: 45 },
  ],
  trung: [
    { code: "DB", name: "Giải đặc biệt", rank: 1, draws: 1, digits: 6, amount: 2000000000, winTicketsPer1M: 1 },
    { code: "SubDB", name: "Giải phụ đặc biệt", rank: 2, draws: 0, digits: 6, amount: 50000000, winTicketsPer1M: 9 },
    { code: "G1", name: "Giải nhất", rank: 3, draws: 1, digits: 5, amount: 30000000, winTicketsPer1M: 10 },
    { code: "G2", name: "Giải nhì", rank: 4, draws: 1, digits: 5, amount: 15000000, winTicketsPer1M: 10 },
    { code: "G3", name: "Giải ba", rank: 5, draws: 2, digits: 5, amount: 10000000, winTicketsPer1M: 20 },
    { code: "G4", name: "Giải tư", rank: 6, draws: 7, digits: 5, amount: 3000000, winTicketsPer1M: 70 },
    { code: "G5", name: "Giải năm", rank: 7, draws: 1, digits: 4, amount: 1000000, winTicketsPer1M: 100 },
    { code: "G6", name: "Giải sáu", rank: 8, draws: 3, digits: 4, amount: 400000, winTicketsPer1M: 300 },
    { code: "G7", name: "Giải bảy", rank: 9, draws: 1, digits: 3, amount: 200000, winTicketsPer1M: 1000 },
    { code: "G8", name: "Giải tám", rank: 10, draws: 1, digits: 2, amount: 100000, winTicketsPer1M: 10000 },
    { code: "KK", name: "Giải khuyến khích", rank: 11, draws: 0, digits: 6, amount: 6000000, winTicketsPer1M: 45 },
  ],
  bac: [
    // Normalized per 100,000 5-digit combinations (scaled x10 to per-1M for uniform comparison)
    { code: "DB", name: "Giải đặc biệt", rank: 1, draws: 1, digits: 5, amount: 500000000, winTicketsPer1M: 10 },
    { code: "SubDB", name: "Giải phụ đặc biệt", rank: 2, draws: 0, digits: 5, amount: 25000000, winTicketsPer1M: 90 },
    { code: "G1", name: "Giải nhất", rank: 3, draws: 1, digits: 5, amount: 10000000, winTicketsPer1M: 10 },
    { code: "G2", name: "Giải nhì", rank: 4, draws: 2, digits: 5, amount: 5000000, winTicketsPer1M: 20 },
    { code: "G3", name: "Giải ba", rank: 5, draws: 6, digits: 5, amount: 1000000, winTicketsPer1M: 60 },
    { code: "G4", name: "Giải tư", rank: 6, draws: 4, digits: 4, amount: 400000, winTicketsPer1M: 400 },
    { code: "G5", name: "Giải năm", rank: 7, draws: 6, digits: 4, amount: 200000, winTicketsPer1M: 600 },
    { code: "G6", name: "Giải sáu", rank: 8, draws: 3, digits: 3, amount: 100000, winTicketsPer1M: 3000 },
    { code: "G7", name: "Giải bảy", rank: 9, draws: 4, digits: 2, amount: 40000, winTicketsPer1M: 40000 },
    { code: "KK", name: "Giải khuyến khích", rank: 10, draws: 0, digits: 5, amount: 40000, winTicketsPer1M: 9900 },
  ],
};

const TAX_THRESHOLD_VND = 10000000;
const TAX_RATE = 0.1;
const TICKET_PRICE_VND = 10000;

const CANONICAL_STATIONS = CANONICAL_STATIONS_META.map((s) => s.code);
const STATION_REGIONS = {};
const STATION_NAMES = {};
const STATION_CANONICAL_ALIASES = {};
const STATIONS = [];
const WEEKLY_SCHEDULE = {
  0: { nam: [], trung: [], bac: [] },
  1: { nam: [], trung: [], bac: [] },
  2: { nam: [], trung: [], bac: [] },
  3: { nam: [], trung: [], bac: [] },
  4: { nam: [], trung: [], bac: [] },
  5: { nam: [], trung: [], bac: [] },
  6: { nam: [], trung: [], bac: [] },
};

for (const meta of CANONICAL_STATIONS_META) {
  STATIONS.push(meta.code);
  STATION_REGIONS[meta.code] = meta.region;
  STATION_NAMES[meta.code] = meta.name;
  for (const d of meta.days) {
    WEEKLY_SCHEDULE[d][meta.region].push(meta.code);
  }
  for (const alias of meta.aliases) {
    STATIONS.push(alias);
    STATION_REGIONS[alias] = meta.region;
    STATION_NAMES[alias] = meta.name;
    STATION_CANONICAL_ALIASES[alias] = meta.code;
  }
}

function normalizeAscii(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

const HEADER_NAME_TO_STATION = {};
for (const meta of CANONICAL_STATIONS_META) {
  HEADER_NAME_TO_STATION[normalizeAscii(meta.name)] = meta.code;
  HEADER_NAME_TO_STATION[normalizeAscii(meta.code)] = meta.code;
  for (const alias of meta.aliases) {
    HEADER_NAME_TO_STATION[normalizeAscii(alias)] = meta.code;
  }
}
// Common header display variations on xosodaiphat.com
Object.assign(HEADER_NAME_TO_STATION, {
  tphcm: "xshcm",
  hochiminh: "xshcm",
  thanhphohochiminh: "xshcm",
  hue: "xshue",
  thuathienhue: "xshue",
  bariavungtau: "xsvungtau",
  vungtau: "xsvungtau",
  dalat: "xsdalat",
  lamdong: "xsdalat",
});

function resolveCanonicalStation(raw) {
  const key = String(raw || "").toLowerCase().trim();
  if (STATION_CANONICAL_ALIASES[key]) return STATION_CANONICAL_ALIASES[key];
  if (CANONICAL_STATIONS.includes(key)) return key;
  const norm = normalizeAscii(raw);
  if (HEADER_NAME_TO_STATION[norm]) return HEADER_NAME_TO_STATION[norm];
  for (const [k, code] of Object.entries(HEADER_NAME_TO_STATION)) {
    if (k.length >= 4 && (norm.includes(k) || k.includes(norm))) {
      return code;
    }
  }
  return key;
}

function computePrizeTax(amount) {
  return Math.round(Math.max(0, amount - TAX_THRESHOLD_VND) * TAX_RATE);
}

function getTheoreticalRegionEV(region) {
  const tiers = PRIZE_STRUCTURES[region] || PRIZE_STRUCTURES.nam;
  let grossEv = 0;
  let netEv = 0;
  for (const tier of tiers) {
    const prob = tier.winTicketsPer1M / 1000000;
    const netAmount = tier.amount - computePrizeTax(tier.amount);
    grossEv += prob * tier.amount;
    netEv += prob * netAmount;
  }
  return {
    ticketPrice: TICKET_PRICE_VND,
    grossEv: Math.round(grossEv),
    netEv: Math.round(netEv),
    grossRoiPct: Number((((grossEv - TICKET_PRICE_VND) / TICKET_PRICE_VND) * 100).toFixed(2)),
    netRoiPct: Number((((netEv - TICKET_PRICE_VND) / TICKET_PRICE_VND) * 100).toFixed(2)),
  };
}

module.exports = {
  CANONICAL_STATIONS_META,
  CANONICAL_STATIONS,
  STATIONS,
  STATION_REGIONS,
  STATION_NAMES,
  STATION_CANONICAL_ALIASES,
  WEEKLY_SCHEDULE,
  REGION_LABELS_VN,
  DAY_NAMES_VN,
  PRIZE_ORDER,
  PRIZE_STRUCTURES,
  TAX_THRESHOLD_VND,
  TAX_RATE,
  TICKET_PRICE_VND,
  normalizeAscii,
  resolveCanonicalStation,
  computePrizeTax,
  getTheoreticalRegionEV,
};
