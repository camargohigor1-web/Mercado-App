import { useState, useRef, useEffect } from "react";
import { useTheme } from "../hooks/useTheme";
import { useBrowserBackClose } from "../hooks/useBrowserBackClose";
import { useAppContext } from "../context/AppContext";
import { Icon } from "./Icon";
import { Btn, Inp, Sel, Modal, Card, Empty, InfoBox, ConfirmModal, ProductSearch, MarketSearch, LineChart } from "./ui";
import { MoneyInp } from "./MoneyInput";
import { PriceHistorySummary } from "./PriceHistorySummary";
import { CategoryPills } from "./ShoppingListSection";
import { uid, fmt, fmtN, getDisplayFactor, getDisplayUnit, getScaleOptions, calcStats, BULK_UNITS, PKG_UNITS, normalizeSearchText, fmtPkgSize, findSimilarItems, safeNum } from "../utils";
import type { Item, Market, Purchase, PurchaseLine } from "../types";

interface ImportedItem extends Omit<Item, "type"> {
  type: string;
}

interface PurchaseImportFile {
  _type?: string;
  purchases: Purchase[];
  items: ImportedItem[];
  markets: Market[];
}

interface PurchasesSectionProps {
  initialLines?: PurchaseLine[];
  onCreatedFromList?: () => void;
  onPurchaseSaved?: () => void;
}

