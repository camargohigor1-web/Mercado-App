import type { Item, ItemStats, Purchase, WarehouseEntry, WarehouseItem } from "../types";

// ─── Storage ──────────────────────────────────────────────────────────────────
export const KEYS = {
  items:        "mkt3_items",
  markets:      "mkt3_markets",
  purchases:    "mkt3_purchases",
  shoppingList: "mkt3_list",
  warehouse:    "mkt3_warehouse",
  theme:        "mkt3_theme",
  categories:   "mkt3_categories",
};

export function load(key: string, fb: any): any {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fb;
  } catch {
    return fb;
  }
}

export function save(key: string, val: any): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    window.dispatchEvent(new CustomEvent("storage-error", { detail: { key, error: e } }));
  }
}

// ─── Backup validation ────────────────────────────────────────────────────────
export interface BackupValidationResult {
  valid: boolean;
  errors: string[];
  data?: {
    items: any[];
    markets: any[];
    purchases: any[];
    shoppingList: any[];
    warehouse: any[];
    categories?: string[];
  };
}

export function validateBackup(raw: unknown): BackupValidationResult {
  const errors: string[] = [];

  if (!raw || typeof raw !== "object") {
    return { valid: false, errors: ["Arquivo inválido: não é um objeto JSON."] };
  }

  const data = raw as Record<string, unknown>;

  if (!Array.isArray(data.items))     errors.push("Campo 'items' ausente ou inválido.");
  if (!Array.isArray(data.markets))   errors.push("Campo 'markets' ausente ou inválido.");
  if (!Array.isArray(data.purchases)) errors.push("Campo 'purchases' ausente ou inválido.");

  if (errors.length) return { valid: false, errors };

  const items = data.items as any[];
  const markets = data.markets as any[];
  const purchases = data.purchases as any[];

  for (const item of items.slice(0, 5)) {
    if (!item.id || !item.name || !item.type) {
      errors.push("Alguns produtos estão com dados incompletos (id, name ou type ausente).");
      break;
    }
  }

  for (const market of markets.slice(0, 5)) {
    if (!market.id || !market.name) {
      errors.push("Alguns mercados estão com dados incompletos.");
      break;
    }
  }

  for (const purchase of purchases.slice(0, 5)) {
    if (!purchase.id || !purchase.date || !Array.isArray(purchase.lines)) {
      errors.push("Algumas compras estão com dados incompletos.");
      break;
    }
  }

  if (errors.length) return { valid: false, errors };

  return {
    valid: true,
    errors: [],
    data: {
      items,
      markets,
      purchases,
      shoppingList: Array.isArray(data.shoppingList) ? data.shoppingList : [],
      warehouse: Array.isArray(data.warehouse) ? data.warehouse : [],
      categories: Array.isArray(data.categories) ? data.categories : undefined,
    },
  };
}

// ─── Formatting ──────────────────────────────────────────────────────────────
export function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function safeNum(n: unknown, fallback = 0): number {
  const v = typeof n === "number" ? n : Number(n);
  return Number.isFinite(v) ? v : fallback;
}

