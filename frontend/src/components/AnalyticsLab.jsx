import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Coins,
  Database,
  Flame,
  FlaskConical,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";

const STATIONS_BY_REGION = {
  nam: [
    { value: "xshcm", label: "TP. Hồ Chí Minh" },
    { value: "xsag", label: "An Giang" },
    { value: "xsbaclieu", label: "Bạc Liêu" },
    { value: "xsbentre", label: "Bến Tre" },
    { value: "xsbinhduong", label: "Bình Dương" },
    { value: "xsbinhphuoc", label: "Bình Phước" },
    { value: "xsbinhthuan", label: "Bình Thuận" },
    { value: "xscamau", label: "Cà Mau" },
    { value: "xscantho", label: "Cần Thơ" },
    { value: "xsdalat", label: "Đà Lạt" },
    { value: "xsdongnai", label: "Đồng Nai" },
    { value: "xsdongthap", label: "Đồng Tháp" },
    { value: "xshaugiang", label: "Hậu Giang" },
    { value: "xskiengiang", label: "Kiên Giang" },
    { value: "xslongan", label: "Long An" },
    { value: "xssoctrang", label: "Sóc Trăng" },
    { value: "xstayninh", label: "Tây Ninh" },
    { value: "xstiengiang", label: "Tiền Giang" },
    { value: "xstravinh", label: "Trà Vinh" },
    { value: "xsvinhlong", label: "Vĩnh Long" },
    { value: "xsvungtau", label: "Vũng Tàu" },
  ],
  trung: [
    { value: "xsdanang", label: "Đà Nẵng" },
    { value: "xshue", label: "Thừa Thiên Huế" },
    { value: "xskhanhhoa", label: "Khánh Hòa" },
    { value: "xsbinhdinh", label: "Bình Định" },
    { value: "xsquangnam", label: "Quảng Nam" },
    { value: "xsquangngai", label: "Quảng Ngãi" },
    { value: "xsquangbinh", label: "Quảng Bình" },
    { value: "xsquangtri", label: "Quảng Trị" },
    { value: "xsphuyen", label: "Phú Yên" },
    { value: "xsninhthuan", label: "Ninh Thuận" },
    { value: "xsdaklak", label: "Đắk Lắk" },
    { value: "xsdaknong", label: "Đắk Nông" },
    { value: "xsgialai", label: "Gia Lai" },
    { value: "xskontum", label: "Kon Tum" },
  ],
  bac: [{ value: "xsmb", label: "Miền Bắc (XSMB)" }],
};

const ALL_STATIONS = [
  ...STATIONS_BY_REGION.nam,
  ...STATIONS_BY_REGION.trung,
  ...STATIONS_BY_REGION.bac,
];

function formatVnd(v) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(v || 0));
}

function formatNum(v) {
  return new Intl.NumberFormat("vi-VN").format(Number(v || 0));
}

function heatCellStyle(deviationPct) {
  if (deviationPct >= 22) return "bg-rose-600 text-white ring-1 ring-rose-700/30";
  if (deviationPct >= 10) return "bg-amber-400/85 text-slate-950";
  if (deviationPct > -10) return "bg-slate-100 text-slate-800 hover:bg-slate-200/80";
  if (deviationPct > -22) return "bg-cyan-100 text-cyan-950";
  return "bg-sky-700 text-white";
}

/* ───────────── Custom SVG Dual-Curve Chart: Empirical vs Geometric ───────────── */

