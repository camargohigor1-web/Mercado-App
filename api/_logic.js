// Lógica pura da API do Muse — sem Firebase, testável com fixtures locais.
// Unidades: sempre unidade base do produto (kg, L, un). Dinheiro em reais.

const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function fail(message) { throw new ApiError(422, message); }

export function findItem(data, ref) {
  const items = data.items || [];
  if (!ref) fail("Produto não informado.");
  const byId = items.find((i) => i.id === ref);
  if (byId) return byId;
  const exact = items.filter((i) => norm(i.name) === norm(ref));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) fail(`Produto ambíguo: "${ref}" (${exact.length} cadastros). Use o id.`);
  const partial = items.filter((i) => norm(i.name).includes(norm(ref)));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) fail(`Produto ambíguo: "${ref}" pode ser ${partial.map((i) => i.name).join(", ")}.`);
  fail(`Produto não cadastrado: "${ref}". Item sem cadastro não entra nem cria produto novo.`);
}

export function findMarket(data, ref) {
  const markets = data.markets || [];
  if (!ref) fail("Mercado não informado.");
  const byId = markets.find((m) => m.id === ref);
  if (byId) return byId;
  const exact = markets.filter((m) => norm(m.name) === norm(ref));
  if (exact.length === 1) return exact[0];
  const partial = markets.filter((m) => norm(m.name).includes(norm(ref)));
  if (partial.length === 1) return partial[0];
  fail(`Mercado não cadastrado ou ambíguo: "${ref}".`);
}

// Tamanhos históricos de embalagem do produto (para alertar unidade trocada).
function historicalPkgSizes(data, itemId) {
  const sizes = [];
  for (const p of data.purchases || []) {
    for (const l of p.lines || []) {
      if (l.itemId === itemId && l.pkgQty > 0) sizes.push(l.pkgQty);
    }
  }
  return sizes.sort((a, b) => a - b);
}

export function buildLine(data, input, index) {
  const where = `Linha ${index + 1}`;
  const item = findItem(data, input.product ?? input.itemId);
  const numPkgs = Number(input.numPkgs);
  const pricePerPkg = Number(input.pricePerPkg);
  const discountTotal = Number(input.discountTotal ?? 0);
  if (!Number.isFinite(numPkgs) || numPkgs <= 0) fail(`${where} (${item.name}): quantidade de embalagens precisa ser maior que zero.`);
  if (!Number.isFinite(pricePerPkg) || pricePerPkg <= 0) fail(`${where} (${item.name}): preço por embalagem precisa ser maior que zero.`);
  if (!Number.isFinite(discountTotal) || discountTotal < 0) fail(`${where} (${item.name}): desconto inválido.`);
  if (discountTotal > numPkgs * pricePerPkg + 0.005) fail(`${where} (${item.name}): desconto maior que o total da linha.`);

  let pkgQty = input.pkgQty != null ? Number(input.pkgQty) : null;
  if (item.type === "bulk" && !(pkgQty > 0)) fail(`${where} (${item.name}): informe pkgQty na unidade base (${item.unit || "un"}).`);
  if (item.type === "packaged" && !(pkgQty > 0)) pkgQty = item.pkgSize || 1;
  if (!(pkgQty > 0)) fail(`${where} (${item.name}): tamanho de embalagem inválido.`);

  const warnings = [];
  const sizes = historicalPkgSizes(data, item.id);
  if (sizes.length >= 2) {
    const median = sizes[Math.floor(sizes.length / 2)];
    const ratio = pkgQty / median;
    if (ratio >= 3 || ratio <= 1 / 3) {
      warnings.push(`${item.name}: embalagem de ${pkgQty} ${item.type === "bulk" ? item.unit : item.pkgUnit || "un"} foge do padrão histórico (mediana ${median}). Confira a unidade.`);
    }
  }

  const discountPerPkg = discountTotal / numPkgs;
  const pricePerPkgAfterDiscount = pricePerPkg - discountPerPkg;
  const total = round2(numPkgs * pricePerPkg - discountTotal);
  const line = {
    itemId: item.id,
    numPkgs,
    pkgQty,
    pricePerPkg,
    pricePerPkgAfterDiscount: round2(pricePerPkgAfterDiscount * 10000) / 10000,
    discountTotal,
    discountPerPkg: round2(discountPerPkg * 10000) / 10000,
    total,
    brand: input.brand ? String(input.brand) : "",
    note: input.note ? String(input.note) : "",
  };
  if (item.type === "bulk") {
    line.totalQty = numPkgs * pkgQty;
    line.pricePerUnit = pricePerPkgAfterDiscount / pkgQty;
  } else {
    line.pricePerInternal = pricePerPkgAfterDiscount / pkgQty;
  }
  return { line, item, warnings };
}