export function fmt(n: number): string {
  return safeNum(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function fmtN(n: number, d = 2): string {
  return safeNum(n).toLocaleString("pt-BR", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
}

// Busca sem acento/caixa, única para todas as telas.
export function normalizeSearchText(value: string): string {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}
export function matchesSearch(query: string, ...values: (string | undefined | null)[]): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  return values.some(v => normalizeSearchText(v || "").includes(q));
}

// Tamanho de embalagem legível: 0,07 kg -> "70 g"; 0,85 L -> "850 mL".
export function fmtPkgSize(size: number | undefined, unit: string | undefined): string {
  const v = safeNum(size);
  const u = unit || "un";
  if (v > 0 && v < 1 && (u === "kg" || u === "L")) {
    return `${fmtN(v * 1000, 0)} ${u === "kg" ? "g" : "mL"}`;
  }
  const txt = fmtN(v, 3).replace(/,?0+$/, "");
  return `${txt === "-0" ? "0" : txt} ${u}`;
}

// Produtos duplicados ou muito parecidos (acento/caixa/espaços ignorados).
export function findSimilarItems(name: string, items: Item[], excludeId?: string): Item[] {
  const target = normalizeSearchText(name).replace(/\s+/g, " ");
  if (target.length < 3) return [];
  return items.filter(i => i.id !== excludeId).filter(i => {
    const n = normalizeSearchText(i.name).replace(/\s+/g, " ");
    return n === target || n.includes(target) || target.includes(n);
  }).slice(0, 5);
}

// Quantidade efetiva de uma linha antiga, mesmo se o tipo do produto mudou
// depois da compra (defensivo: nunca NaN/0 por campo ausente).
export function effectiveLineQty(line: { numPkgs: number; pkgQty?: number; totalQty?: number }, item: Item): number {
  const numPkgs = safeNum(line.numPkgs);
  if (item.type === "bulk") {
    const total = safeNum(line.totalQty);
    if (total > 0) return total;
    const pkg = safeNum(line.pkgQty);
    if (pkg > 0 && numPkgs > 0) return numPkgs * pkg;
    // Linha antiga de embalagem fixa: pkgSize era a qtd. por emb.
    if (item.pkgSize && item.pkgSize > 0 && numPkgs > 0) return numPkgs * item.pkgSize;
    return numPkgs;
  }
  return numPkgs;
}
export function effectivePkgQty(line: { pkgQty?: number; totalQty?: number; numPkgs: number }, item: Item): number {
  const pkg = safeNum(line.pkgQty);
  if (pkg > 0) return pkg;
  const total = safeNum(line.totalQty);
  if (total > 0 && safeNum(line.numPkgs) > 0) return total / line.numPkgs;
  return safeNum(item.pkgSize, 1) || 1;
}

// ─── Unit Scale System ────────────────────────────────────────────────────────
export const BULK_UNITS = ["kg", "L", "m", "un", "dz"];
export const PKG_UNITS = [
  "un", "g", "kg", "mL", "L", "m", "rolos", "folhas", "pares", "caps", "saches", "doses",
];

export const DEFAULT_CATEGORIES = [
  "Hortifruti", "Carnes e Aves", "Laticinios", "Padaria", "Bebidas",
  "Limpeza", "Higiene", "Mercearia", "Congelados", "Outro",
];

export const UNIT_SCALE_MAP: Record<string, { unit: string; factor: number }[]> = {
  kg: [{ unit: "kg", factor: 1 }, { unit: "g", factor: 1000 }],
  L:  [{ unit: "L", factor: 1 }, { unit: "mL", factor: 1000 }],
  m:  [{ unit: "m", factor: 1 }, { unit: "cm", factor: 100 }],
};

export function getScaleOptions(baseUnit: string): { unit: string; factor: number }[] {
  return UNIT_SCALE_MAP[baseUnit] || [{ unit: baseUnit, factor: 1 }];
}

export function getDisplayFactor(item: Item): number {
  if (!item || item.type !== "bulk") return 1;
  const options = getScaleOptions(item.unit!);
  const opt = options.find((o) => o.unit === item.displayUnit);
  return opt ? opt.factor : 1;
}

export function getDisplayUnit(item: Item): string {
  if (!item) return "";
  if (item.type !== "bulk") return item.pkgUnit || "un";
  return item.displayUnit || item.unit || "";
}

export function getWarehouseUnit(item: Item): string {
  if (!item) return "";
  if (item.type !== "bulk") return "emb";
  return item.displayUnit || item.unit || "";
}

// ─── Consumo por linha do tempo de eventos ────────────────────────────────────
//
// Monta uma sequência ordenada de eventos (compras e atualizações reais) e
// calcula o consumo real acumulado ao longo de todo o período observado.
//
// Regras:
//   - Compras somam ao estoque vigente (não resetam)
//   - Atualizações reais definem o estoque exato naquele momento
//   - No mesmo dia: compras vêm antes das atualizações
//   - Segmentos com consumo negativo são descartados (recontagem maior = erro de medição)
//   - Sem mínimo de dias — funciona com atualizações diárias
//   - Segmentos de 0 dias (mesmo dia) contam como 1 dia para não dividir por zero
//   - O consumo total é dividido pelo total de dias do período
//
// Retorna consumo médio mensal em unidade base (sem fator de escala aplicado).
// Retorna null se não houver atualizações reais (usa fallback).

interface TimelineEvent {
  date: string;       // "YYYY-MM-DD"
  order: number;      // 0 = compra, 1 = atualização (desempate no mesmo dia)
  type: "purchase" | "update";
  qty: number;        // compra: qtd comprada (base); update: estoque real (base)
}

function daysBetween(dateA: string, dateB: string): number {
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round(
    (new Date(dateB + "T12:00:00").getTime() - new Date(dateA + "T12:00:00").getTime()) / msPerDay
  );
}

export function calcAvgMonthlyFromTimeline(
  itemId: string,
  item: Item,
  purchases: Purchase[],
  warehouseEntries: WarehouseEntry[]
): number | null {
  const events: TimelineEvent[] = [];

  purchases.forEach((p) => {
    p.lines.forEach((l) => {
      if (l.itemId !== itemId) return;
      const qty = effectiveLineQty(l, item);
      if (qty > 0) {
        events.push({ date: p.date, order: 0, type: "purchase", qty });
      }
    });
  });

  warehouseEntries.forEach((e) => {
    events.push({ date: e.date, order: 1, type: "update", qty: e.realQty });
  });

  if (events.filter(e => e.type === "update").length === 0) return null;

  // Ordena: por data, compras antes de atualizações no mesmo dia
  events.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    return dateCmp !== 0 ? dateCmp : a.order - b.order;
  });


  // reconstituted: estoque acumulado desde o ultimo update (inclui compras intermediarias)
  let reconstituted = 0;
  let lastUpdateDate: string | null = null;

  let totalConsumed = 0;
  let totalDays = 0;

  const updateEvents = events.filter(e => e.type === "update");
  const singleUpdate = updateEvents.length === 1;
  const firstPurchaseDate = events.find(e => e.type === "purchase")?.date ?? null;

  for (const event of events) {
    if (event.type === "purchase") {
      reconstituted += event.qty;
    } else {
      // Caso especial: so ha 1 update no historico inteiro.
      // Nao ha como calcular entre dois updates, entao usamos
      // a data da primeira compra como referencia inicial.
      const refDate = lastUpdateDate ?? (singleUpdate && reconstituted > 0 ? firstPurchaseDate : null);

      if (refDate !== null) {
        const days = daysBetween(refDate, event.date);
        const consumed = reconstituted - event.qty;

        if (consumed > 0) {
          totalConsumed += consumed;
          totalDays += Math.max(days, 1);
        }
      }

      reconstituted = event.qty;
      lastUpdateDate = event.date;
    }
  }

  if (totalDays === 0 || totalConsumed === 0) return null;

  const dailyRate = totalConsumed / totalDays;
  const monthly = dailyRate * 30;


  return monthly;
}

