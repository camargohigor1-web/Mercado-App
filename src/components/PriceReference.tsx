import { useState } from "react";
import { fmt, fmtPkgSize, priceVerdict, safeNum } from "../utils";
import type { PriceReference as Ref } from "../utils";
import type { Item } from "../types";

// Linha de referência visível sem calculadora:
// fixa:     "R$ 4,49 na embalagem de 70 g · R$ 64,14/kg · selo"
// variável: "Última: 1 L por R$ 6,49 · média R$ 7,10/L · menor R$ 5,99/L"
export function PriceReferenceLine({ item, reference, isDark }: { item: Item; reference: Ref | null; isDark: boolean }) {
  if (!reference) return <span className={`text-[10px] ${isDark ? "text-slate-600" : "text-slate-400"}`}>Sem histórico</span>;
  const verdict = priceVerdict(reference.lastPerUnit, reference);
  const size = fmtPkgSize(reference.refSize, reference.baseUnit);
  return (
    <span className="flex items-center gap-1.5 flex-wrap">
      <span className="text-[11px] text-blue-400 font-semibold">
        {item.type === "bulk"
          ? <>Última: {size} por {fmt(reference.lastPkgPrice)}</>
          : <>{fmt(reference.lastPkgPrice)} <span className="font-normal text-slate-500">na embalagem de {size}</span></>}
      </span>
      <span className="text-[10px] text-slate-500">
        {item.type === "bulk"
          ? <>média {fmt(reference.avgPerUnit)}/{reference.baseUnit} · menor {fmt(reference.minPerUnit)}/{reference.baseUnit}</>
          : <>{fmt(reference.lastPerUnit)}/{reference.baseUnit}</>}
      </span>
      {verdict && reference.count > 1 && (
        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${verdict.good
          ? isDark ? "bg-teal-500/15 text-teal-400" : "bg-teal-50 text-teal-600"
          : isDark ? "bg-red-500/15 text-red-400" : "bg-red-50 text-red-600"}`}>
          {verdict.label}
        </span>
      )}
    </span>
  );
}

// Testar outro tamanho/preço da prateleira (calculadora embutida, sob demanda).
export function PriceShelfTester({ item, reference, isDark }: { item: Item; reference: Ref | null; isDark: boolean }) {
  const small = reference && reference.refSize < 1 && (reference.baseUnit === "kg" || reference.baseUnit === "L");
  const unit = small ? (reference!.baseUnit === "kg" ? "g" : "mL") : reference?.baseUnit || item.unit || item.pkgUnit || "un";
  const factor = small ? 1000 : 1;
  const [size, setSize] = useState(reference ? String(+(reference.refSize * factor).toPrecision(10)) : "");
  const [price, setPrice] = useState("");
  if (!reference) return null;
  const sizeBase = safeNum(parseFloat(size.replace(",", "."))) / factor;
  const priceNum = safeNum(parseFloat(price.replace(",", ".")));
  const perUnit = sizeBase > 0 && priceNum > 0 ? priceNum / sizeBase : null;
  const verdict = perUnit ? priceVerdict(perUnit, reference) : null;
  const inputCls = `w-full rounded-xl border px-3 py-2 text-sm focus:outline-none focus:border-teal-500 ${isDark ? "bg-slate-900 border-slate-700 text-slate-100" : "bg-white border-slate-300 text-slate-900"}`;
  return (
    <div className={`rounded-xl border p-3 space-y-2 ${isDark ? "border-slate-800 bg-slate-950" : "border-slate-200 bg-slate-50"}`}>
      <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">Testar preço da prateleira</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Tamanho ({unit})</span>
          <input type="number" inputMode="decimal" min="0" step="any" value={size} onChange={e => setSize(e.target.value)} className={inputCls} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Preço (R$)</span>
          <input type="number" inputMode="decimal" min="0" step="any" value={price} onChange={e => setPrice(e.target.value)} placeholder="Ex: 4,49" className={inputCls} />
        </label>
      </div>
      {perUnit && verdict ? (
        <p className="text-xs">
          <span className="font-black text-teal-400">{fmt(perUnit)}/{reference.baseUnit}</span>
          <span className={`font-bold ${verdict.good ? "text-teal-500" : "text-red-500"}`}> · {verdict.label}</span>
          <span className="text-slate-500"> · média {fmt(reference.avgPerUnit)}/{reference.baseUnit} · menor {fmt(reference.minPerUnit)}/{reference.baseUnit}</span>
        </p>
      ) : (
        <p className="text-[11px] text-slate-500">Digite o tamanho e o preço que você está vendo para saber se está em conta.</p>
      )}
    </div>
  );
}