export function buildPurchase(data, input) {
  if (!input || typeof input !== "object") fail("Compra não informada.");
  const market = findMarket(data, input.market ?? input.marketId);
  const date = String(input.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) fail("Data inválida, use AAAA-MM-DD.");
  if (!Array.isArray(input.lines) || input.lines.length === 0) fail("Compra sem linhas.");
  if (input.lines.length > 200) fail("Compra com linhas demais.");

  const warnings = [];
  const lines = input.lines.map((l, i) => {
    const built = buildLine(data, l, i);
    warnings.push(...built.warnings);
    return built.line;
  });
  const total = round2(lines.reduce((s, l) => s + l.total, 0));
  const discounts = round2(lines.reduce((s, l) => s + (l.discountTotal || 0), 0));

  // Conferência com a nota: total lançado + pulados declarados = total da nota.
  let receipt = null;
  if (input.receiptTotal != null) {
    const receiptTotal = Number(input.receiptTotal);
    const skippedTotal = round2(Number(input.skippedTotal ?? 0));
    if (!Number.isFinite(receiptTotal) || receiptTotal <= 0) fail("Total da nota inválido.");
    const diff = round2(receiptTotal - total - skippedTotal);
    receipt = { receiptTotal, skippedTotal, difference: diff };
    if (Math.abs(diff) > 0.02) {
      fail(`Não fecha com a nota: lançado R$ ${total.toFixed(2)} + pulados R$ ${skippedTotal.toFixed(2)} difere R$ ${diff.toFixed(2)} do total da nota R$ ${receiptTotal.toFixed(2)}.`);
    }
  }

  const itemName = (id) => (data.items || []).find((i) => i.id === id)?.name || id;
  return {
    purchase: { marketId: market.id, date, lines, total, note: input.note ? String(input.note) : "" },
    preview: {
      market: market.name,
      date,
      lineCount: lines.length,
      total,
      discounts,
      receipt,
      warnings,
      lines: lines.map((l) => ({
        product: itemName(l.itemId),
        brand: l.brand || undefined,
        numPkgs: l.numPkgs,
        pkgQty: l.pkgQty,
        pricePerPkg: l.pricePerPkg,
        discountTotal: l.discountTotal || undefined,
        total: l.total,
      })),
    },
  };
}

function linePerUnit(item, line) {
  if (item.type === "bulk") return line.pricePerUnit > 0 ? line.pricePerUnit : null;
  const v = line.pricePerPkgAfterDiscount ?? line.pricePerPkg;
  return v > 0 ? v : null;
}