// ─── Fallback: cálculo original por frequência de compra ─────────────────────
function calcAvgMonthlyFallback(
  itemId: string,
  item: Item,
  purchases: Purchase[]
): number {
  const byMonth: Record<string, number> = {};
  purchases.forEach((p) => {
    p.lines.forEach((l) => {
      if (l.itemId !== itemId) return;
      const qty = effectiveLineQty(l, item);
      const k = p.date.slice(0, 7);
      byMonth[k] = (byMonth[k] || 0) + qty;
    });
  });
  const monthValues = Object.values(byMonth);
  return monthValues.length
    ? monthValues.reduce((a, b) => a + b, 0) / monthValues.length
    : 0;
}

// ─── Stats Calculation ────────────────────────────────────────────────────────
export function calcStats(
  itemId: string,
  items: Item[],
  purchases: Purchase[],
  warehouseEntries: WarehouseEntry[]
): ItemStats | null {
  const item = items.find((i) => i.id === itemId);
  if (!item) return null;

  // Monta entradas de preço (igual à lógica original)
  const entries: any[] = [];
  purchases.forEach((p) => {
    p.lines.forEach((l) => {
      if (l.itemId !== itemId) return;
      if (item.type === "bulk") {
        entries.push({
          qty: effectiveLineQty(l, item),
          pricePerUnit: l.pricePerUnit,
          date: p.date,
          market: p.marketId,
          numPkgs: l.numPkgs,
          pkgQty: l.pkgQty,
          totalQty: effectiveLineQty(l, item),
          discountTotal: l.discountTotal,
          discountPerPkg: l.discountPerPkg,
          pricePerPkg: l.pricePerPkg,
          pricePerPkgAfterDiscount: l.pricePerPkgAfterDiscount,
          total: l.total,
          brand: l.brand,
        });
      } else {
        const effectivePricePerPkg = l.pricePerPkgAfterDiscount ?? l.pricePerPkg;
        const effPkgQty = effectivePkgQty(l, item);
        const effectivePricePerInternal =
          l.discountTotal > 0 || l.pkgQty
            ? effectivePricePerPkg / effPkgQty
            : l.pricePerInternal;
        entries.push({
          qty: l.numPkgs,
          pricePerPkg: effectivePricePerPkg,
          pricePerInternal: effectivePricePerInternal,
          date: p.date,
          market: p.marketId,
          numPkgs: l.numPkgs,
          pkgQty: l.pkgQty,
          discountTotal: l.discountTotal,
          discountPerPkg: l.discountPerPkg,
          pricePerPkgAfterDiscount: l.pricePerPkgAfterDiscount,
          total: l.total,
          brand: l.brand,
        });
      }
    });
  });

  entries.sort((a, b) => a.date.localeCompare(b.date));

  // Calcula avgMonthly: tenta linha do tempo primeiro, usa fallback se necessário
  const timelineAvg = calcAvgMonthlyFromTimeline(itemId, item, purchases, warehouseEntries);
  const avgMonthly  = timelineAvg !== null
    ? timelineAvg
    : calcAvgMonthlyFallback(itemId, item, purchases);

  // Preços (igual à lógica original)
  if (item.type === "bulk") {
    const prices = entries.map((e: any) => safeNum(e.pricePerUnit)).filter((v:number)=>v>0);
    if (!prices.length) return null;
    return {
      avgMonthly,
      count: entries.length,
      entries,
      avgPrice: prices.reduce((a, b) => a + b, 0) / prices.length,
      minPrice: Math.min(...prices),
      lastPrice: prices[prices.length - 1],
    };
  } else {
    const pkgPrices = entries.map((e: any) => safeNum(e.pricePerPkg)).filter((v:number)=>v>0);
    const intPrices = entries.map((e: any) => e.pricePerInternal).filter(Boolean);
    if (!pkgPrices.length) return null;
    return {
      avgMonthly,
      count: entries.length,
      entries,
      avgPrice: pkgPrices.reduce((a, b) => a + b, 0) / pkgPrices.length,
      minPrice: Math.min(...pkgPrices),
      lastPrice: pkgPrices[pkgPrices.length - 1],
      avgInternal: intPrices.length ? intPrices.reduce((a, b) => a + b, 0) / intPrices.length : null,
      minInternal: intPrices.length ? Math.min(...intPrices) : null,
      lastInternal: intPrices.length ? intPrices[intPrices.length - 1] : null,
    };
  }
}