function SurvivalCurveChart({ points = [] }) {
  if (!points.length) return null;
  const W = 620;
  const H = 230;
  const padL = 44;
  const padR = 18;
  const padT = 16;
  const padB = 34;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxK = Math.max(1, points[points.length - 1].k);

  const toX = (k) => padL + (k / maxK) * innerW;
  const toY = (pct) => padT + innerH - (Math.min(100, Math.max(0, pct)) / 100) * innerH;

  const empPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${toX(p.k).toFixed(1)},${toY(p.empiricalSurvivalPct).toFixed(1)}`)
    .join(" ");
  const theoPath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${toX(p.k).toFixed(1)},${toY(p.theoreticalSurvivalPct).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible">
      {[0, 25, 50, 75, 100].map((yVal) => {
        const y = toY(yVal);
        return (
          <g key={yVal}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
            <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
              {yVal}%
            </text>
          </g>
        );
      })}
      {points
        .filter((_, idx) => idx % 3 === 0 || idx === points.length - 1)
        .map((p) => (
          <text
            key={p.k}
            x={toX(p.k)}
            y={H - 10}
            textAnchor="middle"
            className="fill-slate-400 text-[10px] font-mono"
          >
            {p.k} kỳ
          </text>
        ))}

      {/* Theoretical Geometric Curve q^k */}
      <path d={theoPath} fill="none" stroke="#f59e0b" strokeWidth="2.4" strokeDasharray="6 4" />
      {/* Empirical Warehouse Curve */}
      <path d={empPath} fill="none" stroke="#0d9488" strokeWidth="2.6" />

      {points
        .filter((_, i) => i % 2 === 0)
        .map((p) => (
          <circle
            key={p.k}
            cx={toX(p.k)}
            cy={toY(p.empiricalSurvivalPct)}
            r="3"
            className="fill-teal-600 stroke-white stroke-[1.5]"
          />
        ))}
    </svg>
  );
}

/* ───────────── Custom SVG Cumulative PnL Backtest Equity Curve ───────────── */

function EquityCurveChart({ curve = [] }) {
  if (!curve.length) return null;
  const W = 680;
  const H = 240;
  const padL = 72;
  const padR = 20;
  const padT = 18;
  const padB = 32;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const vals = curve.map((p) => p.cumulativePnl);
  const minV = Math.min(0, ...vals);
  const maxV = Math.max(0, ...vals);
  const span = Math.max(10000, maxV - minV);

  const toX = (i) => padL + (curve.length === 1 ? innerW / 2 : (i / (curve.length - 1)) * innerW);
  const toY = (v) => padT + innerH - ((v - minV) / span) * innerH;
  const zeroY = toY(0);

  const linePath = curve
    .map((p, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.cumulativePnl).toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L${toX(curve.length - 1).toFixed(1)},${zeroY.toFixed(1)} L${toX(0).toFixed(1)},${zeroY.toFixed(1)} Z`;
  const finalPositive = curve[curve.length - 1].cumulativePnl >= 0;

  const yTicks = [minV, minV + span * 0.5, maxV];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible">
      {yTicks.map((tv, idx) => {
        const y = toY(tv);
        const shortLabel =
          Math.abs(tv) >= 1000000
            ? `${(tv / 1000000).toFixed(1)}tr`
            : `${Math.round(tv / 1000)}k`;
        return (
          <g key={idx}>
            <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
            <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
              {shortLabel}
            </text>
          </g>
        );
      })}

      {/* Breakeven 0 VND axis */}
      <line x1={padL} y1={zeroY} x2={W - padR} y2={zeroY} stroke="#94a3b8" strokeWidth="1.2" />

      <path
        d={areaPath}
        fill={finalPositive ? "rgba(16, 185, 129, 0.14)" : "rgba(244, 63, 94, 0.11)"}
      />
      <path
        d={linePath}
        fill="none"
        stroke={finalPositive ? "#059669" : "#e11d48"}
        strokeWidth="2.3"
      />

      {curve.map((pt, idx) =>
        pt.didWin ? (
          <circle
            key={pt.date}
            cx={toX(idx)}
            cy={toY(pt.cumulativePnl)}
            r="4"
            className="fill-emerald-500 stroke-white stroke-2"
          >
            <title>{`${pt.date}: Trúng giải! PnL lũy kế: ${formatVnd(pt.cumulativePnl)}`}</title>
          </circle>
        ) : null
      )}

      <text x={padL} y={H - 8} className="fill-slate-400 text-[10px] font-mono">
        {curve[0].date}
      </text>
      <text x={W - padR} y={H - 8} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
        {curve[curve.length - 1].date}
      </text>
    </svg>
  );
}

/* ────────────────────── Main Analytics & Backtest Lab ────────────────────── */