export function productSummary(data, ref) {
  const item = findItem(data, ref);
  const marketName = (id) => (data.markets || []).find((m) => m.id === id)?.name || "Mercado";
  const entries = [];
  for (const p of data.purchases || []) {
    for (const l of p.lines || []) {
      if (l.itemId !== item.id) continue;
      const perUnit = linePerUnit(item, l);
      if (!perUnit) continue;
      const qty = item.type === "bulk"
        ? (l.totalQty > 0 ? l.totalQty : l.numPkgs * (l.pkgQty || 0))
        : l.numPkgs;
      entries.push({ date: p.date, market: marketName(p.marketId), brand: l.brand || undefined, perUnit, qty, pkgQty: l.pkgQty, numPkgs: l.numPkgs, total: l.total });
    }
  }
  entries.sort((a, b) => a.date.localeCompare(b.date));
  if (!entries.length) return { product: item.name, type: item.type, purchases: 0 };
  const prices = entries.map((e) => e.perUnit);
  const totalQty = entries.reduce((s, e) => s + e.qty, 0);
  const totalSpent = entries.reduce((s, e) => s + e.total, 0);
  const last = entries[entries.length - 1];
  const months = new Set(entries.map((e) => e.date.slice(0, 7))).size;
  const first = entries[0].date;
  const spanMonths = Math.max(1,
    (Number(last.date.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
    (Number(last.date.slice(5, 7)) - Number(first.slice(5, 7))) + 1);
  return {
    product: item.name,
    type: item.type,
    category: item.category,
    unit: item.type === "bulk" ? item.unit : `emb (${item.pkgSize || 1} ${item.pkgUnit || "un"})`,
    purchases: entries.length,
    min: round2(Math.min(...prices) * 100) / 100,
    avg: totalQty > 0 ? round2((totalSpent / totalQty) * 100) / 100 : null,
    max: round2(Math.max(...prices) * 100) / 100,
    last: round2(last.perUnit * 100) / 100,
    lastPackage: { pkgQty: last.pkgQty, numPkgs: last.numPkgs, total: last.total, date: last.date, market: last.market, brand: last.brand },
    totalQty: round2(totalQty * 1000) / 1000,
    totalSpent: round2(totalSpent),
    avgMonthlyQty: round2((totalQty / spanMonths) * 100) / 100,
    avgMonthlySpent: round2(totalSpent / spanMonths),
    monthsWithPurchase: months,
    recent: entries.slice(-6).reverse().map((e) => ({
      date: e.date, market: e.market, brand: e.brand,
      perUnit: round2(e.perUnit * 100) / 100, qty: round2(e.qty * 1000) / 1000, total: e.total,
    })),
  };
}

export function summary(data, today = new Date().toISOString().slice(0, 10)) {
  const purchases = [...(data.purchases || [])].sort((a, b) => a.date.localeCompare(b.date));
  const byMonth = {};
  for (const p of purchases) {
    const key = p.date.slice(0, 7);
    byMonth[key] = byMonth[key] || { month: key, purchases: 0, total: 0 };
    byMonth[key].purchases += 1;
    byMonth[key].total = round2(byMonth[key].total + p.total);
  }
  const months = Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month));
  const currentMonth = today.slice(0, 7);
  const completeMonths = months.filter((m) => m.month < currentMonth);
  const last = purchases[purchases.length - 1];
  const marketName = (id) => (data.markets || []).find((m) => m.id === id)?.name || "Mercado";
  return {
    products: (data.items || []).length,
    markets: (data.markets || []).length,
    purchases: purchases.length,
    currentMonth: byMonth[currentMonth] || { month: currentMonth, purchases: 0, total: 0 },
    monthlyAverageCompleteMonths: completeMonths.length
      ? round2(completeMonths.reduce((s, m) => s + m.total, 0) / completeMonths.length)
      : null,
    lastPurchase: last ? { date: last.date, market: marketName(last.marketId), lines: last.lines.length, total: last.total } : null,
    months: months.slice(-12),
    updatedAt: data._updatedAt || null,
  };
}

export function catalog(data) {
  return (data.items || []).map((i) => ({
    id: i.id, name: i.name, type: i.type, category: i.category,
    unit: i.type === "bulk" ? i.unit : undefined,
    pkgSize: i.type === "packaged" ? i.pkgSize : undefined,
    pkgUnit: i.type === "packaged" ? i.pkgUnit : undefined,
  })).sort((a, b) => a.name.localeCompare(b.name));
}

