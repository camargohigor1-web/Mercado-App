import { useState, useEffect, useMemo } from "react";
import { useTheme } from "../hooks/useTheme";
import { useAppContext } from "../context/AppContext";
import { useBrowserBackClose } from "../hooks/useBrowserBackClose";
import { Icon } from "./Icon";
import { Card, Badge, Empty, StatBox, BarChart, LineChart } from "./ui";
import type { LineChartPoint } from "./ui";
import { CategoryPills } from "./ShoppingListSection";
import { PriceReferenceLine, PriceShelfTester, PriceStatsGrid } from "./PriceReference";
import { fmt, fmtN, getDisplayFactor, getDisplayUnit, calcStats, calcPurchaseHabitStats, matchesSearch, calcPriceReference } from "../utils";
import type { Item, ItemStats, Purchase } from "../types";

interface HistorySectionProps {
  onGoToNewPurchase?: () => void;
  onRepeatPurchase?: (purchase: Purchase) => void;
  initialPurchaseId?: string;
  initialHighlightedProductId?: string;
  onNavigateAway?: () => void;
  initialItemId?: string;
  onOpenCompare?: () => void;
}

function habitQuantity(item: Item, qty: number, internalQty: number | null, factor: number) {
  if (item.type === "packaged" && internalQty !== null) return `${fmtN(internalQty, 0)} ${item.pkgUnit || "un"}`;
  return item.type === "bulk" ? `${fmtN(qty * factor, 2)} ${getDisplayUnit(item)}` : `${fmtN(qty, 1)} emb`;
}

type QuickPeriod = "all" | "30d" | "3m" | "1y" | "custom" | `month:${string}`;
const QUICK_PERIODS: { id: QuickPeriod; label: string }[] = [
  { id: "all", label: "Tudo" },
  { id: "30d", label: "Últimos 30 dias" },
  { id: "3m", label: "Últimos 3 meses" },
  { id: "1y", label: "Último ano" },
];