export function PurchasesSection({ initialLines, onCreatedFromList, onPurchaseSaved }: PurchasesSectionProps) {
  const { isDark } = useTheme();
  const { items, setItems, markets, setMarkets, purchases, setPurchases, categories, setCategories } = useAppContext();

  const [view, setView] = useState<"list" | "new" | "detail" | "import">(initialLines ? "new" : "list");
  const closePurchaseView = useBrowserBackClose(view !== "list", () => setView("list"));
  const [selected, setSelected] = useState<Purchase | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [purchaseSearch, setPurchaseSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [quickPeriod, setQuickPeriod] = useState<"all" | "month" | "30d" | "3m" | "1y" | "custom">("all");
  const [filterCat, setFilterCat] = useState("");
  const [detailSort, setDetailSort] = useState<"registered" | "alphabetical" | "category">("registered");
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const lineRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const DRAFT_KEY = "mkt3_purchase_draft";
  const [draftRestored, setDraftRestored] = useState(false);
  const [receiptTotal, setReceiptTotal] = useState("");
  const [form, setForm] = useState<{ marketId: string; date: string; note: string; lines: PurchaseLine[] }>(() => {
    if (!initialLines) {
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (raw) {
          const draft = JSON.parse(raw);
          if (draft?.form?.lines?.length) return draft.form;
        }
      } catch { /* rascunho inválido é ignorado */ }
    }
    return {
      marketId: markets[0]?.id || "",
      date: new Date().toISOString().slice(0, 10),
      note: "",
      lines: initialLines || [],
    };
  });
  const [lineModal, setLineModal] = useState(false);
  const [lineError, setLineError] = useState("");
  const [lastPurchaseHint, setLastPurchaseHint] = useState("");
  const [dupConfirmedFor, setDupConfirmedFor] = useState("");
  const [productModal, setProductModal] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [lf, setLf] = useState({ itemId: "", numPkgs: "", pkgQty: "", pricePerPkg: "", discount: "0", brand: "", note: "" });
  const [productForm, setProductForm] = useState({
    name: "", type: "bulk", unit: "kg", displayUnit: "kg",
    pkgSize: "", pkgUnit: "un", category: categories[0] || "Mercearia",
    alertDays: "15",
  });
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const importFileRef = useRef<HTMLInputElement>(null);
  const [importedData, setImportedData] = useState<PurchaseImportFile | null>(null);
  const [importedFileName, setImportedFileName] = useState("");
  const [importError, setImportError] = useState("");
  const [importedEntityIds, setImportedEntityIds] = useState({ items: [] as string[], markets: [] as string[], categories: [] as string[] });

  useEffect(() => {
    if (initialLines && initialLines.length > 0) {
      setForm({
        marketId: markets[0]?.id || "",
        date: new Date().toISOString().slice(0, 10),
        note: "",
        lines: initialLines,
      });
      setView("new");
      setEditingPurchase(null);
    }
  }, [initialLines]);

  // Rascunho: restaura ao abrir e salva a cada mudança (só compra nova).
  useEffect(() => {
    if (initialLines) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw && JSON.parse(raw)?.form?.lines?.length) {
        setReceiptTotal(JSON.parse(raw).receiptTotal || "");
        setDraftRestored(true);
        setView("new");
      }
    } catch { /* ignora */ }
  }, []);

  useEffect(() => {
    if (view !== "new" || editingPurchase) return;
    try {
      if (form.lines.length > 0) localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, receiptTotal }));
    } catch { /* armazenamento cheio/indisponível */ }
  }, [form, receiptTotal, view, editingPurchase]);

  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignora */ }
    setDraftRestored(false);
    setReceiptTotal("");
  }

  const numPkgsRef  = useRef<HTMLInputElement>(null);
  const pkgQtyRef   = useRef<HTMLInputElement>(null);
  const priceRef    = useRef<HTMLInputElement>(null);
  const discountRef = useRef<HTMLInputElement>(null);
  const brandRef    = useRef<HTMLInputElement>(null);
  const noteRef     = useRef<HTMLInputElement>(null);
  const productNameRef    = useRef<HTMLInputElement>(null);
  const productPkgSizeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!lineModal || !lf.itemId) return;
    const timer = window.setTimeout(() => numPkgsRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [lineModal, lf.itemId]);

  const getItem = (id: string) => items.find(i => i.id === id);
  const getMkt  = (id: string) => markets.find(m => m.id === id)?.name || "Mercado";

  function openLine(idx: number | null = null) {
    setLineError("");
    setLastPurchaseHint("");
    if (idx !== null) {
      const l = form.lines[idx];
      const it = getItem(l.itemId);
      const factor = it ? getDisplayFactor(it) : 1;
      setLf({
        itemId: l.itemId,
        numPkgs: String(l.numPkgs),
        pkgQty: l.pkgQty != null ? String(+(l.pkgQty * factor).toPrecision(10)) : "",
        pricePerPkg: String(l.pricePerPkg),
        discount: l.discountTotal != null ? String(l.discountTotal) : "0",
        brand: l.brand || "", note: l.note || "",
      });
      setEditIdx(idx);
    } else {
      setLf({ itemId: "", numPkgs: "", pkgQty: "", pricePerPkg: "", discount: "0", brand: "", note: "" });
      setEditIdx(null);
    }
    setLineModal(true);
  }

  function saveLine(addNext = false) {
    const it = getItem(lf.itemId);
    if (!it) { setLineError("Selecione o produto."); return; }
    const numPkgs = parseFloat(lf.numPkgs);
    const pricePerPkg = parseFloat(lf.pricePerPkg);
    const discountTotal = parseFloat(lf.discount) || 0;
    if (!Number.isFinite(numPkgs) || numPkgs <= 0) { setLineError("Nº de embalagens precisa ser maior que zero."); return; }
    if (!Number.isFinite(pricePerPkg) || pricePerPkg <= 0) { setLineError("Preço por embalagem precisa ser maior que zero."); return; }
    if (it.type === "bulk" && !(parseFloat(lf.pkgQty) > 0)) { setLineError("Quantidade por embalagem precisa ser maior que zero."); return; }
    if (lf.pkgQty && !(parseFloat(lf.pkgQty) > 0)) { setLineError("Quantidade por embalagem precisa ser maior que zero."); return; }
    if (discountTotal < 0) { setLineError("Desconto não pode ser negativo."); return; }
    if (discountTotal > numPkgs * pricePerPkg) { setLineError(`Desconto (${fmt(discountTotal)}) maior que o total do item (${fmt(numPkgs * pricePerPkg)}).`); return; }
    setLineError("");
    const discountPerPkg = numPkgs > 0 ? discountTotal / numPkgs : 0;
    const pricePerPkgAfterDiscount = pricePerPkg - discountPerPkg;
    const total = numPkgs * pricePerPkg - discountTotal;
    let line: PurchaseLine;
    if (it.type === "bulk") {
      const factor = getDisplayFactor(it);
      const pkgQty = parseFloat(lf.pkgQty) / factor;
      const totalQty = numPkgs * pkgQty;
      const pricePerUnit = pricePerPkgAfterDiscount / pkgQty;
      line = { itemId: lf.itemId, numPkgs, pkgQty, totalQty, pricePerPkg, pricePerPkgAfterDiscount, discountTotal, discountPerPkg, pricePerUnit, total, brand: lf.brand, note: lf.note };
    } else {
      const pkgQty = parseFloat(lf.pkgQty) || it.pkgSize || 1;
      const pricePerInternal = pricePerPkgAfterDiscount / pkgQty;
      line = { itemId: lf.itemId, numPkgs, pkgQty, pricePerPkg, pricePerPkgAfterDiscount, discountTotal, discountPerPkg, pricePerInternal, total, brand: lf.brand, note: lf.note };
    }
    if (editIdx !== null) { const ls = [...form.lines]; ls[editIdx] = line; setForm({ ...form, lines: ls }); }
    else setForm({ ...form, lines: [...form.lines, line] });
    if (addNext && editIdx === null) {
      setLf({ itemId: "", numPkgs: "", pkgQty: "", pricePerPkg: "", discount: "0", brand: "", note: "" });
      setLastPurchaseHint("");
      return;
    }
    setLineModal(false);
  }

  function openNewProductFromSearch(query: string) {
    setProductForm({ name: query, type: "bulk", unit: "kg", displayUnit: "kg", pkgSize: "", pkgUnit: "un", category: categories[0] || "Mercearia", alertDays: "15" });
    setProductModal(true);
  }

  const similarInline = findSimilarItems(productForm.name, items);
  function saveInlineProduct() {
    if (!productForm.name.trim()) return;
    if (productForm.type === "packaged" && !(parseFloat(productForm.pkgSize) > 0)) return;
    if (similarInline.length > 0 && dupConfirmedFor !== productForm.name.trim()) { setDupConfirmedFor(productForm.name.trim()); return; }
    const category = productForm.category || categories[0] || "Mercearia";
    if (category && !categories.includes(category)) setCategories([...categories, category]);
    const scaleOptions = getScaleOptions(productForm.unit);
    const validDisplayUnit = scaleOptions.some(o => o.unit === productForm.displayUnit) ? productForm.displayUnit : productForm.unit;
    const newItem: Item = {
      id: uid(), name: productForm.name.trim(), type: productForm.type as Item["type"], category,
      unit: productForm.type === "bulk" ? productForm.unit : undefined,
      displayUnit: productForm.type === "bulk" ? validDisplayUnit : undefined,
      pkgSize: productForm.type === "packaged" ? parseFloat(productForm.pkgSize) : undefined,
      pkgUnit: productForm.type === "packaged" ? productForm.pkgUnit : undefined,
      alertDays: parseInt(productForm.alertDays) >= 0 ? parseInt(productForm.alertDays) : 15,
    };
    setItems([...items, newItem]);
    setLf({ ...lf, itemId: newItem.id, numPkgs: "", pkgQty: "", pricePerPkg: "", discount: "0" });
    setProductModal(false);
  }

  function removeLine(idx: number) { setForm({ ...form, lines: form.lines.filter((_, i) => i !== idx) }); }

  function savePurchase() {
    if (!form.date || !form.marketId || form.lines.length === 0) return;
    const total = form.lines.reduce((s, l) => s + l.total, 0);
    if (editingPurchase) {
      setPurchases(purchases.map(p => p.id === editingPurchase.id ? { ...p, ...form, total } : p));
      setEditingPurchase(null);
    } else {
      const p: Purchase = { id: uid(), ...form, total };
      setPurchases([...purchases, p]);
      if (onCreatedFromList) onCreatedFromList();
      else onPurchaseSaved?.();
    }
    setImportedEntityIds({ items: [], markets: [], categories: [] });
    clearDraft();
    closePurchaseView();
  }

  function cancelPurchaseForm() {
    clearDraft();
    if (importedEntityIds.items.length) setItems(items.filter(item => !importedEntityIds.items.includes(item.id)));
    if (importedEntityIds.markets.length) setMarkets(markets.filter(market => !importedEntityIds.markets.includes(market.id)));
    if (importedEntityIds.categories.length) setCategories(importedEntityIds.categories);
    setImportedEntityIds({ items: [], markets: [], categories: [] });
    setEditingPurchase(null);
    closePurchaseView();
  }

  function startEdit(p: Purchase) {
    setEditingPurchase(p);
    setForm({ marketId: p.marketId, date: p.date, note: p.note || "", lines: [...p.lines] });
    setView("new");
  }

  function doDelete() {
    if (!deleteTarget) return;
    setPurchases(purchases.filter(p => p.id !== deleteTarget));
    setDeleteTarget(null);
    closePurchaseView();
  }

  function exportSelected() {
    const toExport = purchases.filter(p => selectedIds.has(p.id));
    const itemIds = new Set(toExport.flatMap(p => p.lines.map(l => l.itemId)));
    const marketIds = new Set(toExport.map(p => p.marketId));
    const data = {
      _version: 3, _exportedAt: new Date().toISOString(), _type: "purchases_export",
      purchases: toExport,
      items: items.filter(i => itemIds.has(i.id)),
      markets: markets.filter(m => marketIds.has(m.id)),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `compras-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSelecting(false);
    setSelectedIds(new Set());
  }

  function toggleSelect(id: string) {
    const next = new Set(selectedIds);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelectedIds(next);
  }

  function toggleSelectAll() {
    if (selectedIds.size === filteredPurchases.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(filteredPurchases.map(p => p.id)));
  }

  const normalizeName = normalizeSearchText;

  function applyQuickPeriod(id: typeof quickPeriod) {
    setQuickPeriod(id);
    if (id === "custom") return;
    if (id === "all") { setDateFrom(""); setDateTo(""); return; }
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (id === "month") setDateFrom(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`);
    else {
      const daysAgo = id === "30d" ? 29 : id === "3m" ? 89 : 364;
      const from = new Date(now); from.setDate(now.getDate() - daysAgo);
      setDateFrom(from.toISOString().slice(0, 10));
    }
    setDateTo(today);
  }

  useEffect(() => {
    if (view !== "detail" || !selected || !purchaseSearch.trim()) return;
    const query = normalizeName(purchaseSearch);
    const matchIndex = selected.lines.findIndex(line => {
      const item = getItem(line.itemId);
      return [item?.name || "", item?.category || "", line.brand || "", line.note || ""]
        .some(value => normalizeName(value).includes(query));
    });
    if (matchIndex < 0) return;
    const timer = window.setTimeout(() => {
      const element = lineRefs.current[`${selected.id}:${matchIndex}`];
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [view, selected, purchaseSearch]);

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = event => {
      try {
        const raw = JSON.parse(event.target?.result as string) as Partial<PurchaseImportFile>;
        if (!Array.isArray(raw.purchases) || !Array.isArray(raw.items) || !Array.isArray(raw.markets)) {
          throw new Error("O arquivo precisa conter compras, produtos e mercados.");
        }
        if (!raw.purchases.every(p => p && p.date && Array.isArray(p.lines))) {
          throw new Error("Há compras incompletas no arquivo.");
        }
        setImportedData(raw as PurchaseImportFile);
        setImportedFileName(file.name);
        setImportError("");
      } catch (error) {
        setImportedData(null);
        setImportError(error instanceof Error ? error.message : "Não foi possível ler o arquivo JSON.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function openImportedPurchase(purchase: Purchase) {
    if (!importedData) return;
    const nextItems = [...items];
    const nextMarkets = [...markets];
    const itemIdMap = new Map<string, string>();
    const marketIdMap = new Map<string, string>();
    const createdItemIds: string[] = [];
    const createdMarketIds: string[] = [];

    for (const imported of importedData.items) {
      if (!imported?.id || !imported.name || !imported.type) continue;
      const existing = nextItems.find(item => item.id === imported.id)
        || nextItems.find(item => normalizeName(item.name) === normalizeName(imported.name));
      if (existing) itemIdMap.set(imported.id, existing.id);
      else {
        const type = imported.type === "weight" ? "bulk" : imported.type;
        if (type !== "bulk" && type !== "packaged") continue;
        const created: Item = {
          ...imported,
          id: uid(),
          type,
          unit: type === "bulk" ? imported.unit || "kg" : undefined,
          displayUnit: type === "bulk" ? imported.displayUnit || imported.unit || "kg" : undefined,
          pkgSize: type === "packaged" ? imported.pkgSize || 1 : undefined,
          pkgUnit: type === "packaged" ? imported.pkgUnit || "un" : undefined,
        };
        nextItems.push(created);
        itemIdMap.set(imported.id, created.id);
        createdItemIds.push(created.id);
      }
    }

    for (const imported of importedData.markets) {
      if (!imported?.id || !imported.name) continue;
      const existing = nextMarkets.find(market => market.id === imported.id)
        || nextMarkets.find(market => normalizeName(market.name) === normalizeName(imported.name));
      if (existing) marketIdMap.set(imported.id, existing.id);
      else {
        const created = { ...imported, id: uid() };
        nextMarkets.push(created);
        marketIdMap.set(imported.id, created.id);
        createdMarketIds.push(created.id);
      }
    }

    const marketId = marketIdMap.get(purchase.marketId);
    const lines = purchase.lines.map(line => ({ ...line, itemId: itemIdMap.get(line.itemId) || "" }));
    if (!marketId || lines.some(line => !line.itemId)) {
      setImportError("Esta compra referencia um produto ou mercado que não está presente no arquivo.");
      return;
    }

    const importedCategories = nextItems.map(item => item.category).filter(Boolean);
    const nextCategories = [...categories];
    importedCategories.forEach(category => { if (!nextCategories.includes(category)) nextCategories.push(category); });
    if (nextItems.length !== items.length) setItems(nextItems);
    if (nextMarkets.length !== markets.length) setMarkets(nextMarkets);
    if (nextCategories.length !== categories.length) setCategories(nextCategories);

    setForm({ marketId, date: purchase.date, note: purchase.note || "", lines });
    setEditingPurchase(null);
    setImportedEntityIds({ items: createdItemIds, markets: createdMarketIds, categories: [...categories] });
    setImportedData(null);
    setImportError("");
    setView("new");
  }

  // ── lineDisplay: shows original + post-discount prices clearly ──────────────
  function lineDisplay(l: PurchaseLine) {
    const it = getItem(l.itemId);
    if (!it) return null;
    const hasDiscount = l.discountTotal > 0;
    if (it.type === "bulk") {
      const factor = getDisplayFactor(it);
      const du = getDisplayUnit(it);
      const pkgQtyDisplay = +((l.pkgQty || 0) * factor).toPrecision(10);
      const totalQtyDisplay = +((l.totalQty || 0) * factor).toPrecision(10);
      // Original prices
      const origPricePerDU = l.pricePerPkg / ((l.pkgQty || 1) * factor);
      // After-discount prices
      const afterPricePerPkg = l.pricePerPkgAfterDiscount ?? l.pricePerPkg;
      const afterPricePerDU = afterPricePerPkg / ((l.pkgQty || 1) * factor);
      return {
        main: `${l.numPkgs} emb x ${fmtN(pkgQtyDisplay, 3).replace(/,?0+$/, "")} ${du} = ${fmtN(totalQtyDisplay, 3).replace(/,?0+$/, "")} ${du}`,
        priceOriginal: hasDiscount ? `${fmt(l.pricePerPkg)}/emb (${fmt(origPricePerDU)}/${du})` : null,
        priceFinal: hasDiscount
          ? `${fmt(afterPricePerPkg)}/emb (${fmt(afterPricePerDU)}/${du}) c/ desc`
          : `${fmt(l.pricePerPkg)}/emb ▸ ${fmt(origPricePerDU)}/${du}`,
        discount: hasDiscount ? `Desc: ${fmt(l.discountTotal)} total · ${fmt(l.discountPerPkg)}/emb` : null,
        extra: null,
      };
    }
    // Packaged
    const afterPricePerPkg = l.pricePerPkgAfterDiscount ?? l.pricePerPkg;
    const afterPricePerInternal = afterPricePerPkg / (l.pkgQty || it.pkgSize || 1);
    const unitLabel = it.pkgUnit?.replace(/s$/, "") || "un";
    return {
      main: `${l.numPkgs} emb x ${fmtN(l.pkgQty || it.pkgSize || 1, 3).replace(/,?0+$/, "")} ${unitLabel} · ${fmt(l.pricePerPkg)}/emb`,
      priceOriginal: hasDiscount ? `${fmt(l.pricePerInternal || 0)}/${unitLabel}` : null,
      priceFinal: hasDiscount
        ? `${fmt(afterPricePerPkg)}/emb (${fmt(afterPricePerInternal)}/${unitLabel}) c/ desc`
        : `${fmt(l.pricePerInternal || 0)}/${unitLabel}`,
      discount: hasDiscount ? `Desc: ${fmt(l.discountTotal)} total · ${fmt(l.discountPerPkg)}/emb` : null,
      extra: null,
    };
  }

  const lineItem    = lf.itemId ? getItem(lf.itemId) : null;
  const isBulk      = lineItem?.type === "bulk";
  const du          = lineItem ? getDisplayUnit(lineItem) : "";
  const discountVal = parseFloat(lf.discount) || 0;
  const canPreview  = lf.numPkgs && lf.pricePerPkg && +lf.numPkgs > 0 && +lf.pricePerPkg > 0 && (!isBulk || (lf.pkgQty && +lf.pkgQty > 0));
  const sorted      = [...purchases].sort((a, b) => b.date.localeCompare(a.date));
  const purchaseSearchQuery = normalizeName(purchaseSearch);
  const filteredPurchases = sorted.filter(p =>
    (!dateFrom || p.date >= dateFrom) && (!dateTo || p.date <= dateTo) &&
    (!purchaseSearchQuery || normalizeName(getMkt(p.marketId)).includes(purchaseSearchQuery) ||
      p.date.includes(purchaseSearchQuery) || normalizeName(p.note || "").includes(purchaseSearchQuery) ||
      p.lines.some(line => {
        const item = getItem(line.itemId);
        return [item?.name || "", item?.category || "", line.brand || "", line.note || ""]
          .some(value => normalizeName(value).includes(purchaseSearchQuery));
      }))
  );
  const orderedFilteredPurchases = filteredPurchases;
  const marketLastPurchase = purchases.reduce<Record<string, string>>((acc, p) => {
    if (!acc[p.marketId] || p.date > acc[p.marketId]) acc[p.marketId] = p.date;
    return acc;
  }, {});
  const marketsByRecent = [...markets].sort((a, b) => {
    const dateA = marketLastPurchase[a.id] || "";
    const dateB = marketLastPurchase[b.id] || "";
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return a.name.localeCompare(b.name);
  });

  // ── Detail view ───────────────────────────────────────────────────────────
  if (view === "detail" && selected) {
    const p = selected;
    const mkt = markets.find(m => m.id === p.marketId);
    const detailQuery = normalizeName(purchaseSearch);
    const detailLines = p.lines.map((line, index) => ({ line, index, item: getItem(line.itemId) }))
      .filter(({ line, item }) => item && (!filterCat || (item.category || "Sem categoria") === filterCat) && (!detailQuery || [item.name, item.category || "", line.brand || "", line.note || ""].some(value => normalizeName(value).includes(detailQuery))))
      .sort((a, b) => {
        if (detailSort === "alphabetical") return (a.item?.name || "").localeCompare(b.item?.name || "", "pt-BR");
        if (detailSort === "category") return (a.item?.category || "Sem categoria").localeCompare(b.item?.category || "Sem categoria", "pt-BR") || (a.item?.name || "").localeCompare(b.item?.name || "", "pt-BR");
        return a.index - b.index;
      });
    const detailCategories = [...new Set(p.lines.map(line => getItem(line.itemId)?.category || "Sem categoria"))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return (
      <div className="space-y-4 animate-slide-in-right">
        <div className="flex items-center gap-3">
          <button onClick={closePurchaseView} className={`${isDark ? "text-slate-500 hover:text-slate-200" : "text-slate-400 hover:text-slate-700"} p-1`}><Icon name="back" size={20} /></button>
          <div className="flex-1">
            <h2 className={`text-base font-black ${isDark ? "text-slate-100" : "text-slate-900"}`}>{mkt?.name || "Mercado"}</h2>
            <p className="text-xs text-slate-500">{new Date(p.date + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}</p>
          </div>
          <button onClick={() => startEdit(p)} className={`p-2 ${isDark ? "text-slate-600 hover:text-blue-400" : "text-slate-400 hover:text-blue-500"}`}><Icon name="edit" size={16} /></button>
          <button onClick={() => setDeleteTarget(p.id)} className={`p-2 ${isDark ? "text-slate-600 hover:text-red-400" : "text-slate-400 hover:text-red-500"}`}><Icon name="trash" size={16} /></button>
        </div>
        <div className="space-y-2">
          <div className="relative">
            <input value={purchaseSearch} onChange={e => setPurchaseSearch(e.target.value)} placeholder="Buscar produto, descrição ou marca..."
              className={`w-full ${isDark ? "bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-700" : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"} border rounded-xl pl-9 pr-9 py-2.5 text-sm focus:outline-none focus:border-teal-500`} />
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"><Icon name="search" size={13} /></span>
            {purchaseSearch && <button onClick={() => setPurchaseSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500"><Icon name="x" size={12} /></button>}
          </div>
          <CategoryPills categories={detailCategories} active={filterCat} onChange={setFilterCat} isDark={isDark} />
          <div className={`flex gap-1.5 p-1 rounded-xl ${isDark ? "bg-slate-900" : "bg-slate-100"}`}>
            {([{ id: "registered", label: "Sequência" }, { id: "alphabetical", label: "A–Z" }, { id: "category", label: "Categoria" }] as const).map(opt => <button key={opt.id} onClick={() => setDetailSort(opt.id)} className={`flex-1 py-1.5 text-[10px] font-black rounded-lg transition-all ${detailSort === opt.id ? "bg-teal-500 text-white" : isDark ? "text-slate-500 hover:text-slate-300" : "text-slate-500 hover:text-slate-700"}`}>{opt.label}</button>)}
          </div>
        </div>
        {p.note && (
          <div className={`px-3 py-2.5 rounded-xl text-xs italic ${isDark ? "bg-slate-900 text-slate-400 border border-slate-800" : "bg-slate-50 text-slate-500 border border-slate-200"}`}>
            {p.note}
          </div>
        )}
        <div className="space-y-2">
          {detailLines.map(({ line: l, index: i, item: it }, rowIndex) => {
            if (!it) return null;
            const d = lineDisplay(l);
            const isMatch = Boolean(detailQuery && [it.name, it.category || "", l.brand || "", l.note || ""].some(value => normalizeName(value).includes(detailQuery)));
            return (
              <div key={i}>
              {detailSort === "category" && (rowIndex === 0 || detailLines[rowIndex - 1].item?.category !== it.category) && <p className="text-[10px] font-black text-slate-600 uppercase tracking-widest mb-2 px-1 mt-3">{it.category || "Sem categoria"}</p>}
              <div ref={el => { lineRefs.current[`${p.id}:${i}`] = el; }} onClick={() => setExpandedItemId(expandedItemId === l.itemId ? null : l.itemId)} className={`${isMatch || expandedItemId === l.itemId ? "ring-2 ring-teal-500" : ""} ${isDark ? "bg-slate-900 border-slate-800" : "bg-slate-50 border-slate-200"} border rounded-2xl p-4 scroll-mt-24 cursor-pointer`}>
                <div className="flex justify-between items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <p className={`${isDark ? "text-slate-100" : "text-slate-900"} text-sm font-semibold`}>{it.name}</p>
                    {l.brand && <p className="text-xs text-slate-500 mt-0.5">Marca: {l.brand}</p>}
                    {l.note && <p className="text-xs text-slate-500 mt-0.5">{l.note}</p>}
                    <p className="text-xs text-slate-500 mt-1">{d?.main}</p>
                    {d?.priceOriginal && (
                      <p className="text-xs text-slate-500 line-through mt-0.5">{d.priceOriginal}</p>
                    )}
                    {d?.priceFinal && (
                      <p className={`text-xs mt-0.5 font-semibold ${d.discount ? "text-teal-400" : "text-teal-500"}`}>{d.priceFinal}</p>
                    )}
                    {d?.discount && (
                      <p className="text-xs text-amber-400 mt-0.5 flex items-center gap-1">
                        <Icon name="tag" size={10} />{d.discount}
                      </p>
                    )}
                    <p className="text-[10px] text-teal-500 mt-1">{expandedItemId === l.itemId ? "Ocultar histórico" : "Ver histórico do produto"}</p>
                  </div>
                  <p className="text-teal-400 font-black text-sm flex-shrink-0">{fmt(l.total)}</p>
                </div>
                {expandedItemId === l.itemId && (() => {
                  const itemHistory = purchases.flatMap(purchase => purchase.lines.filter(entry => entry.itemId === l.itemId).map(entry => ({ purchase, line: entry }))).sort((a, b) => b.purchase.date.localeCompare(a.purchase.date));
                  const historyStats = calcStats(l.itemId, items, purchases, []);
                  const factor = getDisplayFactor(it);
                  const unit = getDisplayUnit(it);
                  const priceHistoryChart = historyStats?.entries.map(entry => ({
                    label: new Date(`${entry.date}T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }),
                    value: it.type === "bulk" ? (entry.pricePerUnit || 0) / factor : (entry.pricePerPkgAfterDiscount ?? entry.pricePerPkg ?? 0),
                    date: entry.date,
                    market: getMkt(entry.market),
                    qty: entry.numPkgs ? `${entry.numPkgs} emb.` : undefined,
                    discount: entry.discountTotal ? `Desc: ${fmt(entry.discountTotal)}` : undefined,
                  })) || [];
                  return <div className={`mt-3 pt-3 border-t ${isDark ? "border-slate-800" : "border-slate-200"}`} onClick={e => e.stopPropagation()}>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Resumo desta compra · {getMkt(p.marketId)}</p>
                    <p className="text-xs text-slate-500 mb-3">{new Date(`${p.date}T12:00:00`).toLocaleDateString("pt-BR")} · {fmt(l.total)} · {l.numPkgs} emb.{l.brand ? ` · ${l.brand}` : ""}</p>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-2">Histórico de preços · mínimo, médio e máximo</p>
                    {historyStats && <PriceHistorySummary item={it} stats={historyStats} isDark={isDark} />}
                    {priceHistoryChart.length >= 2 ? <div className="mt-3"><LineChart data={priceHistoryChart} formatValue={fmt} unit={it.type === "bulk" ? `R$/${unit}` : "R$/emb"} /></div> : <p className="text-xs text-slate-500 mt-2">Registre outra compra deste produto para ver a evolução dos preços.</p>}
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mt-3 mb-2">Compras do produto por mercado</p>
                    <div className="space-y-2">{itemHistory.slice(0, 3).map(({ purchase, line }, historyIndex) => <div key={`${purchase.id}-${historyIndex}`} className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 ${isDark ? "bg-slate-950" : "bg-white"}`}><div><p className={`text-xs font-bold ${isDark ? "text-slate-300" : "text-slate-700"}`}>{getMkt(purchase.marketId)}</p><p className="text-[10px] text-slate-500">{new Date(`${purchase.date}T12:00:00`).toLocaleDateString("pt-BR")}{line.brand ? ` · ${line.brand}` : ""} · {line.numPkgs} emb.</p></div><span className="text-xs font-black text-teal-400">{fmt(line.total)}</span></div>)}</div>
                  </div>;
                })()}
              </div>
              </div>
            );
          })}
        </div>
        <div className={`${isDark ? "bg-slate-900 border-slate-800" : "bg-slate-50 border-slate-200"} border rounded-2xl p-4 flex justify-between items-center`}>
          <span className="text-slate-500 text-sm">{p.lines.length} {p.lines.length === 1 ? "item" : "itens"}</span>
          <span className="text-teal-400 font-black text-lg">{fmt(p.total)}</span>
        </div>
        {deleteTarget && (
          <ConfirmModal title="Remover Compra" message="Remover esta compra? O estoque será ajustado automaticamente." confirmLabel="Remover" onConfirm={doDelete} onCancel={() => setDeleteTarget(null)} />
        )}
      </div>
    );
  }

  // ── New / Edit view ───────────────────────────────────────────────────────
  if (view === "new") {
    const total = form.lines.reduce((s, l) => s + l.total, 0);
    const productScaleOptions = getScaleOptions(productForm.unit);
    const productHasScales = productScaleOptions.length > 1;

    return (
      <div className="space-y-4 pb-40">
        <div className="flex items-center gap-3">
          <button onClick={cancelPurchaseForm}
            className={`${isDark ? "text-slate-500 hover:text-slate-200" : "text-slate-400 hover:text-slate-700"} p-1`}>
            <Icon name="back" size={20} />
          </button>
          <div className="flex-1">
            <h2 className={`text-base font-black ${isDark ? "text-slate-100" : "text-slate-900"}`}>
              {editingPurchase ? "Editar Compra" : "Nova Compra"}
            </h2>
            {form.lines.length > 0 && (
              <p className={`text-xs mt-0.5 ${isDark ? "text-slate-500" : "text-slate-400"}`}>
                {form.lines.length} {form.lines.length === 1 ? "item" : "itens"} · <span className="text-teal-400 font-bold">{fmt(total)}</span>
              </p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <MarketSearch label="Mercado" value={form.marketId} onChange={v => setForm({ ...form, marketId: v })} markets={marketsByRecent} required />
          <Inp label="Data" type="date" value={form.date} onChange={v => setForm({ ...form, date: v })} />
        </div>

        <Inp label="Observação (opcional)" value={form.note} onChange={v => setForm({ ...form, note: v })} placeholder="Ex: Compra de fim de mês..." />

        {draftRestored && !editingPurchase && (
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-xs bg-blue-500/10 text-blue-400">
            <span>Rascunho restaurado automaticamente.</span>
            <button onClick={() => { clearDraft(); setForm({ marketId: markets[0]?.id || "", date: new Date().toISOString().slice(0, 10), note: "", lines: [] }); }} className="font-bold underline">Descartar</button>
          </div>
        )}

        <div className={`${isDark ? "bg-slate-900 border-slate-800" : "bg-slate-50 border-slate-200"} border rounded-2xl p-4 space-y-2`}>
          <MoneyInp label="Total da nota (opcional, para conferir)" value={receiptTotal} onChange={setReceiptTotal} placeholder="0,00" />
          {receiptTotal && safeNum(receiptTotal) > 0 && (() => {
            const diff = safeNum(receiptTotal) - total;
            const ok = Math.abs(diff) < 0.005;
            return <p className={`text-xs font-semibold ${ok ? "text-teal-400" : "text-amber-400"}`}>
              {ok ? "Bateu com a nota ✓" : diff > 0
                ? `Faltam ${fmt(diff)} para bater com a nota (itens pulados ou não lançados).`
                : `Itens lançados passam a nota em ${fmt(-diff)}.`}
            </p>;
          })()}
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Revisão dos itens</p>
            <span className={`text-[10px] font-bold ${isDark ? "text-slate-600" : "text-slate-400"}`}>{form.lines.length} adicionados</span>
          </div>

          {form.lines.length === 0 ? (
            <div onClick={() => openLine()}
              className={`border-2 border-dashed rounded-2xl py-10 text-center cursor-pointer transition-colors ${isDark ? "border-slate-800 hover:border-teal-500/40" : "border-slate-200 hover:border-teal-400/50"}`}>
              <p className={`text-sm font-semibold ${isDark ? "text-slate-500" : "text-slate-400"}`}>Toque para adicionar o primeiro item</p>
              <p className={`text-xs mt-1 ${isDark ? "text-slate-700" : "text-slate-300"}`}>Cadastre produtos na hora se necessário</p>
            </div>
          ) : (
            <div className="space-y-2">
              {form.lines.map((l, i) => {
                const it = getItem(l.itemId); if (!it) return null;
                const d = lineDisplay(l);
                return (
                  <Card key={i} className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <p className={`${isDark ? "text-slate-100" : "text-slate-900"} text-sm font-semibold`}>{it.name}</p>
                      {l.brand && <p className="text-xs text-slate-600">{l.brand}</p>}
                      <p className="text-xs text-slate-500 mt-1">{d?.main}</p>
                      {d?.priceOriginal && <p className="text-xs text-slate-500 line-through mt-0.5">{d.priceOriginal}</p>}
                      {d?.priceFinal && <p className={`text-xs mt-0.5 font-semibold ${d.discount ? "text-teal-400" : "text-teal-500"}`}>{d.priceFinal}</p>}
                      {d?.discount && <p className="text-xs text-amber-400 flex items-center gap-1 mt-0.5"><Icon name="tag" size={10} />{d.discount}</p>}
                      <p className="text-xs text-teal-400 font-bold mt-0.5">{fmt(l.total)}</p>
                    </div>
                    <div className="flex gap-0.5 flex-shrink-0">
                      <button type="button" title={`Editar ${it.name}`} aria-label={`Editar ${it.name}`} onClick={() => openLine(i)} className={`min-h-10 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-bold ${isDark ? "text-blue-400 bg-blue-500/10 hover:bg-blue-500/20" : "text-blue-600 bg-blue-50 hover:bg-blue-100"}`}><Icon name="edit" size={14} />Editar</button>
                      <button type="button" title={`Remover ${it.name}`} aria-label={`Remover ${it.name}`} onClick={() => removeLine(i)} className={`min-h-10 w-10 rounded-xl inline-flex items-center justify-center ${isDark ? "text-red-400 bg-red-500/10 hover:bg-red-500/20" : "text-red-500 bg-red-50 hover:bg-red-100"}`}><Icon name="trash" size={15} /></button>
                    </div>
                  </Card>
                );
              })}
              <div className={`flex justify-between items-center px-4 py-3 rounded-2xl ${isDark ? "bg-slate-900 border border-slate-800" : "bg-slate-50 border border-slate-200"}`}>
                <span className={`text-sm ${isDark ? "text-slate-400" : "text-slate-500"}`}>{form.lines.length} {form.lines.length === 1 ? "item" : "itens"}</span>
                <span className="text-teal-400 font-black text-lg">{fmt(total)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Save bar */}
        <div className={`sticky bottom-0 z-10 -mx-4 px-4 py-3 ${isDark ? "bg-slate-950/95" : "bg-slate-50/95"} backdrop-blur-xl border-t ${isDark ? "border-white/5" : "border-black/6"}`}>
          <div className="flex items-center justify-between gap-2 mb-2 px-1">
            <div className="min-w-0">
              <p className={`text-[10px] truncate ${isDark ? "text-slate-500" : "text-slate-500"}`}>{form.marketId ? getMkt(form.marketId) : "Selecione o mercado"} · {form.date ? new Date(`${form.date}T12:00:00`).toLocaleDateString("pt-BR") : "Defina a data"}</p>
              <p className={`text-xs ${isDark ? "text-slate-400" : "text-slate-500"}`}>{form.lines.length} {form.lines.length === 1 ? "item" : "itens"}</p>
            </div>
            <span className="text-teal-400 font-black whitespace-nowrap">Total {fmt(total)}</span>
          </div>
          <div className="flex gap-3">
            <Btn onClick={cancelPurchaseForm} variant="secondary" className="flex-1">Cancelar</Btn>
            <Btn onClick={savePurchase} disabled={form.lines.length === 0 || !form.date || !form.marketId} className="flex-1">
              {editingPurchase ? "Atualizar" : "Salvar compra"}
            </Btn>
          </div>
        </div>

        {/* FAB */}
        <button onClick={() => openLine()}
          className={`fixed bottom-24 right-5 z-30 w-14 h-14 rounded-2xl bg-teal-500 text-white shadow-2xl shadow-teal-500/40 flex items-center justify-center active:scale-90 transition-all press-scale border-4 fab-pulse ${isDark ? "border-slate-950" : "border-white"}`}
          aria-label="Adicionar item">
          <Icon name="plus" size={24} />
        </button>

        {/* Line modal */}
        {lineModal && (
          <Modal title={editIdx !== null ? "Editar Item" : "Adicionar Item"} onClose={() => setLineModal(false)}>
            <div className="space-y-3">
              <ProductSearch
                label="Produto" value={lf.itemId}
                onChange={v => {
                  const last = [...purchases].sort((a, b) => b.date.localeCompare(a.date))
                    .flatMap(p => p.lines.filter(l => l.itemId === v).map(l => ({ p, l })))[0];
                  setLastPurchaseHint(last ? `Última compra: ${new Date(last.p.date + "T12:00:00").toLocaleDateString("pt-BR")} · ${fmt(last.l.pricePerPkg)}/emb${last.l.brand ? ` · ${last.l.brand}` : ""} (sugestão preenchida, pode editar)` : "");
                  setLf(prev => ({
                    ...prev, itemId: v,
                    numPkgs: prev.itemId === v ? prev.numPkgs : "",
                    pkgQty: prev.itemId === v ? prev.pkgQty : "",
                    pricePerPkg: prev.pricePerPkg || (last ? String(last.l.pricePerPkg) : ""),
                    discount: prev.itemId === v ? prev.discount : "0",
                    brand: prev.brand || last?.l.brand || "",
                  }));
                }}
                items={items} purchases={purchases} onCreateMissing={openNewProductFromSearch} required autoFocus
              />
              {lastPurchaseHint && <p className="text-[11px] text-teal-500">{lastPurchaseHint}</p>}
              {lineItem && (
                <>
                  <div className={`flex gap-2 items-start px-3 py-2.5 rounded-xl text-xs ${isBulk ? "bg-teal-500/10 text-teal-400" : "bg-amber-500/10 text-amber-400"}`}>
                    <span className="flex-shrink-0 mt-0.5"><Icon name={isBulk ? "scale" : "box"} size={13} /></span>
                    <span>{isBulk ? `Granel — informe embalagens, ${du} por emb. e preço/emb.` : `Emb. fixa de ${fmtPkgSize(lineItem.pkgSize, lineItem.pkgUnit)} — informe qtd. e preço`}</span>
                  </div>
                  <Inp inputRef={numPkgsRef} label="Nº de embalagens" type="number" value={lf.numPkgs} onChange={v => setLf({ ...lf, numPkgs: v })} placeholder="Ex: 2" min="0.001" step="1" required
                    onEnter={() => { if (isBulk && pkgQtyRef.current) pkgQtyRef.current.focus(); else if (priceRef.current) priceRef.current.focus(); }} />
                  {isBulk && <Inp inputRef={pkgQtyRef} label={`Qtd. de ${du} por emb.`} type="number" value={lf.pkgQty} onChange={v => setLf({ ...lf, pkgQty: v })} placeholder="Ex: 500" min="0.001" step="0.001" required
                    onEnter={() => { if (priceRef.current) priceRef.current.focus(); }} />}
                  <MoneyInp inputRef={priceRef} label="Preço por emb. (R$)" value={lf.pricePerPkg} onChange={v => setLf({ ...lf, pricePerPkg: v })} placeholder="0,00" required
                    onEnter={() => { if (discountRef.current) discountRef.current.focus(); }} />
                  <MoneyInp inputRef={discountRef} label="Desconto total no item (R$)" value={lf.discount} onChange={v => setLf({ ...lf, discount: v })} placeholder="0,00 (opcional)"
                    onEnter={() => { if (brandRef.current) brandRef.current.focus(); }} />
                  {canPreview && (
                    <div className={`${isDark ? "bg-slate-900 border-slate-800" : "bg-slate-50 border-slate-200"} border rounded-xl px-4 py-3 space-y-1.5`}>
                      <p className="text-[10px] font-bold text-slate-600 uppercase tracking-widest mb-2">Resumo</p>
                      {isBulk && (
                        <>
                          <div className="flex justify-between text-xs"><span className="text-slate-500">Total em {du}</span><span className={`${isDark ? "text-slate-300" : "text-slate-700"} font-semibold`}>{fmtN(+lf.numPkgs * +lf.pkgQty, 3).replace(/,?0+$/, "")} {du}</span></div>
                          <div className="flex justify-between text-xs"><span className="text-slate-500">Preço/{du} original</span><span className={`${isDark ? "text-slate-300" : "text-slate-700"} font-semibold`}>{fmt(+lf.pricePerPkg / +lf.pkgQty)}</span></div>
                        </>
                      )}
                      {!isBulk && lineItem.pkgSize && (
                        <div className="flex justify-between text-xs"><span className="text-slate-500">Preço/{lineItem.pkgUnit?.replace(/s$/, "")} original</span><span className={`${isDark ? "text-slate-300" : "text-slate-700"} font-semibold`}>{fmt(+lf.pricePerPkg / lineItem.pkgSize)}</span></div>
                      )}
                      {discountVal > 0 && (
                        <div className={`${isDark ? "border-t border-slate-800" : "border-t border-slate-200"} pt-1.5 mt-1 space-y-1`}>
                          <div className="flex justify-between text-xs"><span className="text-amber-400 flex items-center gap-1"><Icon name="tag" size={10} />Desconto total</span><span className="text-amber-400 font-bold">- {fmt(discountVal)}</span></div>
                          <div className="flex justify-between text-xs"><span className="text-slate-500">Preço/emb c/ desconto</span><span className="text-green-400 font-bold">{fmt(+lf.pricePerPkg - discountVal / +lf.numPkgs)}</span></div>
                          {isBulk && (
                            <div className="flex justify-between text-xs"><span className="text-slate-500">Preço/{du} c/ desconto</span><span className="text-teal-400 font-bold">{fmt((+lf.pricePerPkg - discountVal / +lf.numPkgs) / +lf.pkgQty)}</span></div>
                          )}
                          {!isBulk && lineItem.pkgSize && (
                            <div className="flex justify-between text-xs"><span className="text-slate-500">Preço/{lineItem.pkgUnit?.replace(/s$/, "")} c/ desconto</span><span className="text-teal-400 font-bold">{fmt((+lf.pricePerPkg - discountVal / +lf.numPkgs) / lineItem.pkgSize)}</span></div>
                          )}
                        </div>
                      )}
                      <div className={`flex justify-between text-xs ${isDark ? "border-t border-slate-800" : "border-t border-slate-200"} pt-1.5 mt-1`}><span className="text-slate-500">Total a pagar</span><span className="text-teal-400 font-black">{fmt(+lf.numPkgs * +lf.pricePerPkg - discountVal)}</span></div>
                    </div>
                  )}
                  <Inp inputRef={brandRef} label="Marca (opcional)" value={lf.brand} onChange={v => setLf({ ...lf, brand: v })} placeholder="Ex: Camil, Yoki..."
                    onEnter={() => { if (noteRef.current) noteRef.current.focus(); }} />
                  <Inp inputRef={noteRef} label="Observações (opcional)" value={lf.note} onChange={v => setLf({ ...lf, note: v })} placeholder="Anotação livre..." onEnter={() => saveLine(true)} />
                  <p className="hidden md:block text-[10px] text-slate-500 text-center">↑ ↓ selecionam · Enter avança/confirma e abre o próximo item · Esc fecha</p>
                </>
              )}
              {lineError && <div className="px-3 py-2.5 rounded-xl text-xs bg-red-500/10 text-red-400">{lineError}</div>}
              <div className="flex gap-3 pt-1">
                <Btn onClick={() => setLineModal(false)} variant="secondary" className="flex-1">Cancelar</Btn>
                <Btn onClick={() => saveLine()} disabled={!lf.itemId} className="flex-1">Confirmar</Btn>
              </div>
            </div>
          </Modal>
        )}

        {/* New product inline modal */}
        {productModal && (
          <Modal title="Cadastrar Produto" onClose={() => setProductModal(false)}>
            <div className="space-y-4">
              <Inp inputRef={productNameRef} label="Nome do produto" value={productForm.name} onChange={v => setProductForm({ ...productForm, name: v })} placeholder="Ex: Feijão Carioca..." required
                onEnter={() => { if (productForm.type === "packaged" && productPkgSizeRef.current) productPkgSizeRef.current.focus(); else saveInlineProduct(); }} />
              <Sel label="Categoria" value={productForm.category} onChange={v => setProductForm({ ...productForm, category: v })} options={categories.map(c => ({ value: c, label: c }))} placeholder="Selecionar..." />
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">Tipo <span className="text-red-400">*</span></p>
                <div className="grid grid-cols-2 gap-2">
                  {[{ val: "bulk", icon: "scale", label: "Granel", sub: "Peso, litro, metro" }, { val: "packaged", icon: "box", label: "Emb. fixa", sub: "Pacote fechado" }].map(opt => (
                    <button key={opt.val} onClick={() => setProductForm({ ...productForm, type: opt.val })}
                      className={`flex flex-col gap-1.5 p-3 rounded-xl border-2 text-left transition-all ${productForm.type === opt.val ? "border-teal-500 bg-teal-500/10" : isDark ? "border-slate-700 bg-slate-900" : "border-slate-300 bg-white"}`}>
                      <div className={productForm.type === opt.val ? "text-teal-400" : "text-slate-600"}><Icon name={opt.icon} size={18} /></div>
                      <p className={`text-xs font-bold ${productForm.type === opt.val ? "text-teal-300" : isDark ? "text-slate-400" : "text-slate-600"}`}>{opt.label}</p>
                      <p className="text-[10px] text-slate-600 leading-tight">{opt.sub}</p>
                    </button>
                  ))}
                </div>
              </div>
              {productForm.type === "bulk" && (
                <>
                  <Sel label="Unidade de medida" value={productForm.unit} onChange={v => setProductForm({ ...productForm, unit: v, displayUnit: v })} options={BULK_UNITS.map(u => ({ value: u, label: u }))} required />
                  {productHasScales && (
                    <div className={`flex gap-2 ${isDark ? "bg-slate-900" : "bg-slate-100"} rounded-xl p-1`}>
                      {productScaleOptions.map(opt => (
                        <button key={opt.unit} onClick={() => setProductForm({ ...productForm, displayUnit: opt.unit })}
                          className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition-all ${productForm.displayUnit === opt.unit ? "bg-teal-500 text-white shadow" : isDark ? "text-slate-500" : "text-slate-500"}`}>
                          {opt.unit}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              {productForm.type === "packaged" && (
                <div className="grid grid-cols-2 gap-3">
                  <Inp inputRef={productPkgSizeRef} label="Qtd. na embalagem" type="number" value={productForm.pkgSize} onChange={v => setProductForm({ ...productForm, pkgSize: v })} placeholder="Ex: 80" min="0.001" step="0.001" required onEnter={saveInlineProduct} />
                  <Sel label="Unidade interna" value={productForm.pkgUnit} onChange={v => setProductForm({ ...productForm, pkgUnit: v })} options={PKG_UNITS.map(u => ({ value: u, label: u }))} required />
                </div>
              )}
              {similarInline.length > 0 && (
                <div className="px-3 py-2.5 rounded-xl text-xs bg-amber-500/10 text-amber-400">
                  Já existe produto parecido: {similarInline.map(i => i.name).join(", ")}. Toque em salvar de novo se for outro produto mesmo.
                </div>
              )}
              <div className="flex gap-3 pt-1">
                <Btn onClick={() => setProductModal(false)} variant="secondary" className="flex-1">Cancelar</Btn>
                <Btn onClick={saveInlineProduct} disabled={!productForm.name.trim() || (productForm.type === "packaged" && !productForm.pkgSize)} className="flex-1">{similarInline.length > 0 && dupConfirmedFor === productForm.name.trim() ? "Salvar mesmo assim" : "Salvar e selecionar"}</Btn>
              </div>
            </div>
          </Modal>
        )}
      </div>
    );
  }

  // ── Import view ───────────────────────────────────────────────────────────
  if (view === "import") {
    return (
      <div className="space-y-4 animate-slide-in-right">
        <div className="flex items-center gap-3">
          <button onClick={() => { setImportedData(null); setImportError(""); closePurchaseView(); }}
            className={`${isDark ? "text-slate-500 hover:text-slate-200" : "text-slate-400 hover:text-slate-700"} p-1`}>
            <Icon name="back" size={20} />
          </button>
          <div>
            <h2 className={`text-base font-black ${isDark ? "text-slate-100" : "text-slate-900"}`}>Importar compras</h2>
            <p className="text-xs text-slate-500 mt-0.5">Selecione um JSON exportado ou gerado pela IA.</p>
          </div>
        </div>

        <input ref={importFileRef} type="file" accept=".json,application/json" onChange={handleImportFile} className="hidden" />
        <Card>
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-500/15 text-teal-400 flex items-center justify-center flex-shrink-0"><Icon name="upload" size={18} /></div>
            <div className="min-w-0 flex-1">
              <p className={`${isDark ? "text-slate-100" : "text-slate-900"} font-bold text-sm`}>Arquivo de compras</p>
              <p className="text-slate-500 text-xs mt-0.5 truncate">{importedFileName || "Nenhum arquivo selecionado"}</p>
            </div>
            <Btn onClick={() => importFileRef.current?.click()} variant="outline" size="sm">Selecionar</Btn>
          </div>
        </Card>

        {importError && <InfoBox color="amber">{importError}</InfoBox>}

        {importedData && (
          <div className="space-y-2">
            <p className="text-xs font-black uppercase tracking-widest text-slate-500">Compras encontradas ({importedData.purchases.length})</p>
            <InfoBox color="blue">Escolha uma compra para revisar. Nada será lançado no estoque até você salvar a compra.</InfoBox>
            {importedData.purchases.map((purchase, index) => {
              const marketName = importedData.markets.find(market => market.id === purchase.marketId)?.name || "Mercado não identificado";
              const total = Number.isFinite(purchase.total) ? purchase.total : purchase.lines.reduce((sum, line) => sum + (Number(line.total) || 0), 0);
              return (
                <Card key={`${purchase.id || "purchase"}-${index}`} onClick={() => openImportedPurchase(purchase)}>
                  <div className="flex justify-between items-center gap-3">
                    <div>
                      <p className={`${isDark ? "text-slate-100" : "text-slate-900"} font-bold text-sm`}>{marketName}</p>
                      <p className="text-slate-500 text-xs mt-0.5">{purchase.date} · {purchase.lines.length} {purchase.lines.length === 1 ? "item" : "itens"}</p>
                    </div>
                    <div className="flex items-center gap-2 text-teal-400">
                      <span className="font-black">{fmt(total)}</span><Icon name="chevron" size={15} />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── List view ─────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-2">
          <Btn onClick={() => { setImportError(""); setView("import"); }} variant="outline" size="sm">
            <Icon name="upload" size={13} />Importar
          </Btn>
          {sorted.length > 0 && (
            <Btn onClick={() => { setSelecting(!selecting); setSelectedIds(new Set()); }} variant={selecting ? "success" : "outline"} size="sm">
              <Icon name="download" size={13} />{selecting ? "Cancelar" : "Exportar"}
            </Btn>
          )}
          {selecting && selectedIds.size > 0 && (
            <Btn onClick={exportSelected} size="sm"><Icon name="download" size={13} />Baixar ({selectedIds.size})</Btn>
          )}
        </div>
        <Btn onClick={() => { setForm({ marketId: markets[0]?.id || "", date: new Date().toISOString().slice(0, 10), note: "", lines: [] }); setEditingPurchase(null); setView("new"); }} disabled={markets.length === 0}>
          <Icon name="plus" size={15} />Nova Compra
        </Btn>
      </div>

      {selecting && sorted.length > 0 && (
        <div className={`flex items-center justify-between px-3 py-2 ${isDark ? "bg-slate-900 border-slate-800" : "bg-slate-50 border-slate-200"} border rounded-xl`}>
          <p className="text-xs text-slate-500">{selectedIds.size} de {filteredPurchases.length} selecionadas</p>
          <button onClick={toggleSelectAll} className="text-xs text-teal-400 font-bold hover:text-teal-300">
            {selectedIds.size === filteredPurchases.length ? "Desmarcar todas" : "Selecionar todas"}
          </button>
        </div>
      )}

      {markets.length === 0 && <InfoBox>Cadastre ao menos um mercado antes de registrar uma compra.</InfoBox>}

      {sorted.length > 0 && (
        <div className="relative">
          <input
            value={purchaseSearch}
            onChange={e => setPurchaseSearch(e.target.value)}
            placeholder="Buscar por mercado, data, produto..."
            className={`w-full ${isDark ? "bg-slate-900 border-slate-700 text-slate-100 placeholder-slate-700" : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"} border rounded-xl pl-9 pr-9 py-2.5 text-sm focus:outline-none focus:border-teal-500 transition-all`}
          />
          <span className={`absolute left-3 top-1/2 -translate-y-1/2 ${isDark ? "text-slate-700" : "text-slate-400"}`}>
            <Icon name="search" size={13} />
          </span>
          {purchaseSearch && (
            <button onClick={() => setPurchaseSearch("")}
              className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg ${isDark ? "text-slate-600 hover:text-slate-300 hover:bg-white/5" : "text-slate-400 hover:text-slate-700 hover:bg-black/5"}`}>
              <Icon name="x" size={12} />
            </button>
          )}
        </div>
      )}

      {sorted.length > 0 && (
        <div className="space-y-2">
          <div className="flex gap-1.5 flex-wrap">
            {([{ id: "all", label: "Tudo" }, { id: "month", label: "Mês atual" }, { id: "30d", label: "Últimos 30 dias" }, { id: "3m", label: "Últimos 3 meses" }, { id: "1y", label: "Último ano" }] as const).map(opt => (
              <button key={opt.id} onClick={() => applyQuickPeriod(opt.id)} className={`px-3 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all ${quickPeriod === opt.id ? "bg-teal-500 text-white" : isDark ? "bg-slate-900 text-slate-400 hover:text-slate-200" : "bg-slate-100 text-slate-600 hover:text-slate-800"}`}>{opt.label}</button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" aria-label="Data inicial" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setQuickPeriod("custom"); }} className={`border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-teal-500 ${isDark ? "bg-slate-900 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"}`} />
            <span className="text-xs text-slate-500">até</span>
            <input type="date" aria-label="Data final" value={dateTo} onChange={e => { setDateTo(e.target.value); setQuickPeriod("custom"); }} className={`border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-teal-500 ${isDark ? "bg-slate-900 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"}`} />
          </div>
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="flex flex-col items-center text-center py-12 gap-4 px-4">
          <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${isDark ? "bg-slate-800" : "bg-slate-100"}`}>
            <Icon name="cart" size={24} />
          </div>
          <div className="space-y-1">
            <p className={`font-black text-sm ${isDark ? "text-slate-200" : "text-slate-800"}`}>Nenhuma compra registrada</p>
            <p className={`text-xs ${isDark ? "text-slate-500" : "text-slate-400"}`}>Registre suas compras para acompanhar consumo e preços ao longo do tempo.</p>
          </div>
          <button onClick={() => { setForm({ marketId: markets[0]?.id || "", date: new Date().toISOString().slice(0, 10), note: "", lines: [] }); setEditingPurchase(null); setView("new"); }}
            disabled={markets.length === 0}
            className="px-5 py-2.5 rounded-xl bg-teal-500 text-white text-xs font-black shadow-lg shadow-teal-500/25 active:scale-95 transition-transform disabled:opacity-40">
            Registrar primeira compra
          </button>
        </div>
      ) : filteredPurchases.length === 0 ? (
        <Empty icon="cart" title="Nenhuma compra encontrada" />
      ) : (
        <div className="space-y-2">
            {orderedFilteredPurchases.map(p => (
            <div key={p.id} className="flex items-center gap-2">
              {selecting && (
                <button onClick={() => toggleSelect(p.id)}
                  className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-colors ${selectedIds.has(p.id) ? "bg-teal-500 border-teal-500" : isDark ? "border-slate-600" : "border-slate-300"}`}>
                  {selectedIds.has(p.id) && <Icon name="check" size={10} />}
                </button>
              )}
              <div className="flex-1">
                <Card onClick={selecting ? () => toggleSelect(p.id) : () => { setSelected(p); setExpandedItemId(null); setFilterCat(""); setDetailSort("registered"); setView("detail"); }}>
                  <div className="flex justify-between items-center">
                    <div>
                      <p className={`${isDark ? "text-slate-100" : "text-slate-900"} font-bold text-sm`}>{getMkt(p.marketId)}</p>
                      <p className="text-slate-500 text-xs mt-0.5">
                        {new Date(p.date + "T12:00:00").toLocaleDateString("pt-BR")} · {p.lines.length} {p.lines.length === 1 ? "item" : "itens"}
                      </p>
                      {p.note && <p className="text-xs text-slate-600 mt-0.5 italic truncate max-w-[200px]">{p.note}</p>}
                    </div>
                    <p className="text-teal-400 font-black">{fmt(p.total)}</p>
                  </div>
                  {purchaseSearchQuery && <div className={`mt-2 pt-2 border-t ${isDark ? "border-slate-800" : "border-slate-100"} flex flex-wrap gap-1.5`}>
                    {p.lines.filter(line => [getItem(line.itemId)?.name || "", getItem(line.itemId)?.category || "", line.brand || "", line.note || ""].some(value => normalizeName(value).includes(purchaseSearchQuery))).map((line, idx) => <button key={`${line.itemId}-${idx}`} onClick={e => { e.stopPropagation(); setSelected(p); setExpandedItemId(line.itemId); setFilterCat(""); setDetailSort("registered"); setView("detail"); }} className="px-2 py-1 rounded-lg bg-teal-500/10 text-teal-500 text-[10px] font-bold">{getItem(line.itemId)?.name}{line.brand ? ` · ${line.brand}` : ""}</button>)}
                  </div>}
                </Card>
              </div>
            </div>
          ))}
        </div>
      )}

      {deleteTarget && (
        <ConfirmModal title="Remover Compra" message="Remover esta compra? O estoque será ajustado automaticamente." confirmLabel="Remover" onConfirm={doDelete} onCancel={() => setDeleteTarget(null)} />
      )}
    </div>
  );
}