export function purchasesQuery(data, { month, from, to, detail = false, limit = 50 } = {}) {
  const marketName = (id) => (data.markets || []).find((m) => m.id === id)?.name || "Mercado";
  const itemName = (id) => (data.items || []).find((i) => i.id === id)?.name || id;
  let list = [...(data.purchases || [])].sort((a, b) => b.date.localeCompare(a.date));
  if (month) list = list.filter((p) => p.date.startsWith(month));
  if (from) list = list.filter((p) => p.date >= from);
  if (to) list = list.filter((p) => p.date <= to);
  const total = round2(list.reduce((s, p) => s + p.total, 0));
  return {
    count: list.length,
    total,
    purchases: list.slice(0, Math.min(Number(limit) || 50, 200)).map((p) => ({
      id: p.id, date: p.date, market: marketName(p.marketId), lines: p.lines.length, total: p.total,
      ...(detail ? { items: p.lines.map((l) => ({ product: itemName(l.itemId), brand: l.brand || undefined, numPkgs: l.numPkgs, pkgQty: l.pkgQty, pricePerPkg: l.pricePerPkg, discountTotal: l.discountTotal || undefined, total: l.total })) } : {}),
    })),
  };
}

export function shoppingList(data) {
  const itemName = (id) => (data.items || []).find((i) => i.id === id)?.name || id;
  return (data.shoppingList || [])
    .filter((e) => e && e.itemId)
    .map((e) => ({ product: itemName(e.itemId), qty: e.qty || 1, done: !!e.done }));
}

// Corrige uma linha existente (trocar produto e/ou tamanho), mantendo valores.
// Identifica a compra por id ou por data+mercado, e a linha por índice ou marca/produto.
export function correctLine(data, input) {
  const purchases = data.purchases || [];
  let purchase = null;
  if (input.purchaseId) purchase = purchases.find((p) => p.id === input.purchaseId);
  if (!purchase && input.date) {
    const market = input.market ? findMarket(data, input.market) : null;
    const candidates = purchases.filter((p) => p.date === input.date && (!market || p.marketId === market.id));
    if (candidates.length === 1) purchase = candidates[0];
    else if (candidates.length > 1) fail(`Mais de uma compra em ${input.date}; informe purchaseId.`);
  }
  if (!purchase) fail("Compra não encontrada.");

  let idx = Number.isInteger(input.lineIndex) ? input.lineIndex : -1;
  if (idx < 0) {
    const matches = purchase.lines.map((l, i) => ({ l, i })).filter(({ l }) => {
      const item = (data.items || []).find((i) => i.id === l.itemId);
      const productOk = !input.matchProduct || norm(item?.name) === norm(input.matchProduct) || l.itemId === input.matchProduct;
      const brandOk = !input.matchBrand || norm(l.brand) === norm(input.matchBrand);
      return productOk && brandOk;
    });
    if (matches.length === 1) idx = matches[0].i;
    else fail(`Linha não identificada de forma única (${matches.length} candidatas). Informe lineIndex.`);
  }
  const old = purchase.lines[idx];
  if (!old) fail("Índice de linha inválido.");

  const newItem = input.newProduct ? findItem(data, input.newProduct) : (data.items || []).find((i) => i.id === old.itemId);
  const rebuilt = buildLine(data, {
    product: newItem.id,
    numPkgs: input.numPkgs ?? old.numPkgs,
    pkgQty: input.newPkgQty ?? old.pkgQty,
    pricePerPkg: input.pricePerPkg ?? old.pricePerPkg,
    discountTotal: input.discountTotal ?? old.discountTotal ?? 0,
    brand: input.brand ?? old.brand ?? "",
    note: old.note ?? "",
  }, idx);

  const newLines = purchase.lines.map((l, i) => (i === idx ? rebuilt.line : l));
  const newTotal = round2(newLines.reduce((s, l) => s + l.total, 0));
  if (Math.abs(newTotal - purchase.total) > 0.02 && !input.allowTotalChange) {
    fail(`Correção mudaria o total da compra de R$ ${purchase.total.toFixed(2)} para R$ ${newTotal.toFixed(2)}. Confirme com allowTotalChange se for intencional.`);
  }
  return {
    purchaseId: purchase.id,
    lineIndex: idx,
    before: { ...old },
    after: rebuilt.line,
    warnings: rebuilt.warnings,
    purchaseTotalBefore: purchase.total,
    purchaseTotalAfter: newTotal,
    apply(purchasesArray) {
      return purchasesArray.map((p) => p.id === purchase.id ? { ...p, lines: newLines, total: newTotal } : p);
    },
  };
}