function monthLabel(key: string) {
  return new Date(`${key}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }).replace(".", "");
}

export function HistorySection({ onGoToNewPurchase, onRepeatPurchase, initialPurchaseId, initialHighlightedProductId, onNavigateAway, initialItemId, onOpenCompare }: HistorySectionProps) {
  const { isDark } = useTheme();
  const { items, markets, purchases } = useAppContext();

  const initialPurchase = initialPurchaseId ? purchases.find(p => p.id === initialPurchaseId) ?? null : null;
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState("");
  const [sortBy, setSortBy] = useState<"freq" | "alpha" | "recent" | "alta">("freq");
  const [selectedItem, setSelectedItem] = useState<{ item: Item; stats: ReturnType<typeof calcStats> } | null>(() => {
    if (!initialItemId) return null;
    const item = items.find(i => i.id === initialItemId) ?? null;
    if (!item) return null;
    const stats = calcStats(item.id, items, purchases, []);
    return stats ? { item, stats } : null;
  });
  const [selectedPurchase, setSelectedPurchase] = useState<Purchase | null>(initialPurchase);
  const [subTab, setSubTab] = useState<"products" | "purchases">(initialPurchase ? "purchases" : "products");
  const [highlightedProductId, setHighlightedProductId] = useState<string | undefined>(initialHighlightedProductId);
  const [returnToItem, setReturnToItem] = useState<{ item: Item; stats: ReturnType<typeof calcStats> } | null>(null);
  const [returnToPurchase, setReturnToPurchase] = useState<Purchase | null>(null);
  const [historyDateFrom, setHistoryDateFrom] = useState("");
  const [historyDateTo, setHistoryDateTo] = useState("");
  const [productDetailTab, setProductDetailTab] = useState<"habits" | "prices">("prices");
  const [quickPeriod, setQuickPeriod] = useState<QuickPeriod>("all");
  const [showCustomDates, setShowCustomDates] = useState(false);

  function applyQuickPeriod(id: QuickPeriod) {
    setQuickPeriod(id);
    if (id === "all") { setHistoryDateFrom(""); setHistoryDateTo(""); return; }
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const daysAgo = id === "30d" ? 29 : id === "3m" ? 89 : 364;
    const from = new Date(now); from.setDate(now.getDate() - daysAgo);
    setHistoryDateFrom(from.toISOString().slice(0, 10)); setHistoryDateTo(today);
  }

  function applyMonth(key: string) {
    const [y, m] = key.split("-").map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    setQuickPeriod(`month:${key}`);
    setHistoryDateFrom(`${key}-01`);
    setHistoryDateTo(`${key}-${String(lastDay).padStart(2, "0")}`);
  }

  const purchaseMonths = [...new Set(purchases.map(p => p.date.slice(0, 7)))].sort().reverse();

  const closeSelectedItem = useBrowserBackClose(selectedItem !== null, () => {
    setSelectedItem(null);
    if (returnToPurchase) { setSelectedPurchase(returnToPurchase); setReturnToPurchase(null); }
  });
  const closeSelectedPurchase = useBrowserBackClose(selectedPurchase !== null, () => {
    setSelectedPurchase(null);
    setHighlightedProductId(undefined);
    if (returnToItem) { setSelectedItem(returnToItem); setReturnToItem(null); }
    else onNavigateAway?.();
  });

  useEffect(() => {
    if (highlightedProductId && selectedPurchase) {
      const el = document.getElementById(`item-${highlightedProductId}`);
      if (el) setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
      const t = setTimeout(() => setHighlightedProductId(undefined), 2500);
      return () => clearTimeout(t);
    }
  }, [highlightedProductId, selectedPurchase]);

  useEffect(() => {
    if (selectedItem) setProductDetailTab("prices");
  }, [selectedItem?.item.id]);

  const getMkt  = (id: string) => markets.find(m => m.id === id)?.name || "Mercado";
  const getItem = (id: string) => items.find(i => i.id === id);

  // Compras dentro do período selecionado pelos filtros rápidos (ou todo o histórico, se "Tudo").
  const purchasesInRange = useMemo(() => purchases.filter(p => {
    if (historyDateFrom && p.date < historyDateFrom) return false;
    if (historyDateTo && p.date > historyDateTo) return false;
    return true;
  }), [purchases, historyDateFrom, historyDateTo]);

  const withStats = items
    .map(item => ({ item, stats: calcStats(item.id, items, purchasesInRange, []) }))
    .filter(({ stats }) => stats !== null)
    .filter(({ item }) => matchesSearch(search, item.name, item.category))
    .filter(({ item }) => !filterCat || item.category === filterCat);

  const lastPurchaseDateByItem: Record<string, string> = {};
  const lastMarketByItem: Record<string, string> = {};
  purchasesInRange.forEach(p => p.lines.forEach(l => {
    if (!lastPurchaseDateByItem[l.itemId] || p.date > lastPurchaseDateByItem[l.itemId]) {
      lastPurchaseDateByItem[l.itemId] = p.date;
      lastMarketByItem[l.itemId] = getMkt(p.marketId);
    }
  }));

  const sortedPurchases = [...purchasesInRange].sort((a, b) => b.date.localeCompare(a.date));
  const filteredPurchases = sortedPurchases.filter(p => {
    return matchesSearch(search, getMkt(p.marketId), p.date, p.note,
      ...p.lines.flatMap(l => [getItem(l.itemId)?.name, l.brand]));
  });

  const groupedByDate: Record<string, Purchase[]> = {};
  filteredPurchases.forEach(p => {
    const dateKey = new Date(p.date + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    if (!groupedByDate[dateKey]) groupedByDate[dateKey] = [];
    groupedByDate[dateKey].push(p);
  });

  // Maior alta: último preço contra a mediana do histórico (robusta a lançamento
  // com unidade trocada). Acima de 150% é quase certamente erro de unidade, não alta.
  const altaPct = (item: Item) => {
    const ref = calcPriceReference(item, purchasesInRange);
    if (!ref || ref.count < 2) return -Infinity;
    const prices: number[] = [];
    purchasesInRange.forEach(p => p.lines.forEach(l => {
      if (l.itemId !== item.id) return;
      const v = item.type === "bulk" ? (l.pricePerUnit || 0) : (l.pricePerPkgAfterDiscount ?? l.pricePerPkg);
      if (v > 0) prices.push(v);
    }));
    if (prices.length < 2) return -Infinity;
    const sorted = [...prices].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (!(median > 0)) return -Infinity;
    const pct = (ref.lastPerUnit / median - 1) * 100;
    return pct > 150 ? -Infinity : pct;
  };

  const sortItem = (a: typeof withStats[0], b: typeof withStats[0]) => {
    if (sortBy === "alpha") return a.item.name.localeCompare(b.item.name);
    if (sortBy === "recent") return (lastPurchaseDateByItem[b.item.id] || "").localeCompare(lastPurchaseDateByItem[a.item.id] || "");
    if (sortBy === "alta") return altaPct(b.item) - altaPct(a.item);
    return (b.stats?.count || 0) - (a.stats?.count || 0);
  };

  const catLastDate: Record<string, string> = {};
  const catFreq: Record<string, number> = {};
  withStats.forEach(({ item, stats }) => {
    const cat = item.category || "Sem categoria";
    const d = lastPurchaseDateByItem[item.id] || "";
    if (!catLastDate[cat] || d > catLastDate[cat]) catLastDate[cat] = d;
    catFreq[cat] = (catFreq[cat] || 0) + (stats?.count || 0);
  });

  const sortCat = (a: string, b: string) => {
    if (sortBy === "alpha") return a.localeCompare(b);
    if (sortBy === "recent") return (catLastDate[b] || "").localeCompare(catLastDate[a] || "");
    return (catFreq[b] || 0) - (catFreq[a] || 0);
  };

  const groupedByCategory: Record<string, typeof withStats> = {};
  withStats.forEach(({ item, stats }) => {
    const cat = item.category || "Sem categoria";
    if (!groupedByCategory[cat]) groupedByCategory[cat] = [];
    groupedByCategory[cat].push({ item, stats });
  });
  Object.keys(groupedByCategory).forEach(cat => groupedByCategory[cat].sort(sortItem));
  const sortedCategoryKeys = Object.keys(groupedByCategory).sort(sortCat);

  // All available categories for pills
  const allCategories = [...new Set(
    items
      .filter(item => calcStats(item.id, items, purchases, []) !== null)
      .map(item => item.category || "Sem categoria")
  )].sort();

  // ── Product detail ─────────────────────────────────────────────────────────
  if (selectedItem) {
    const { item } = selectedItem;
    const factor = getDisplayFactor(item);
    const du = getDisplayUnit(item);

    const allEntries: any[] = [];
    purchases.forEach(p => {
      p.lines.forEach(l => {
        if (l.itemId !== item.id) return;
        allEntries.push({ ...l, date: p.date, market: getMkt(p.marketId), purchaseId: p.id });
      });
    });
    allEntries.sort((a, b) => b.date.localeCompare(a.date));

    const visibleEntries = allEntries.filter(e => {
      if (historyDateFrom && e.date < historyDateFrom) return false;
      if (historyDateTo && e.date > historyDateTo) return false;
      return true;
    });

    const purchasesInPeriod = purchases.filter(p => {
      if (historyDateFrom && p.date < historyDateFrom) return false;
      if (historyDateTo && p.date > historyDateTo) return false;
      return p.lines.some(l => l.itemId === item.id);
    });
    const periodStats = calcStats(item.id, items, purchasesInPeriod, []);
    const periodHabit = calcPurchaseHabitStats(item.id, item, purchases, historyDateFrom || undefined, historyDateTo || undefined);
    const habitMonthlyData = periodHabit?.months.map(month => ({
      label: new Date(`${month.key}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }),
      value: item.type === "bulk" ? month.qty * factor : month.qty * (item.pkgSize || 1),
      sub: `${month.purchases} compra${month.purchases !== 1 ? "s" : ""} · ${fmt(month.spent)}`,
    })) ?? [];

    const chronoEntries = [...visibleEntries].sort((a, b) => a.date.localeCompare(b.date));
    const priceEvolution: LineChartPoint[] = chronoEntries.map(e => ({
      label: new Date(e.date + "T12:00:00").toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }),
      value: item.type === "bulk" ? (e.pricePerUnit || 0) / factor : (e.pricePerPkgAfterDiscount ?? e.pricePerPkg),
      date: e.date, market: e.market,
      qty: item.type === "bulk" ? `${fmtN((e.totalQty || 0) * factor, 2)} ${du}` : `${e.numPkgs} emb`,
      discount: e.discountTotal > 0 ? `Desc: ${fmt(e.discountTotal)}` : undefined,
    }));

    const byMarketMap: Record<string, number[]> = {};
    visibleEntries.forEach(e => {
      if (!byMarketMap[e.market]) byMarketMap[e.market] = [];
      byMarketMap[e.market].push(item.type === "bulk" ? (e.pricePerUnit || 0) : (e.pricePerPkgAfterDiscount ?? e.pricePerPkg));
    });
    const byMarket = Object.entries(byMarketMap).map(([marketName, prices]) => ({
      marketName, avgPrice: prices.reduce((s, p) => s + p, 0) / prices.length, count: prices.length,
    })).sort((a, b) => a.avgPrice - b.avgPrice);

    const totalQtyInPeriod = visibleEntries.reduce((sum: number, e: any) => {
      if (item.type === "bulk") return sum + ((e.totalQty || 0) * factor);
      return sum + e.numPkgs;
    }, 0);
    const totalSpentInPeriod = visibleEntries.reduce((sum: number, e: any) => sum + e.total, 0);
    const periodLabel = (historyDateFrom || historyDateTo) ? "no período" : "no histórico";

    // Ritmo: intervalo típico (mediana) entre dias de compra e há quantos dias foi a última.
    const purchaseDays = [...new Set(visibleEntries.map((e: any) => e.date))].sort();
    const intervals = purchaseDays.slice(1).map((d, i) =>
      Math.round((new Date(d + "T12:00:00").getTime() - new Date(purchaseDays[i] + "T12:00:00").getTime()) / 86400000));
    const typicalInterval = intervals.length
      ? [...intervals].sort((a, b) => a - b)[Math.floor(intervals.length / 2)]
      : null;
    const daysSinceLast = allEntries.length
      ? Math.max(0, Math.round((new Date(new Date().toISOString().slice(0, 10) + "T12:00:00").getTime() - new Date(allEntries[0].date + "T12:00:00").getTime()) / 86400000))
      : null;
    // Cobertura estimada: quantidade da última compra no ritmo médio mensal.
    const lastEntryQty = allEntries.length
      ? (item.type === "bulk" ? (allEntries[0].totalQty || 0) : allEntries[0].numPkgs)
      : 0;
    const coverageWeeks = periodHabit && periodHabit.avgMonthlyQty > 0 && lastEntryQty > 0
      ? (lastEntryQty / periodHabit.avgMonthlyQty) * 4.345
      : null;
    const coverageLabel = coverageWeeks === null ? null
      : coverageWeeks < 1 ? `~${Math.max(1, Math.round(coverageWeeks * 7))} dias`
      : `~${fmtN(coverageWeeks, coverageWeeks < 10 ? 1 : 0)} semanas`;
    const mostFrequent = (values: (string | undefined)[]) => {
      const counts = new Map<string, number>();
      values.forEach(v => { if (v) counts.set(v, (counts.get(v) || 0) + 1); });
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    };
    const topBrand = mostFrequent(visibleEntries.map((e: any) => e.brand));
    const topMarket = mostFrequent(visibleEntries.map((e: any) => e.market));

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <button onClick={closeSelectedItem} className={`${isDark ? "text-slate-500 hover:text-slate-200" : "text-slate-400 hover:text-slate-700"} p-1`}><Icon name="back" size={20} /></button>
          <div className="flex-1">
            {returnToPurchase && (
              <p className="text-[10px] text-slate-500 mb-0.5 flex items-center gap-1">
                <span className="truncate max-w-[120px]">{getMkt(returnToPurchase.marketId)}</span>
                <span className="text-slate-700">›</span><span>Produto</span>
              </p>
            )}
            <h2 className={`text-base font-black ${isDark ? "text-slate-100" : "text-slate-900"}`}>{item.name}</h2>
            <div className="flex gap-1.5 mt-0.5 flex-wrap">
              <Badge color={item.type === "bulk" ? "teal" : "amber"}>{item.type === "bulk" ? "Granel" : "Emb. fixa"}</Badge>
              <Badge>{item.category}</Badge>
            </div>
          </div>
        </div>

        <div className={`flex gap-1 p-1 rounded-xl ${isDark ? "bg-slate-900" : "bg-slate-100"}`}>
          {([ ["habits", "Hábitos"], ["prices", "Preços e compras"] ] as const).map(([id, label]) => (
            <button key={id} onClick={() => setProductDetailTab(id)}
              className={`flex-1 py-2 text-[10px] font-black rounded-lg transition-all ${productDetailTab === id ? "bg-teal-500 text-white shadow-sm" : isDark ? "text-slate-500 hover:text-slate-300" : "text-slate-500 hover:text-slate-700"}`}>
              {label}
            </button>
          ))}
        </div>

        {productDetailTab === "habits" && periodHabit && (
          <>
            <div>
              <p className={`text-[10px] font-black uppercase tracking-widest mb-2 ${isDark ? "text-slate-600" : "text-slate-400"}`}>Seus hábitos {periodLabel}</p>
              <div className="grid grid-cols-2 gap-2">
                <StatBox label="Média/mês" val={habitQuantity(item, periodHabit.avgMonthlyQty, periodHabit.avgMonthlyInternalQty, factor)} color="teal" />
                <StatBox label="Gasto/mês" val={fmt(periodHabit.avgMonthlySpent)} color="red" />
                <StatBox label="Por compra" val={habitQuantity(item, periodHabit.avgQtyPerPurchase, periodHabit.avgInternalQtyPerPurchase, factor)} color="green" />
                <StatBox label="Frequência" val={`${fmtN(periodHabit.purchasesPerMonth, 1)}x/mês`} color="blue" />
              </div>
              <Card>
                <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-2">Ritmo de compra</p>
                <div className="space-y-1 text-xs text-slate-500">
                  {typicalInterval !== null && <p>Compra a cada <span className={`font-bold ${isDark ? "text-slate-200" : "text-slate-800"}`}>~{typicalInterval} dias</span></p>}
                  {daysSinceLast !== null && <p>Última compra <span className={`font-bold ${isDark ? "text-slate-200" : "text-slate-800"}`}>{daysSinceLast === 0 ? "hoje" : daysSinceLast === 1 ? "ontem" : `há ${daysSinceLast} dias`}</span></p>}
                  {coverageLabel && <p>A última compra cobre <span className={`font-bold ${isDark ? "text-slate-200" : "text-slate-800"}`}>{coverageLabel}</span> no seu ritmo médio</p>}
                  {(topBrand || topMarket) && <p>Costuma comprar: <span className={`font-bold ${isDark ? "text-slate-200" : "text-slate-800"}`}>{[topBrand, topMarket].filter(Boolean).join(" · ")}</span></p>}
                </div>
              </Card>
            </div>
            {habitMonthlyData.length > 0 && (
              <Card>
                <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-3">Quantidade comprada por mês</p>
                <BarChart data={habitMonthlyData} colorClass="bg-teal-500" formatValue={value => item.type === "bulk" ? `${fmtN(value, 2)} ${du}` : `${fmtN(value, 0)} ${item.pkgUnit || "un"}`} />
              </Card>
            )}
            <Card>
              <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1">Período analisado</p>
              <p className={`text-sm font-bold ${isDark ? "text-slate-200" : "text-slate-800"}`}>{new Date(`${periodHabit.firstPurchaseDate}T12:00:00`).toLocaleDateString("pt-BR")} até {new Date(`${periodHabit.lastPurchaseDate}T12:00:00`).toLocaleDateString("pt-BR")}</p>
              <p className="text-xs text-slate-500 mt-1">{periodHabit.purchaseCount} compras · {fmt(periodHabit.totalSpent)} no total</p>
            </Card>
          </>
        )}

        {productDetailTab === "prices" && (periodStats && item.type === "bulk" ? (
          <div className="grid grid-cols-2 gap-2">
            <StatBox label="Média comprada/mês" val={`${fmtN(periodStats.avgMonthly * factor, 2)} ${du}`} />
            <StatBox label={`Preço médio/${du}`} val={fmt(periodStats.avgPrice / factor)} color="green" />
            <StatBox label={`Menor preço/${du}`} val={fmt(periodStats.minPrice / factor)} color="teal" />
            <StatBox label={`Último preço/${du}`} val={fmt(periodStats.lastPrice / factor)} color="blue" />
          </div>
        ) : periodStats ? (
          <div className="grid grid-cols-2 gap-2">
            <StatBox label="Média comprada/mês" val={`${fmtN(periodStats.avgMonthly, 1)} emb`} />
            <StatBox label="Preço médio/emb" val={fmt(periodStats.avgPrice)} color="green" />
            <StatBox label="Menor preço/emb" val={fmt(periodStats.minPrice)} color="teal" />
            <StatBox label="Último preço/emb" val={fmt(periodStats.lastPrice)} color="blue" />
          </div>
        ) : null)}

        {productDetailTab === "prices" && periodStats && (
          <div className="space-y-2">
            <PriceReferenceLine item={item} reference={calcPriceReference(item, purchases)} isDark={isDark} />
            <PriceShelfTester item={item} reference={calcPriceReference(item, purchases)} isDark={isDark} />
          </div>
        )}

        {productDetailTab === "prices" && visibleEntries.length > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <StatBox label={`Qtd comprada ${periodLabel}`} val={item.type === "bulk" ? `${fmtN(totalQtyInPeriod, 2)} ${du}` : `${fmtN(totalQtyInPeriod, 0)} emb`} color="blue" />
            <StatBox label={`Total gasto ${periodLabel}`} val={fmt(totalSpentInPeriod)} color="teal" />
          </div>
        )}

        {productDetailTab === "prices" && priceEvolution.length >= 2 && (
          <Card>
            <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-3">
              Evolução de preço ({item.type === "bulk" ? `R$/${du}` : "R$/emb"})
            </p>
            <LineChart data={priceEvolution} formatValue={fmt} unit={item.type === "bulk" ? `R$/${du}` : "R$/emb"} />
          </Card>
        )}

        {productDetailTab === "prices" && byMarket.length > 1 && (
          <Card>
            <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-3">Preço médio por mercado</p>
            <BarChart data={byMarket.map(m => ({ label: m.marketName, value: item.type === "bulk" ? m.avgPrice / factor : m.avgPrice, sub: `${m.count} compra${m.count > 1 ? "s" : ""}` }))} colorClass="bg-blue-500" formatValue={fmt} />
          </Card>
        )}

        {/* Date filter */}
        <Card>
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest">Filtro por data</p>
            {(historyDateFrom || historyDateTo) && (
              <button onClick={() => { setHistoryDateFrom(""); setHistoryDateTo(""); }} className="text-[10px] font-bold text-teal-400 flex items-center gap-1">
                <Icon name="x" size={10} /> Limpar
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input type="date" value={historyDateFrom} onChange={e => setHistoryDateFrom(e.target.value)}
              className={`${isDark ? "bg-slate-950 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"} border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-teal-500`} />
            <input type="date" value={historyDateTo} onChange={e => setHistoryDateTo(e.target.value)}
              className={`${isDark ? "bg-slate-950 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"} border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-teal-500`} />
          </div>
          <div className="grid grid-cols-4 gap-1.5 mt-3">
            {[{ id: "today", label: "Hoje" }, { id: "7d", label: "7 dias" }, { id: "30d", label: "30 dias" }, { id: "month", label: "Este mês" }].map(opt => {
              function apply() {
                const now = new Date();
                const today = now.toISOString().slice(0, 10);
                if (opt.id === "today") { setHistoryDateFrom(today); setHistoryDateTo(today); return; }
                if (opt.id === "month") { setHistoryDateFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`); setHistoryDateTo(today); return; }
                const days = opt.id === "7d" ? 6 : 29;
                const from = new Date(now); from.setDate(now.getDate() - days);
                setHistoryDateFrom(from.toISOString().slice(0, 10)); setHistoryDateTo(today);
              }
              return (
                <button key={opt.id} onClick={apply}
                  className={`py-2 rounded-lg text-[10px] font-black transition-all ${isDark ? "bg-slate-800 text-slate-400 hover:text-slate-200" : "bg-slate-200 text-slate-600 hover:text-slate-800"}`}>
                  {opt.label}
                </button>
              );
            })}
          </div>
        </Card>

        {productDetailTab === "prices" && <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest">
          {visibleEntries.length} de {allEntries.length} registro(s)
        </p>}

        {productDetailTab === "prices" && <div className="space-y-2">
          {visibleEntries.length === 0 ? (
            <Empty icon="history" title="Nenhum registro no período" />
          ) : visibleEntries.map((e, i) => (
            <Card key={i} onClick={() => {
              const purchase = purchases.find(p => p.id === e.purchaseId) ?? null;
              if (purchase) { setHighlightedProductId(item.id); setReturnToItem(selectedItem); setSelectedPurchase(purchase); setSelectedItem(null); setSubTab("purchases"); }
            }} className="cursor-pointer hover:border-teal-500/40 active:scale-[0.98] transition-all">
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <p className={`${isDark ? "text-slate-100" : "text-slate-900"} text-sm font-semibold`}>{e.market}</p>
                    <Badge color="blue">{new Date(e.date + "T12:00:00").toLocaleDateString("pt-BR")}</Badge>
                  </div>
                  {e.brand && <p className="text-xs text-slate-500">Marca: {e.brand}</p>}
                  {item.type === "bulk" ? (
                    <>
                      <p className="text-xs text-slate-500 mt-1">{e.numPkgs} emb x {fmtN(+(e.pkgQty * factor).toPrecision(10), 3).replace(/,?0+$/, "")} {du} = {fmtN(+(e.totalQty * factor).toPrecision(10), 3).replace(/,?0+$/, "")} {du}</p>
                      {e.discountTotal > 0 ? (
                        <>
                          <p className="text-xs text-slate-500 line-through">{fmt(e.pricePerPkg)}/emb ▸ {fmt((e.pricePerUnit || 0) / factor)}/{du}</p>
                          <p className="text-xs text-teal-500 font-semibold">{fmt(e.pricePerPkgAfterDiscount ?? e.pricePerPkg)}/emb ▸ {fmt(((e.pricePerPkgAfterDiscount ?? e.pricePerPkg) / (e.pkgQty || 1)) / factor)}/{du} <span className="text-amber-400 font-normal">(c/ desc)</span></p>
                          <p className="text-xs text-amber-400 flex items-center gap-1 mt-0.5"><Icon name="tag" size={10} />Desc: {fmt(e.discountTotal)} total · {fmt(e.discountPerPkg)}/emb</p>
                        </>
                      ) : (
                        <p className="text-xs text-teal-500">{fmt(e.pricePerPkg)}/emb ▸ {fmt((e.pricePerUnit || 0) / factor)}/{du}</p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-xs text-slate-500 mt-1">{e.numPkgs} emb x {fmt(e.pricePerPkg)}/emb</p>
                      {e.discountTotal > 0 ? (
                        <>
                          <p className="text-xs text-teal-500 font-semibold">{fmt(e.pricePerPkgAfterDiscount ?? e.pricePerPkg)}/emb <span className="text-amber-400 font-normal">(c/ desc)</span></p>
                          <p className="text-xs text-amber-400 flex items-center gap-1 mt-0.5"><Icon name="tag" size={10} />Desc: {fmt(e.discountTotal)} total · {fmt(e.discountPerPkg)}/emb</p>
                        </>
                      ) : null}
                    </>
                  )}
                </div>
                <p className="text-teal-400 font-black text-sm">{fmt(e.total)}</p>
              </div>
            </Card>
          ))}
        </div>}
      </div>
    );
  }

  // ── Purchase detail ────────────────────────────────────────────────────────
  if (selectedPurchase) {
    const p = selectedPurchase;
    return (
      <div className="space-y-4 animate-slide-in-right">
        <div className="flex items-center gap-3">
          <button onClick={closeSelectedPurchase} className={`${isDark ? "text-slate-500 hover:text-slate-200" : "text-slate-400 hover:text-slate-700"} p-1`}><Icon name="back" size={20} /></button>
          <div className="flex-1">
            {returnToItem && (
              <p className="text-[10px] text-slate-500 mb-0.5 flex items-center gap-1">
                <span className="truncate max-w-[120px]">{returnToItem.item.name}</span>
                <span className="text-slate-700">›</span><span>Compra</span>
              </p>
            )}
            <h2 className={`text-base font-black ${isDark ? "text-slate-100" : "text-slate-900"}`}>{getMkt(p.marketId)}</h2>
            <p className="text-xs text-slate-500">{new Date(p.date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}</p>
            {p.note && (
              <div className={`flex items-start gap-1.5 mt-1.5 px-2.5 py-1.5 rounded-lg ${isDark ? "bg-slate-800 border border-slate-700" : "bg-slate-100 border border-slate-200"}`}>
                <p className={`text-xs italic ${isDark ? "text-slate-400" : "text-slate-500"}`}>{p.note}</p>
              </div>
            )}
          </div>
        </div>
        <div className="space-y-2">
          {p.lines.map((l, i) => {
            const it = getItem(l.itemId); if (!it) return null;
            const factor = getDisplayFactor(it);
            const du2 = getDisplayUnit(it);
            const isHighlighted = highlightedProductId === l.itemId;
            return (
              <Card key={i} className={`highlight-fadeable${isHighlighted ? " highlighted-item" : ""}`}>
                <div id={`item-${l.itemId}`} className="flex justify-between items-start gap-3">
                  <div className="flex-1 min-w-0 cursor-pointer" onClick={() => {
                    const stats = calcStats(it.id, items, purchases, []);
                    setReturnToPurchase(selectedPurchase); setSelectedPurchase(null); setSelectedItem({ item: it, stats });
                  }}>
                    <p className={`${isDark ? "text-slate-100 hover:text-teal-400" : "text-slate-900 hover:text-teal-600"} text-sm font-semibold transition-colors`}>{it.name}</p>
                    {l.brand && <p className="text-xs text-slate-500 mt-0.5">Marca: {l.brand}</p>}
                    {it.type === "bulk" ? (
                      <>
                        <p className="text-xs text-slate-500 mt-1">{l.numPkgs} emb x {fmtN(+((l.pkgQty || 0) * factor).toPrecision(10), 3).replace(/,?0+$/, "")} {du2} = {fmtN(+((l.totalQty || 0) * factor).toPrecision(10), 3).replace(/,?0+$/, "")} {du2}</p>
                        {l.discountTotal > 0 ? (
                          <>
                            <p className="text-xs text-slate-500 line-through">{fmt(l.pricePerPkg)}/emb ▸ {fmt((l.pricePerUnit || 0) / factor)}/{du2}</p>
                            <p className="text-xs text-teal-500 font-semibold">{fmt(l.pricePerPkgAfterDiscount ?? l.pricePerPkg)}/emb ▸ {fmt(((l.pricePerPkgAfterDiscount ?? l.pricePerPkg) / (l.pkgQty || 1)) / factor)}/{du2} <span className="text-amber-400 font-normal">(c/ desc)</span></p>
                            <p className="text-xs text-amber-400 flex items-center gap-1 mt-0.5"><Icon name="tag" size={10} />Desc: {fmt(l.discountTotal)} total · {fmt(l.discountPerPkg)}/emb</p>
                          </>
                        ) : (
                          <p className="text-xs text-teal-500">{fmt(l.pricePerPkg)}/emb ▸ {fmt((l.pricePerUnit || 0) / factor)}/{du2}</p>
                        )}
                      </>
                    ) : (
                      <>
                        <p className="text-xs text-slate-500 mt-1">{l.numPkgs} emb x {fmtN(l.pkgQty || it.pkgSize || 1, 3).replace(/,?0+$/, "")} {it.pkgUnit} · {fmt(l.pricePerPkg)}/emb</p>
                        {l.discountTotal > 0 ? (
                          <>
                            <p className="text-xs text-teal-500 font-semibold">{fmt(l.pricePerPkgAfterDiscount ?? l.pricePerPkg)}/emb <span className="text-amber-400 font-normal">(c/ desc)</span></p>
                            <p className="text-xs text-slate-500">{fmt((l.pricePerPkgAfterDiscount ?? l.pricePerPkg) / (l.pkgQty || it.pkgSize || 1))}/{it.pkgUnit?.replace(/s$/, "")} c/ desc</p>
                            <p className="text-xs text-amber-400 flex items-center gap-1 mt-0.5"><Icon name="tag" size={10} />Desc: {fmt(l.discountTotal)} total · {fmt(l.discountPerPkg)}/emb</p>
                          </>
                        ) : (
                          <p className="text-xs text-teal-500">{fmt(l.pricePerInternal || 0)}/{it.pkgUnit?.replace(/s$/, "")}</p>
                        )}
                      </>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 flex-shrink-0">
                    <p className="text-teal-400 font-black text-sm">{fmt(l.total)}</p>
                    <span className={`${isDark ? "text-slate-700" : "text-slate-300"}`}><Icon name="chevron" size={14} /></span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
        <Card className="flex justify-between items-center">
          <span className="text-slate-500 text-sm">{p.lines.length} {p.lines.length === 1 ? "item" : "itens"}</span>
          <span className="text-teal-400 font-black text-lg">{fmt(p.total)}</span>
        </Card>
        {onRepeatPurchase && (
          <button onClick={() => onRepeatPurchase(p)}
            className={`w-full py-3 rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-all active:scale-95 ${isDark ? "bg-teal-500/15 text-teal-400 border border-teal-500/30" : "bg-teal-50 text-teal-700 border border-teal-200"}`}>
            <Icon name="copy" size={15} />Repetir esta compra
          </button>
        )}
      </div>
    );
  }

  // ── List view ──────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className={`flex gap-2 ${isDark ? "bg-slate-900" : "bg-slate-100"} rounded-xl p-1`}>
        {[{ id: "products", label: "Hábitos" }, { id: "purchases", label: "Compras" }].map(t => (
          <button key={t.id} onClick={() => { setSubTab(t.id as "products" | "purchases"); setSearch(""); setFilterCat(""); }}
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all ${subTab === t.id ? "bg-teal-500 text-white" : isDark ? "text-slate-500 hover:text-slate-300" : "text-slate-500 hover:text-slate-700"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {onOpenCompare && <button onClick={onOpenCompare} className={`w-full py-2.5 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 ${isDark ? "border-slate-800 text-blue-400 hover:bg-slate-900" : "border-slate-200 text-blue-600 hover:bg-blue-50"}`}><Icon name="compare" size={17}/>Comparar preços</button>}

      {/* Filtros de período: atalhos, meses com compra e intervalo personalizado */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {QUICK_PERIODS.map(opt => (
          <button key={opt.id} onClick={() => applyQuickPeriod(opt.id)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all ${quickPeriod === opt.id ? "bg-teal-500 text-white" : isDark ? "bg-slate-900 text-slate-400 hover:text-slate-200" : "bg-slate-100 text-slate-600 hover:text-slate-800"}`}>
            {opt.label}
          </button>
        ))}
        {purchaseMonths.map(key => (
          <button key={key} onClick={() => applyMonth(key)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap capitalize transition-all ${quickPeriod === `month:${key}` ? "bg-teal-500 text-white" : isDark ? "bg-slate-900 text-slate-400 hover:text-slate-200" : "bg-slate-100 text-slate-600 hover:text-slate-800"}`}>
            {monthLabel(key)}
          </button>
        ))}
        <button onClick={() => setShowCustomDates(v => !v)}
          className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all ${quickPeriod === "custom" ? "bg-teal-500 text-white" : isDark ? "bg-slate-900 text-slate-400 hover:text-slate-200" : "bg-slate-100 text-slate-600 hover:text-slate-800"}`}>
          Datas
        </button>
      </div>

      {showCustomDates && (
        <div className="flex items-end gap-2">
          <label className="flex-1 flex flex-col gap-1">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">De</span>
            <input type="date" value={historyDateFrom} onChange={e => { setQuickPeriod("custom"); setHistoryDateFrom(e.target.value); }}
              className={`${isDark ? "bg-slate-950 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"} border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-teal-500`} />
          </label>
          <label className="flex-1 flex flex-col gap-1">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Até</span>
            <input type="date" value={historyDateTo} onChange={e => { setQuickPeriod("custom"); setHistoryDateTo(e.target.value); }}
              className={`${isDark ? "bg-slate-950 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"} border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-teal-500`} />
          </label>
          {(historyDateFrom || historyDateTo) && (
            <button onClick={() => applyQuickPeriod("all")} className="py-2.5 px-3 rounded-xl text-[11px] font-black text-teal-400 flex items-center gap-1">
              <Icon name="x" size={11} /> Limpar
            </button>
          )}
        </div>
      )}

      {(historyDateFrom || historyDateTo) && (
        <p className="text-[11px] text-slate-500 px-1">
          <span className={`font-bold capitalize ${isDark ? "text-slate-300" : "text-slate-700"}`}>
            {quickPeriod.startsWith("month:") ? monthLabel(quickPeriod.slice(6))
              : QUICK_PERIODS.find(o => o.id === quickPeriod)?.label
              ?? `${historyDateFrom ? new Date(historyDateFrom + "T12:00:00").toLocaleDateString("pt-BR") : "…"} a ${historyDateTo ? new Date(historyDateTo + "T12:00:00").toLocaleDateString("pt-BR") : "…"}`}
          </span>
          {" · "}{purchasesInRange.length} compra{purchasesInRange.length !== 1 ? "s" : ""} · {fmt(purchasesInRange.reduce((sum, p) => sum + p.total, 0))}
        </p>
      )}



      <input value={search} onChange={e => setSearch(e.target.value)}
        placeholder={subTab === "products" ? "Buscar produto..." : "Buscar mercado ou data..."}
        className={`w-full ${isDark ? "bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-700" : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"} border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-teal-500 transition-all`} />

      {/* Category pills — only in products tab */}
      {subTab === "products" && (
        <CategoryPills
          categories={allCategories}
          active={filterCat}
          onChange={setFilterCat}
          isDark={isDark}
        />
      )}

      {subTab === "products" && (() => {
        return (
          <div className="space-y-2">
            <div className={`flex gap-1.5 p-1 rounded-xl ${isDark ? "bg-slate-900" : "bg-slate-100"}`}>
              {([{ id: "freq", label: "Frequência" }, { id: "recent", label: "Recentes" }, { id: "alta", label: "Maior alta" }, { id: "alpha", label: "A–Z" }] as { id: "freq"|"recent"|"alta"|"alpha"; label: string }[]).map(opt => (
                <button key={opt.id} onClick={() => setSortBy(opt.id)}
                  className={`flex-1 py-1.5 text-[10px] font-black rounded-lg transition-all ${sortBy === opt.id ? "bg-teal-500 text-white" : isDark ? "text-slate-500 hover:text-slate-300" : "text-slate-500 hover:text-slate-700"}`}>
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        );
      })()}

      {subTab === "products" && (
        purchases.length === 0 ? (
          <div className="flex flex-col items-center text-center py-12 gap-4 px-4">
            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${isDark ? "bg-slate-800" : "bg-slate-100"}`}><Icon name="history" size={24} /></div>
            <div className="space-y-1">
              <p className={`font-black text-sm ${isDark ? "text-slate-200" : "text-slate-800"}`}>Nenhuma compra ainda</p>
              <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>Registre suas compras para ver o histórico de preços por produto.</p>
            </div>
            {onGoToNewPurchase && <button onClick={onGoToNewPurchase} className="px-5 py-2.5 rounded-xl bg-teal-500 text-white text-xs font-black active:scale-95 transition-transform">Registrar primeira compra</button>}
          </div>
        ) : withStats.length === 0 ? (
          <Empty icon="history" title="Nenhum resultado" />
        ) : sortBy === "alta" ? (
          <div className="space-y-2">
            {[...withStats].sort(sortItem).map(({ item, stats }) => {
              if (!stats) return null;
              const lastDate = lastPurchaseDateByItem[item.id];
              return (
                <Card key={item.id} onClick={() => setSelectedItem({ item, stats })} className={isDark ? "hover:border-slate-600" : "hover:border-slate-300"}>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className={`${isDark ? "text-slate-100" : "text-slate-900"} font-bold text-sm truncate`}>{item.name}</p>
                    <span className="text-slate-600 flex-shrink-0"><Icon name="chevron" size={14} /></span>
                  </div>
                  <PriceStatsGrid item={item} reference={calcPriceReference(item, purchasesInRange)} isDark={isDark} lastDate={lastDate} lastMarket={lastMarketByItem[item.id]} />
                </Card>
              );
            })}
          </div>
        ) : (
          sortedCategoryKeys.map(cat => { const prods = groupedByCategory[cat]; return (
            <div key={cat}>
              <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-2 px-1">{cat}</p>
              <div className="space-y-2">
                {prods.map(({ item, stats }) => {
                  if (!stats) return null;
                  const lastDate = lastPurchaseDateByItem[item.id];
                  return (
                    <Card key={item.id} onClick={() => setSelectedItem({ item, stats })} className={isDark ? "hover:border-slate-600" : "hover:border-slate-300"}>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <p className={`${isDark ? "text-slate-100" : "text-slate-900"} font-bold text-sm truncate`}>{item.name}</p>
                        <span className="text-slate-600 flex-shrink-0"><Icon name="chevron" size={14} /></span>
                      </div>
                      <PriceStatsGrid item={item} reference={calcPriceReference(item, purchasesInRange)} isDark={isDark} lastDate={lastDate} lastMarket={lastMarketByItem[item.id]} />
                    </Card>
                  );
                })}
              </div>
            </div>
          ); })
        )
      )}

      {subTab === "purchases" && (
        purchases.length === 0 ? (
          <div className="flex flex-col items-center text-center py-12 gap-4 px-4">
            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${isDark ? "bg-slate-800" : "bg-slate-100"}`}><Icon name="cart" size={24} /></div>
            <div className="space-y-1">
              <p className={`font-black text-sm ${isDark ? "text-slate-200" : "text-slate-800"}`}>Nenhuma compra registrada</p>
              <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>Suas compras vão aparecer aqui com data, mercado e valor total.</p>
            </div>
            {onGoToNewPurchase && <button onClick={onGoToNewPurchase} className="px-5 py-2.5 rounded-xl bg-teal-500 text-white text-xs font-black active:scale-95 transition-transform">Registrar primeira compra</button>}
          </div>
        ) : filteredPurchases.length === 0 ? (
          <Empty icon="cart" title="Nenhum resultado" />
        ) : (
          <div className="space-y-4">
            {Object.entries(groupedByDate).map(([dateKey, dayPurchases]) => (
              <div key={dateKey}>
                <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-2 px-1">{dateKey}</p>
                <div className="space-y-2">
                  {dayPurchases.map(p => (
                    <Card key={p.id} className={isDark ? "hover:border-slate-600" : "hover:border-slate-300"}>
                      <div className="flex items-center justify-between cursor-pointer" onClick={() => setSelectedPurchase(p)}>
                        <div className="flex-1 min-w-0">
                          <p className={`${isDark ? "text-slate-100" : "text-slate-900"} font-bold text-sm`}>{getMkt(p.marketId)}</p>
                          <p className="text-slate-500 text-xs mt-0.5">{p.lines.length} {p.lines.length === 1 ? "item" : "itens"}</p>
                          {p.note && <p className={`text-xs mt-0.5 truncate italic ${isDark ? "text-slate-500" : "text-slate-400"}`}>{p.note}</p>}
                        </div>
                        <div className="flex items-center gap-3">
                          <p className="text-teal-400 font-black">{fmt(p.total)}</p>
                          <span className="text-slate-600"><Icon name="chevron" size={16} /></span>
                        </div>
                      </div>
                      {onRepeatPurchase && (
                        <div className={`mt-2.5 pt-2.5 border-t ${isDark ? "border-slate-800" : "border-slate-100"}`}>
                          <button onClick={e => { e.stopPropagation(); onRepeatPurchase(p); }}
                            className={`w-full py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 ${isDark ? "text-teal-400 hover:bg-teal-500/10" : "text-teal-600 hover:bg-teal-50"}`}>
                            <Icon name="copy" size={12} />Repetir esta compra
                          </button>
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}