export default function AnalyticsLab({ onBackToChecker }) {
  const [activeTab, setActiveTab] = useState("randomness");
  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Randomness & Heatmap filters
  const [auditRegion, setAuditRegion] = useState("nam");
  const [auditStation, setAuditStation] = useState("");
  const [randomnessData, setRandomnessData] = useState(null);
  const [selectedCell, setSelectedCell] = useState(null);
  const [loadingRandomness, setLoadingRandomness] = useState(false);

  // Lo Gan & Gambler's Fallacy filters
  const [loganRegion, setLoganRegion] = useState("nam");
  const [loganStation, setLoganStation] = useState("xshcm");
  const [loganData, setLoganData] = useState(null);
  const [loadingLogan, setLoadingLogan] = useState(false);

  // Financial Backtest state
  const [btStation, setBtStation] = useState("xshcm");
  const [btNumber, setBtNumber] = useState("686868");
  const [btQty, setBtQty] = useState("1");
  const [backtestData, setBacktestData] = useState(null);
  const [loadingBacktest, setLoadingBacktest] = useState(false);

  // Telemetry state
  const [telemetry, setTelemetry] = useState(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const r = await fetch("/api/analytics/overview");
      if (r.ok) setOverview(await r.json());
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const fetchRandomness = useCallback(async (reg, st) => {
    setLoadingRandomness(true);
    try {
      const q = new URLSearchParams({ region: reg });
      if (st) q.set("station", st);
      const r = await fetch(`/api/analytics/randomness?${q}`);
      if (r.ok) {
        const d = await r.json();
        setRandomnessData(d);
        if (d.topHot?.length) setSelectedCell(d.topHot[0]);
      }
    } finally {
      setLoadingRandomness(false);
    }
  }, []);

  const fetchLogan = useCallback(async (reg, st) => {
    setLoadingLogan(true);
    try {
      const q = new URLSearchParams({ region: reg, station: st });
      const r = await fetch(`/api/analytics/logan?${q}`);
      if (r.ok) setLoganData(await r.json());
    } finally {
      setLoadingLogan(false);
    }
  }, []);

  const executeBacktest = useCallback(async (stationCode, ticketNum, qty) => {
    setLoadingBacktest(true);
    try {
      const q = new URLSearchParams({
        station: stationCode,
        number: ticketNum,
        quantity: String(qty || 1),
      });
      const r = await fetch(`/api/analytics/backtest?${q}`);
      if (r.ok) setBacktestData(await r.json());
    } finally {
      setLoadingBacktest(false);
    }
  }, []);

  const fetchTelemetry = useCallback(async () => {
    setLoadingTelemetry(true);
    try {
      const r = await fetch("/api/analytics/telemetry");
      if (r.ok) setTelemetry(await r.json());
    } finally {
      setLoadingTelemetry(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
    fetchRandomness("nam", "");
    fetchLogan("nam", "xshcm");
    executeBacktest("xshcm", "686868", 1);
    fetchTelemetry();
  }, [fetchOverview, fetchRandomness, fetchLogan, executeBacktest, fetchTelemetry]);

  const btMaxDigits = btStation === "xsmb" ? 5 : 6;

  function jumpToBacktestWithLoto(lotoStr) {
    const targetSt = auditStation || (auditRegion === "bac" ? "xsmb" : auditRegion === "trung" ? "xsdanang" : "xshcm");
    const digits = targetSt === "xsmb" ? 5 : 6;
    const prefix = targetSt === "xsmb" ? "123" : "1234";
    const fullTicket = `${prefix}${lotoStr}`.slice(-digits);
    setBtStation(targetSt);
    setBtNumber(fullTicket);
    setActiveTab("backtest");
    executeBacktest(targetSt, fullTicket, btQty);
  }

  const navTabs = [
    {
      id: "randomness",
      label: "Kiểm Định Chi-Square & Heatmap",
      badge: "DA • SciPy",
      icon: <FlaskConical className="h-4 w-4" />,
    },
    {
      id: "logan",
      label: "Chu Kỳ Lô Gan & Gambler's Fallacy",
      badge: "SQL Window",
      icon: <Flame className="h-4 w-4" />,
    },
    {
      id: "backtest",
      label: "Backtest Tài Chính, EV & Thuế",
      badge: "ROI Sim",
      icon: <Coins className="h-4 w-4" />,
    },
    {
      id: "telemetry",
      label: "Product Telemetry & ETL Ops",
      badge: "DE • Logs",
      icon: <Database className="h-4 w-4" />,
    },
  ];

  const maxHourlyChecks = useMemo(() => {
    if (!telemetry?.hourlyDistribution) return 1;
    return Math.max(1, ...telemetry.hourlyDistribution.map((h) => h.checks));
  }, [telemetry]);

  return (
    <main className="relative min-h-screen overflow-x-hidden bg-gradient-to-br from-[#e8f4fc] via-[#f2f6f9] to-[#faf5eb] px-4 py-6 sm:px-6">
      <div className="pointer-events-none absolute -left-32 -top-20 h-[460px] w-[460px] rounded-full bg-teal-200/30 blur-[110px]" />
      <div className="pointer-events-none absolute -bottom-20 -right-28 h-[420px] w-[420px] rounded-full bg-amber-200/25 blur-[110px]" />

      <div className="relative z-10 mx-auto w-full max-w-[1260px]">
        {/* ── Top Bar ── */}
        <nav className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToChecker}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/85 px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm backdrop-blur-sm transition hover:bg-white hover:text-slate-950"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Quay lại Dò Vé Số</span>
          </button>

          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2 text-xs font-semibold text-emerald-900">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              {overview?.storageEngine || "Star Schema Warehouse"}
            </span>
            <button
              type="button"
              onClick={() => {
                fetchOverview();
                fetchTelemetry();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/85 px-3.5 py-2 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-white hover:text-slate-900"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </nav>

        {/* ── Editorial Title ── */}
        <header className="mb-6">
          <div className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-teal-300">
            <Layers className="h-3.5 w-3.5" />
            <span>Data Engineering & Statistical Analytics Observatory</span>
          </div>
          <h1 className="mt-2.5 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Nền Tảng Phân Tích & Kiểm Định Dữ Liệu Xổ Số 3 Miền
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-slate-600">
            Kho dữ liệu Star Schema tự động thu thập kết quả mở thưởng lịch sử của 36 đài, kiểm tra ràng buộc Data Quality,
            kiểm định tính phân phối đều bằng <span className="font-mono font-semibold text-slate-800">SciPy Chi-Square (χ²)</span> và mô phỏng kỳ vọng tài chính (EV).
          </p>
        </header>

        {/* ── 5 DE/DA Warehouse KPI Cards ── */}
        <section className="mb-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
              <span>Tổng Lồng Quay</span>
              <Database className="h-4 w-4 text-teal-600" />
            </div>
            <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">
              {overview ? formatNum(overview.totalDraws) : "..."}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {overview?.minDate ? `${overview.minDate} → ${overview.maxDate}` : "Đang tải phạm vi ngày"}
            </p>
          </div>

          <div className="rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
              <span>Data Quality SLA</span>
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 font-mono text-2xl font-extrabold text-emerald-700">
              {overview ? `${overview.dqPassRatePct}%` : "..."}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {overview ? `${formatNum(overview.validStationSessions)}/${formatNum(overview.totalStationSessions)} phiên đủ 18–27 giải` : "..."}
            </p>
          </div>

          <div className="rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
              <span>Số Trùng Bảo Toàn</span>
              <CheckCircle2 className="h-4 w-4 text-cyan-600" />
            </div>
            <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">
              {overview ? formatNum(overview.duplicatesPreserved) : "..."}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Khắc phục lỗi <code className="font-mono text-rose-600">Set()</code> làm mất giải trùng
            </p>
          </div>

          <div className="rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
              <span>Đài Chuẩn Hóa</span>
              <Activity className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">
              {overview ? `${overview.activeStations} đài` : "..."}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {overview ? `${formatNum(overview.totalDays)} ngày mở thưởng` : "..."}
            </p>
          </div>

          <div className="rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
              <span>Event Dò Vé</span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 font-mono text-2xl font-extrabold text-slate-900">
              {telemetry ? formatNum(telemetry.totalChecks) : "..."}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Latency TB: <strong className="font-mono">{telemetry?.avgLatencyMs || 0} ms</strong>
            </p>
          </div>
        </section>

        {/* ── Sub-navigation Tabs ── */}
        <div className="mb-6 flex flex-wrap gap-2 rounded-2xl border border-white/60 bg-white/75 p-1.5 backdrop-blur-sm card-shadow">
          {navTabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold transition-all ${
                  active
                    ? "bg-slate-900 text-white shadow-md"
                    : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] ${
                    active ? "bg-teal-500/25 text-teal-200" : "bg-slate-200/70 text-slate-600"
                  }`}
                >
                  {t.badge}
                </span>
              </button>
            );
          })}
        </div>

        {/* ═══════════════════ TAB 1: CHI-SQUARE & 00-99 HEATMAP ═══════════════════ */}
        {activeTab === "randomness" && (
          <div className="space-y-5">
            {/* Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
              <div className="flex flex-wrap items-center gap-2">
                {["nam", "trung", "bac"].map((rKey) => (
                  <button
                    key={rKey}
                    type="button"
                    onClick={() => {
                      setAuditRegion(rKey);
                      setAuditStation("");
                      fetchRandomness(rKey, "");
                    }}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      auditRegion === rKey && !auditStation
                        ? "bg-teal-700 text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {rKey === "nam" ? "Toàn Miền Nam" : rKey === "trung" ? "Toàn Miền Trung" : "Miền Bắc (XSMB)"}
                  </button>
                ))}

                <select
                  value={auditStation}
                  onChange={(e) => {
                    const st = e.target.value;
                    setAuditStation(st);
                    fetchRandomness(auditRegion, st);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
                >
                  <option value="">-- Hoặc lọc riêng từng đài trong miền --</option>
                  {(STATIONS_BY_REGION[auditRegion] || []).map((s) => (
                    <option key={s.value} value={s.value}>
                      Đài {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {randomnessData && (
                <p className="text-xs text-slate-500">
                  Mẫu kiểm định: <strong className="font-mono text-slate-800">{formatNum(randomnessData.totalDraws)}</strong> lồng quay • Kỳ vọng đều mỗi số:{" "}
                  <strong className="font-mono text-slate-800">{randomnessData.expectedPerLoto}</strong> lần
                </p>
              )}
            </div>

            {loadingRandomness && (
              <div className="rounded-2xl bg-white/80 p-8 text-center text-sm text-slate-500">
                Đang tính toán thống kê Chi-Square (χ²)...
              </div>
            )}

            {!loadingRandomness && randomnessData && (
              <>
                {/* 3 Hypothesis Test Result Cards */}
                <div className="grid gap-4 md:grid-cols-3">
                  {[
                    {
                      title: "Kiểm định Phân phối Đều 100 Lô (00–99)",
                      subtitle: "H₀: P(00) = ... = P(99) = 1.00% (df = 99)",
                      test: randomnessData.chiSquareTest.loto100,
                    },
                    {
                      title: "Kiểm định Chữ số Hàng Chục (Đầu 0–9)",
                      subtitle: "H₀: P(Đầu 0) = ... = P(Đầu 9) = 10.0% (df = 9)",
                      test: randomnessData.chiSquareTest.head10,
                    },
                    {
                      title: "Kiểm định Chữ số Hàng Đơn Vị (Đuôi 0–9)",
                      subtitle: "H₀: P(Đuôi 0) = ... = P(Đuôi 9) = 10.0% (df = 9)",
                      test: randomnessData.chiSquareTest.tail10,
                    },
                  ].map((item) => (
                    <div
                      key={item.title}
                      className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-400">{item.subtitle}</p>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold ${
                            item.test.isUniform95
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {item.test.isUniform95 ? "PASS H₀ (p≥0.05)" : "LỆCH MẪU (p<0.05)"}
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-400">Thống kê χ²</span>
                          <p className="font-mono text-lg font-extrabold text-slate-900">
                            {item.test.statistic}
                          </p>
                          <span className="font-mono text-[10px] text-slate-400">
                            Ngưỡng α=0.05: {item.test.criticalValue95}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold uppercase text-slate-400">Giá trị p-value</span>
                          <p
                            className={`font-mono text-lg font-extrabold ${
                              item.test.isUniform95 ? "text-emerald-700" : "text-amber-700"
                            }`}
                          >
                            {item.test.pValue}
                          </p>
                          <span className="text-[10px] text-slate-500">
                            {item.test.isUniform95 ? "Phân phối ngẫu nhiên đều" : "Có dao động mẫu"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* 10x10 Heatmap + Selected Cell Inspector */}
                <div className="grid gap-5 lg:grid-cols-[1.45fr_0.85fr]">
                  <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Ma Trận Nhiệt Tần Suất 2 Số Cuối (00–99) • {randomnessData.scopeLabel}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Bấm vào bất kỳ ô số nào để xem độ lệch so với kỳ vọng chuẩn và chạy Backtest.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                        <span className="rounded bg-sky-700 px-1.5 py-0.5 text-white">Ít về (-22%)</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">Chuẩn (±10%)</span>
                        <span className="rounded bg-amber-400/85 px-1.5 py-0.5 text-slate-950">+10%</span>
                        <span className="rounded bg-rose-600 px-1.5 py-0.5 text-white">Nóng (+22%)</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-10 gap-1.5">
                      {randomnessData.heatmapCells.map((cell) => {
                        const isSelected = selectedCell?.loto === cell.loto;
                        return (
                          <button
                            key={cell.loto}
                            type="button"
                            onClick={() => setSelectedCell(cell)}
                            className={`group flex flex-col items-center justify-center rounded-lg py-1.5 transition-transform active:scale-95 ${heatCellStyle(
                              cell.deviationPct
                            )} ${isSelected ? "ring-2 ring-slate-900 scale-[1.05] z-10" : ""}`}
                          >
                            <span className="font-mono text-xs font-extrabold leading-tight">
                              {cell.loto}
                            </span>
                            <span className="font-mono text-[10px] opacity-80">{cell.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Inspector & Station Leaderboard */}
                  <div className="space-y-4">
                    {selectedCell && (
                      <div className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-white shadow-lg">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-widest text-teal-300">
                            Chi tiết cặp số đang chọn
                          </span>
                          <span className="rounded-lg bg-white/10 px-2.5 py-1 font-mono text-xs">
                            Lần cuối: {selectedCell.lastSeen || "—"}
                          </span>
                        </div>

                        <div className="mt-3 flex items-baseline gap-4">
                          <span className="font-mono text-4xl font-extrabold text-amber-300">
                            {selectedCell.loto}
                          </span>
                          <div className="text-xs text-slate-300">
                            <p>
                              Số lần xuất hiện: <strong className="font-mono text-white">{selectedCell.count}</strong> (Kỳ vọng:{" "}
                              <span className="font-mono">{selectedCell.expected}</span>)
                            </p>
                            <p className="mt-0.5">
                              Tỷ trọng thực nghiệm: <strong className="font-mono text-white">{selectedCell.pct}%</strong> (Độ lệch:{" "}
                              <strong
                                className={`font-mono ${
                                  selectedCell.deviationPct >= 0 ? "text-amber-300" : "text-cyan-300"
                                }`}
                              >
                                {selectedCell.deviationPct > 0 ? `+${selectedCell.deviationPct}%` : `${selectedCell.deviationPct}%`}
                              </strong>
                              )
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => jumpToBacktestWithLoto(selectedCell.loto)}
                          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-teal-400"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Mô phỏng mua vé đuôi {selectedCell.loto} suốt 1 năm qua</span>
                        </button>
                      </div>
                    )}

                    {/* SciPy Audit Table across Stations */}
                    <div className="rounded-2xl border border-white/70 bg-white/90 p-4 card-shadow">
                      <h4 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                        Bảng Kiểm Định SciPy χ² Từng Đài Trong Miền
                      </h4>
                      <div className="scrollbar-thin max-h-[275px] overflow-auto rounded-xl border border-slate-100">
                        <table className="w-full border-collapse text-xs">
                          <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase text-slate-400">
                            <tr>
                              <th className="px-3 py-2 text-left">Đài</th>
                              <th className="px-2 py-2 text-right">Mẫu</th>
                              <th className="px-2 py-2 text-right">χ²</th>
                              <th className="px-3 py-2 text-right">p-value</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(randomnessData.stationAudits || []).map((st) => (
                              <tr
                                key={st.scope_key}
                                onClick={() => {
                                  setAuditStation(st.scope_key);
                                  fetchRandomness(auditRegion, st.scope_key);
                                }}
                                className="cursor-pointer border-t border-slate-100 transition hover:bg-teal-50/50"
                              >
                                <td className="px-3 py-2 font-semibold text-slate-800">
                                  {st.scope_label}
                                </td>
                                <td className="px-2 py-2 text-right font-mono text-slate-500">
                                  {st.total_draws}
                                </td>
                                <td className="px-2 py-2 text-right font-mono text-slate-700">
                                  {Number(st.chi2_loto_100).toFixed(1)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-bold">
                                  <span
                                    className={
                                      st.is_uniform_95 ? "text-emerald-700" : "text-amber-600"
                                    }
                                  >
                                    {Number(st.p_value_loto).toFixed(3)}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══════════════════ TAB 2: LO GAN & GAMBLER'S FALLACY ═══════════════════ */}
        {activeTab === "logan" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/70 bg-white/85 p-4 card-shadow">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Chọn đài phân tích chuỗi vắng mặt:
                </span>
                <select
                  value={loganStation}
                  onChange={(e) => {
                    const st = e.target.value;
                    const reg =
                      st === "xsmb"
                        ? "bac"
                        : STATIONS_BY_REGION.trung.some((x) => x.value === st)
                          ? "trung"
                          : "nam";
                    setLoganRegion(reg);
                    setLoganStation(st);
                    fetchLogan(reg, st);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 outline-none focus:border-teal-500"
                >
                  {ALL_STATIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label} ({s.value})
                    </option>
                  ))}
                </select>
              </div>

              {loganData && (
                <p className="text-xs text-slate-500">
                  Số phiên quay: <strong className="font-mono text-slate-800">{loganData.totalSessions}</strong> kỳ • Xác suất 1 số xuất hiện trong 1 kỳ ({loganData.drawsPerSession} giải):{" "}
                  <strong className="font-mono text-teal-700">1 - 0.99^{loganData.drawsPerSession} = {loganData.theoreticalHitProbPct}%</strong>
                </p>
              )}
            </div>

            {loadingLogan && (
              <div className="rounded-2xl bg-white/80 p-8 text-center text-sm text-slate-500">
                Đang chạy truy vấn Window Functions (LAG / Gaps & Islands)...
              </div>
            )}

            {!loadingLogan && loganData && (
              <>
                <div className="grid gap-5 lg:grid-cols-2">
                  {/* Chart 1: Survival Curve */}
                  <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Phân Phối Chuỗi Vắng Mặt: Thực Nghiệm vs Lý Thuyết Hình Học
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Tỷ lệ các chuỗi vắng mặt kéo dài ít nhất <span className="font-mono">k</span> kỳ liên tiếp trên đài {loganData.stationName}.
                        </p>
                      </div>
                    </div>

                    <div className="mb-2 flex items-center gap-4 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5 text-teal-700">
                        <span className="h-2.5 w-2.5 rounded-full bg-teal-600" /> Thực nghiệm từ DB
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-amber-600">
                        <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-500" /> Lý thuyết q^k = ({loganData.theoreticalMissProbPct}%)^k
                      </span>
                    </div>

                    <SurvivalCurveChart points={loganData.survivalCurve} />
                  </div>

                  {/* Chart 2: Gambler's Fallacy Debunker */}
                  <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
                    <h3 className="text-base font-extrabold text-slate-900">
                      Kiểm Chứng Thực Nghiệm "Ngụy Biện Con Bạc" (Gambler&apos;s Fallacy)
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Nếu một cặp số đã &ldquo;gan&rdquo; nhiều kỳ liên tiếp, xác suất nó về ở <strong>kỳ ngay tiếp theo</strong> có cao hơn bình thường ({loganData.theoreticalHitProbPct}%) không?
                    </p>

                    <div className="mt-4 space-y-3">
                      {loganData.gamblersFallacyAudit.map((row) => (
                        <div key={row.minStreak} className="rounded-xl bg-slate-50 p-3">
                          <div className="mb-1.5 flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-800">
                              {row.label}{" "}
                              <span className="font-mono text-[11px] font-normal text-slate-400">
                                (n={formatNum(row.sampleSize)})
                              </span>
                            </span>
                            <span className="font-mono font-bold text-teal-700">
                              Thực tế về: {row.empiricalHitRatePct}%{" "}
                              <span className="text-[10px] font-normal text-slate-400">
                                (Lý thuyết: {row.theoreticalHitRatePct}%)
                              </span>
                            </span>
                          </div>
                          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-teal-600 transition-all"
                              style={{ width: `${Math.min(100, row.empiricalHitRatePct * 2.5)}%` }}
                            />
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-amber-500"
                              style={{ left: `${Math.min(100, row.theoreticalHitRatePct * 2.5)}%` }}
                              title={`Chuẩn lý thuyết: ${row.theoreticalHitRatePct}%`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <p className="mt-3 rounded-xl border border-teal-100 bg-teal-50/70 p-3 text-xs text-teal-900">
                      <strong>Insight Thống kê (DA):</strong> Dù số đã vắng mặt ≥ 8 hay ≥ 10 kỳ, xác suất xuất hiện ở kỳ kế tiếp vẫn dao động quanh hằng số{" "}
                      <strong className="font-mono">{loganData.theoreticalHitProbPct}%</strong> (tính chất không nhớ <em>Memorylessness</em> của phân phối hình học). Chiến thuật &ldquo;nuôi gấp thếp lô gan&rdquo; không làm tăng xác suất trúng.
                    </p>
                  </div>
                </div>

                {/* Top 12 Current Droughts */}
                <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow">
                  <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-slate-600">
                    Top 12 Cặp Số Đang Vắng Mặt Lâu Nhất Hiện Tại ({loganData.stationName})
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                    {loganData.topLoGan.map((item) => (
                      <div
                        key={item.loto}
                        className="rounded-xl border border-slate-200/80 bg-gradient-to-b from-white to-slate-50 p-3.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-2xl font-extrabold text-slate-900">
                            {item.loto}
                          </span>
                          <span className="rounded-md bg-rose-100 px-2 py-0.5 font-mono text-xs font-bold text-rose-800">
                            {item.currentMissedSessions} kỳ
                          </span>
                        </div>
                        <p className="mt-2 text-[11px] text-slate-500">
                          Max lịch sử: <strong className="font-mono text-slate-700">{item.maxHistoricalGap} kỳ</strong>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          XS xảy ra: <strong className="font-mono text-slate-700">{item.survivalProbPct}%</strong>
                        </p>
                        <p className="mt-1 font-mono text-[10px] text-slate-400">
                          Về cuối: {item.lastSeenDate || "Chưa về"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══════════════════ TAB 3: HISTORICAL FINANCIAL BACKTEST ═══════════════════ */}
        {activeTab === "backtest" && (
          <div className="space-y-5">
            {/* Simulator Input Form */}
            <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
              <div className="grid gap-4 md:grid-cols-[1.2fr_1fr_130px_auto]">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-500">
                    Đài mở thưởng
                  </label>
                  <select
                    value={btStation}
                    onChange={(e) => {
                      const nextSt = e.target.value;
                      setBtStation(nextSt);
                      const reqLen = nextSt === "xsmb" ? 5 : 6;
                      setBtNumber((prev) => prev.slice(-reqLen).padStart(reqLen, "6"));
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 outline-none focus:border-teal-500"
                  >
                    {ALL_STATIONS.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label} ({s.value})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-500">
                    Bộ số mua cố định mỗi kỳ ({btMaxDigits} chữ số)
                  </label>
                  <input
                    type="text"
                    maxLength={btMaxDigits}
                    value={btNumber}
                    onChange={(e) =>
                      setBtNumber(e.target.value.replace(/\D/g, "").slice(0, btMaxDigits))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-500"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-500">
                    Số vé / kỳ
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={btQty}
                    onChange={(e) => setBtQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-center font-mono text-sm font-bold text-slate-900 outline-none focus:border-teal-500"
                  />
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={loadingBacktest}
                    onClick={() => executeBacktest(btStation, btNumber, btQty)}
                    className="inline-flex h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-bold text-white shadow-md transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Play className="h-4 w-4 text-teal-400" />
                    <span>{loadingBacktest ? "Đang quét..." : "Chạy Backtest"}</span>
                  </button>
                </div>
              </div>

              {/* Quick Presets */}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-400">Mẫu thử nhanh:</span>
                {[
                  { label: "Lộc Phát (686868)", num: btMaxDigits === 5 ? "86868" : "686868" },
                  { label: "Thần Tài (397979)", num: btMaxDigits === 5 ? "97979" : "397979" },
                  { label: "Sảnh Tiến (123456)", num: btMaxDigits === 5 ? "12345" : "123456" },
                  {
                    label: "Ngẫu nhiên",
                    num: String(Math.floor(Math.random() * Math.pow(10, btMaxDigits))).padStart(
                      btMaxDigits,
                      "0"
                    ),
                  },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setBtNumber(p.num);
                      executeBacktest(btStation, p.num, btQty);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {backtestData && (
              <>
                {/* Financial Summary Metrics */}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-white/70 bg-white/90 p-4 card-shadow">
                    <span className="text-[11px] font-bold uppercase text-slate-400">
                      Tổng Vốn Mua Vé ({backtestData.sessionsCount} kỳ)
                    </span>
                    <p className="mt-1.5 font-mono text-xl font-extrabold text-slate-900">
                      {formatVnd(backtestData.totalInvested)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatNum(backtestData.totalTicketsBought)} vé × 10.000đ ({backtestData.dateFrom} → {backtestData.dateTo})
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/70 bg-white/90 p-4 card-shadow">
                    <span className="text-[11px] font-bold uppercase text-slate-400">
                      Tổng Thưởng Thực Nhận (Sau Thuế)
                    </span>
                    <p className="mt-1.5 font-mono text-xl font-extrabold text-teal-700">
                      {formatVnd(backtestData.totalNetWon)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Thuế TNCN khấu trừ: <strong className="font-mono">{formatVnd(backtestData.totalTaxPaid)}</strong>
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/70 bg-white/90 p-4 card-shadow">
                    <span className="text-[11px] font-bold uppercase text-slate-400">
                      Lợi Nhuận Ròng (Net PnL) & ROI
                    </span>
                    <p
                      className={`mt-1.5 flex items-center gap-1.5 font-mono text-xl font-extrabold ${
                        backtestData.netProfit >= 0 ? "text-emerald-700" : "text-rose-600"
                      }`}
                    >
                      {backtestData.netProfit >= 0 ? (
                        <TrendingUp className="h-5 w-5" />
                      ) : (
                        <TrendingDown className="h-5 w-5" />
                      )}
                      <span>{formatVnd(backtestData.netProfit)}</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      ROI thực nghiệm: <strong className="font-mono">{backtestData.roiPct}%</strong> • Trúng{" "}
                      <strong>{backtestData.winningSessions}</strong>/{backtestData.sessionsCount} kỳ
                    </p>
                  </div>

                  <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 card-shadow">
                    <span className="text-[11px] font-bold uppercase text-amber-800">
                      Kỳ Vọng Toán Học (Theoretical EV)
                    </span>
                    <p className="mt-1.5 font-mono text-xl font-extrabold text-amber-950">
                      {formatVnd(backtestData.theoreticalBenchmark.netEv)} / vé 10k
                    </p>
                    <p className="mt-1 text-xs text-amber-800">
                      ROI kỳ vọng dài hạn:{" "}
                      <strong className="font-mono">
                        {backtestData.theoreticalBenchmark.netRoiPct}%
                      </strong>{" "}
                      (Trước thuế: {backtestData.theoreticalBenchmark.grossRoiPct}%)
                    </p>
                  </div>
                </div>

                {/* Equity Curve + Winning Breakdown */}
                <div className="grid gap-5 lg:grid-cols-[1.45fr_0.85fr]">
                  <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900">
                          Đường Cong Dòng Tiền Lũy Kế (Cumulative Net PnL) • Vé{" "}
                          <span className="font-mono text-teal-700">{backtestData.ticketSimulated}</span>
                        </h3>
                        <p className="text-xs text-slate-500">
                          Chấm xanh đánh dấu những ngày bộ số trúng thưởng trên dữ liệu lịch sử thật của đài {backtestData.stationName}.
                        </p>
                      </div>
                    </div>
                    <EquityCurveChart curve={backtestData.equityCurve} />
                  </div>

                  <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow">
                    <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-slate-600">
                      Lịch Sử Các Kỳ Trúng Giải Thực Tế
                    </h3>
                    {backtestData.winningHistory.length === 0 ? (
                      <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-500">
                        Bộ số <strong className="font-mono">{backtestData.ticketSimulated}</strong> chưa trúng giải nào trong{" "}
                        {backtestData.sessionsCount} kỳ mở thưởng vừa qua của đài {backtestData.stationName}.
                      </div>
                    ) : (
                      <div className="scrollbar-thin max-h-[250px] space-y-2 overflow-auto pr-1">
                        {backtestData.winningHistory.map((w) => (
                          <div
                            key={w.date}
                            className="flex items-center justify-between rounded-xl border border-emerald-100 bg-emerald-50/70 px-3.5 py-2.5 text-xs"
                          >
                            <div>
                              <p className="font-mono font-bold text-slate-900">{w.date}</p>
                              <p className="text-[11px] text-emerald-800">
                                Giải: <strong>{w.prizes.join(", ")}</strong>
                              </p>
                            </div>
                            <div className="text-right font-mono">
                              <p className="font-extrabold text-emerald-800">
                                +{formatVnd(w.netWon)}
                              </p>
                              {w.taxPaid > 0 && (
                                <p className="text-[10px] text-slate-500">
                                  Thuế: {formatVnd(w.taxPaid)}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══════════════════ TAB 4: TELEMETRY & DE PIPELINE OPS ═══════════════════ */}
        {activeTab === "telemetry" && (
          <div className="space-y-5">
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Human Number Bias */}
              <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  <h3 className="text-base font-extrabold text-slate-900">
                    Product Analytics: Thiên Lệch Chọn Số Của Người Dùng (Human Number Bias)
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  So sánh phân phối đuôi vé người dùng thực tế bấm tra cứu (<code className="font-mono">fact_ticket_checks</code>) với xác suất chuẩn đều.
                </p>

                {telemetry && (
                  <>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl bg-amber-50/80 p-3.5 border border-amber-200/60">
                        <span className="text-[10px] font-bold uppercase text-amber-800">
                          Nhóm Số Tâm Linh (39, 79, 68, 86, 88...)
                        </span>
                        <p className="mt-1 font-mono text-2xl font-extrabold text-amber-950">
                          {telemetry.humanBiasMetrics.luckyActualSharePct}%{" "}
                          <span className="text-xs font-semibold text-amber-700">
                            ({telemetry.humanBiasMetrics.luckyLiftRatio}x kỳ vọng)
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-amber-800/80">
                          Kỳ vọng ngẫu nhiên (11 số): {telemetry.humanBiasMetrics.luckyExpectedUniformPct}%
                        </p>
                      </div>

                      <div className="rounded-xl bg-cyan-50/80 p-3.5 border border-cyan-200/60">
                        <span className="text-[10px] font-bold uppercase text-cyan-800">
                          Nhóm Số Ngày Sinh (01 → 31)
                        </span>
                        <p className="mt-1 font-mono text-2xl font-extrabold text-cyan-950">
                          {telemetry.humanBiasMetrics.birthdayActualSharePct}%{" "}
                          <span className="text-xs font-semibold text-cyan-700">
                            ({telemetry.humanBiasMetrics.birthdayLiftRatio}x kỳ vọng)
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11px] text-cyan-800/80">
                          Kỳ vọng ngẫu nhiên (31 số): {telemetry.humanBiasMetrics.birthdayExpectedUniformPct}%
                        </p>
                      </div>
                    </div>

                    <h4 className="mt-4 mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                      Top Đuôi Số Được Tra Cứu Nhiều Nhất
                    </h4>
                    {telemetry.topSearchedLotos.length === 0 ? (
                      <p className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">
                        Chưa có lượt dò vé nào được ghi nhận. Hãy thử dò một vài vé ở màn hình chính để xem dữ liệu real-time đổ về bảng Fact!
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {telemetry.topSearchedLotos.map((item) => (
                          <div
                            key={item.loto}
                            className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                              item.isCulturalLucky
                                ? "border-amber-300 bg-amber-50 text-amber-950"
                                : "border-slate-200 bg-slate-50 text-slate-800"
                            }`}
                          >
                            <span className="font-mono font-extrabold">{item.loto}</span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {item.checks} lượt ({item.sharePct}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Hourly Search Traffic */}
              <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow-lg">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-teal-600" />
                  <h3 className="text-base font-extrabold text-slate-900">
                    Phân Bố Lưu Lượng Tra Cứu Theo Khung Giờ (GMT+7)
                  </h3>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Giúp lập lịch pre-warm cache và scale worker trước giờ mở thưởng 3 miền (16h15 – 18h45).
                </p>

                {telemetry && (
                  <div className="mt-5 flex h-44 items-end gap-1 rounded-xl bg-slate-50 p-3">
                    {telemetry.hourlyDistribution.map((h) => {
                      const heightPct =
                        h.checks > 0 ? Math.max(10, Math.round((h.checks / maxHourlyChecks) * 100)) : 4;
                      const isPeakWindow = h.hour >= 16 && h.hour <= 19;
                      return (
                        <div key={h.hour} className="flex flex-1 flex-col items-center gap-1">
                          <div className="flex h-32 w-full items-end">
                            <div
                              className={`w-full rounded-t transition-all ${
                                h.checks === 0
                                  ? "bg-slate-200"
                                  : isPeakWindow
                                    ? "bg-teal-600"
                                    : "bg-slate-700"
                              }`}
                              style={{ height: `${heightPct}%` }}
                              title={`${h.label}: ${h.checks} lượt dò vé`}
                            />
                          </div>
                          {h.hour % 3 === 0 && (
                            <span className="font-mono text-[9px] text-slate-400">{h.hour}h</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* DE Pipeline Observability Audit Table */}
            <div className="rounded-2xl border border-white/70 bg-white/90 p-5 card-shadow">
              <h3 className="mb-1 text-base font-extrabold text-slate-900">
                Nhật Ký Vận Hành ELT Pipeline (<code className="font-mono text-sm">etl_pipeline_runs</code>)
              </h3>
              <p className="mb-3 text-xs text-slate-500">
                Theo dõi lịch sử các job Backfill & Daily Incremental từ Python ELT / GitHub Actions.
              </p>

              <div className="overflow-x-auto rounded-xl border border-slate-100">
                <table className="w-full border-collapse text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Run ID</th>
                      <th className="px-3 py-2.5 text-left">Chế độ</th>
                      <th className="px-3 py-2.5 text-left">Phạm vi ngày</th>
                      <th className="px-3 py-2.5 text-right">HTTP Pages</th>
                      <th className="px-3 py-2.5 text-right">Đài đạt DQ</th>
                      <th className="px-3 py-2.5 text-right">Rows Upserted</th>
                      <th className="px-3 py-2.5 text-right">Lỗi DQ</th>
                      <th className="px-3 py-2.5 text-center">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(overview?.recentEtlRuns || []).map((run) => (
                      <tr key={run.run_id} className="border-t border-slate-100">
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-700">
                          #{run.run_id}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600">{run.run_mode}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-600">
                          {run.date_from} → {run.date_to}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatNum(run.pages_fetched)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatNum(run.stations_validated)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">
                          {formatNum(run.rows_upserted)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {run.dq_anomalies}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span className="rounded-md bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-800">
                            {run.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