// ─── Low Stock ────────────────────────────────────────────────────────────────
export interface LowStockItem {
  item: Item;
  warehouseItem: WarehouseItem;
  stock: number;
  avgMonthly: number;
  daysLeft: number;
  threshold: number;
  unit: string;
}

export function getLowStockItems(
  items: Item[],
  purchases: Purchase[],
  warehouse: WarehouseItem[]
): LowStockItem[] {
  return items
    .map(item => {
      const warehouseItem = warehouse.find(wh => wh.itemId === item.id);
      if (!warehouseItem) return null;

      const stats = calcStats(item.id, items, purchases, warehouseItem.entries || []);
      if (!stats || stats.avgMonthly <= 0) return null;

      const factor = item.type === "bulk" ? getDisplayFactor(item) : 1;
      const stock = (warehouseItem.stock || 0) * factor;
      const avgMonthly = stats.avgMonthly * factor;
      const daysLeft = Math.round((stock / avgMonthly) * 30);
      const threshold = item.alertDays ?? 15;

      if (threshold === 0) return null;
      if (daysLeft >= threshold) return null;

      return {
        item,
        warehouseItem,
        stock,
        avgMonthly,
        daysLeft,
        threshold,
        unit: getWarehouseUnit(item),
      };
    })
    .filter((entry): entry is LowStockItem => entry !== null)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

// ─── Price by Market ──────────────────────────────────────────────────────────
export function calcPriceByMarket(
  itemId: string,
  items: Item[],
  purchases: Purchase[],
  markets: { id: string; name: string }[]
): { marketName: string; avgPrice: number; count: number }[] {
  const item = items.find((i) => i.id === itemId);
  if (!item) return [];

  const byMarket: Record<string, number[]> = {};
  purchases.forEach((p) => {
    p.lines.forEach((l) => {
      if (l.itemId !== itemId) return;
      const mktName = markets.find((m) => m.id === p.marketId)?.name || "?";
      if (!byMarket[mktName]) byMarket[mktName] = [];
      if (item.type === "bulk") {
        byMarket[mktName].push(safeNum(l.pricePerUnit) || (effectivePkgQty(l,item)>0 ? safeNum(l.pricePerPkgAfterDiscount ?? l.pricePerPkg)/effectivePkgQty(l,item) : 0));
      } else {
        byMarket[mktName].push(l.pricePerPkgAfterDiscount ?? l.pricePerPkg);
      }
    });
  });

  return Object.entries(byMarket)
    .map(([marketName, prices]) => ({
      marketName,
      avgPrice: prices.reduce((a, b) => a + b, 0) / prices.length,
      count: prices.length,
    }))
    .sort((a, b) => a.avgPrice - b.avgPrice);
}

// ─── Helper: busca entries do warehouse para um item específico ───────────────
// Use esta função em vez de warehouse.flatMap(w => w.entries || [])
// para garantir que apenas as entries do item correto sejam passadas ao calcStats.
export function getWarehouseEntries(
  itemId: string,
  warehouse: WarehouseItem[]
): WarehouseEntry[] {
  return warehouse.find(w => w.itemId === itemId)?.entries ?? [];
}

// ─── Hábitos de compra ───────────────────────────────────────────────────────
// Estas métricas usam exclusivamente compras registradas. Diferentemente das
// estatísticas de consumo, elas não dependem de contagens manuais do armazém.
export interface PurchaseHabitMonth {
  key: string;
  qty: number;
  spent: number;
  purchases: number;
}

export interface PurchaseHabitStats {
  totalQty: number;
  totalInternalQty: number | null;
  totalSpent: number;
  purchaseCount: number;
  avgQtyPerPurchase: number;
  avgInternalQtyPerPurchase: number | null;
  avgMonthlyQty: number;
  avgMonthlyInternalQty: number | null;
  avgMonthlySpent: number;
  purchasesPerMonth: number;
  firstPurchaseDate: string;
  lastPurchaseDate: string;
  months: PurchaseHabitMonth[];
}

function calendarMonthsBetween(start: string, end: string): number {
  const [startYear, startMonth] = start.slice(0, 7).split("-").map(Number);
  const [endYear, endMonth] = end.slice(0, 7).split("-").map(Number);
  return Math.max(1, (endYear - startYear) * 12 + endMonth - startMonth + 1);
}

/** Calcula frequência, quantidade e gasto de um produto no conjunto informado. */
export function calcPurchaseHabitStats(
  itemId: string,
  item: Item,
  purchases: Purchase[],
  periodStart?: string,
  periodEnd?: string,
): PurchaseHabitStats | null {
  const matching = purchases
    .filter(p => (!periodStart || p.date >= periodStart) && (!periodEnd || p.date <= periodEnd))
    .map(p => ({ purchase: p, lines: p.lines.filter(line => line.itemId === itemId) }))
    .filter(entry => entry.lines.length > 0)
    .sort((a, b) => a.purchase.date.localeCompare(b.purchase.date));

  if (!matching.length) return null;

  const months = new Map<string, PurchaseHabitMonth>();
  let totalQty = 0;
  let totalInternalQty = 0;
  let totalSpent = 0;

  matching.forEach(({ purchase, lines }) => {
    const key = purchase.date.slice(0, 7);
    const month = months.get(key) ?? { key, qty: 0, spent: 0, purchases: 0 };
    let purchaseQty = 0;
    let purchaseInternalQty = 0;
    let purchaseSpent = 0;

    lines.forEach(line => {
      const qty = effectiveLineQty(line, item);
      purchaseQty += qty;
      purchaseInternalQty += item.type === "packaged" ? qty * (line.pkgQty || item.pkgSize || 1) : qty;
      purchaseSpent += line.total || 0;
    });

    month.qty += purchaseQty;
    month.spent += purchaseSpent;
    // Uma ida ao mercado conta uma vez, mesmo que o item tenha mais de uma linha.
    month.purchases += 1;
    months.set(key, month);
    totalQty += purchaseQty;
    totalInternalQty += purchaseInternalQty;
    totalSpent += purchaseSpent;
  });

  const firstPurchaseDate = matching[0].purchase.date;
  const lastPurchaseDate = matching[matching.length - 1].purchase.date;
  const monthsInPeriod = calendarMonthsBetween(periodStart || firstPurchaseDate, periodEnd || lastPurchaseDate);
  const purchaseCount = matching.length;

  return {
    totalQty,
    totalInternalQty: item.type === "packaged" ? totalInternalQty : null,
    totalSpent,
    purchaseCount,
    avgQtyPerPurchase: totalQty / purchaseCount,
    avgInternalQtyPerPurchase: item.type === "packaged" ? totalInternalQty / purchaseCount : null,
    avgMonthlyQty: totalQty / monthsInPeriod,
    avgMonthlyInternalQty: item.type === "packaged" ? totalInternalQty / monthsInPeriod : null,
    avgMonthlySpent: totalSpent / monthsInPeriod,
    purchasesPerMonth: purchaseCount / monthsInPeriod,
    firstPurchaseDate,
    lastPurchaseDate,
    months: [...months.values()].sort((a, b) => a.key.localeCompare(b.key)),
  };
}

// ─── Referência de preço (embalagem + por kg/L + selo vs histórico) ─────────
// Média ponderada por quantidade: total pago (já com desconto) / qtd. total
// na unidade base. Menor = menor preço por unidade base de uma linha.
// Última embalagem = tamanho/preço da compra mais recente.
export interface PriceReference {
  baseUnit: string;          // kg, L, un...
  refSize: number;           // tamanho da embalagem de referência (unidade base)
  lastPkgPrice: number;      // preço pago na última embalagem
  lastPerUnit: number;
  avgPerUnit: number;        // média ponderada por quantidade
  minPerUnit: number;
  maxPerUnit: number;
  count: number;
  lastDate: string;
}
export function calcPriceReference(item: Item, purchases: Purchase[]): PriceReference | null {
  const rows: { date: string; qtyBase: number; paid: number; pkgSize: number; pkgPrice: number }[] = [];
  purchases.forEach(p => p.lines.forEach(l => {
    if (l.itemId !== item.id) return;
    const numPkgs = safeNum(l.numPkgs);
    const pkgPrice = safeNum(l.pricePerPkgAfterDiscount ?? l.pricePerPkg);
    if (numPkgs <= 0 || pkgPrice <= 0) return;
    const pkgSize = item.type === "bulk" ? effectivePkgQty(l, item) : (safeNum(item.pkgSize) > 0 ? safeNum(item.pkgSize) : effectivePkgQty(l, item));
    const qtyBase = item.type === "bulk" ? effectiveLineQty(l, item) : numPkgs * pkgSize;
    if (qtyBase <= 0 || pkgSize <= 0) return;
    rows.push({ date: p.date, qtyBase, paid: pkgPrice * numPkgs, pkgSize, pkgPrice });
  }));
  if (!rows.length) return null;
  rows.sort((a, b) => a.date.localeCompare(b.date));
  const totalQty = rows.reduce((s, r) => s + r.qtyBase, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paid, 0);
  const last = rows[rows.length - 1];
  return {
    baseUnit: item.type === "bulk" ? (item.unit || "un") : (item.pkgUnit || "un"),
    refSize: last.pkgSize,
    lastPkgPrice: last.pkgPrice,
    lastPerUnit: last.pkgPrice / last.pkgSize,
    avgPerUnit: totalPaid / totalQty,
    minPerUnit: Math.min(...rows.map(r => r.paid / r.qtyBase)),
    maxPerUnit: Math.max(...rows.map(r => r.paid / r.qtyBase)),
    count: rows.length,
    lastDate: last.date,
  };
}
// Selo: compara um preço por unidade base com média/menor do histórico.
export function priceVerdict(perUnit: number, ref: PriceReference): { pctVsAvg: number; label: string; good: boolean } | null {
  if (!(perUnit > 0) || !(ref.avgPerUnit > 0)) return null;
  const pct = ((perUnit - ref.avgPerUnit) / ref.avgPerUnit) * 100;
  if (perUnit <= ref.minPerUnit * 1.02) return { pctVsAvg: pct, label: "no seu menor preço", good: true };
  if (pct <= -2) return { pctVsAvg: pct, label: `${Math.abs(pct).toFixed(0)}% abaixo da sua média`, good: true };
  if (pct >= 2) return { pctVsAvg: pct, label: `${pct.toFixed(0)}% acima da sua média`, good: false };
  return { pctVsAvg: pct, label: "na sua média", good: true };
}
