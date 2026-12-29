// API privada do Muse para o MercadoApp.
// POST /api/muse  { action, ...params }  com Authorization: Bearer <MERCADO_API_TOKEN>
// Ações de leitura: summary, product, catalog, purchases, list
// Escrita (sempre com prévia aprovada): preview_purchase, create_purchase, correct_line
// Sem endpoint de exclusão. Toda escrita guarda cópia anterior em backups/.

import { createHash, timingSafeEqual } from "node:crypto";
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  ApiError, buildPurchase, productSummary, summary, catalog,
  purchasesQuery, shoppingList, correctLine,
} from "./_logic.js";

const GROUP_ID = "Camargo";

function db() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new ApiError(500, "FIREBASE_SERVICE_ACCOUNT_JSON não configurada na Vercel.");
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch { parsed = JSON.parse(Buffer.from(raw, "base64").toString("utf8")); }
    initializeApp({ credential: cert(parsed) });
  }
  return getFirestore();
}

function sharedRef() {
  return db().collection("groups").doc(GROUP_ID).collection("data").doc("shared");
}

function authorized(req) {
  const expected = process.env.MERCADO_API_TOKEN || "";
  const given = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!expected || !given || given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

async function readData() {
  const snap = await sharedRef().get();
  if (!snap.exists) throw new ApiError(500, "Documento de dados não encontrado.");
  return snap.data();
}

// Escrita com trava de versão + cópia anterior, numa transação.
async function writePurchases({ expectedUpdatedAt, mutate, description }) {
  const ref = sharedRef();
  const backupRef = db().collection("groups").doc(GROUP_ID)
    .collection("backups").doc(new Date().toISOString().replace(/[:.]/g, "-"));
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError(500, "Documento de dados não encontrado.");
    const data = snap.data();
    if (expectedUpdatedAt && data._updatedAt && data._updatedAt !== expectedUpdatedAt) {
      throw new ApiError(409, "Os dados mudaram desde a prévia. Peça uma prévia nova antes de gravar.");
    }
    const result = mutate(data);
    tx.set(backupRef, {
      createdAt: new Date().toISOString(),
      description,
      previousUpdatedAt: data._updatedAt || null,
      data,
    });
    tx.set(ref, {
      purchases: result.purchases,
      _updatedAt: new Date().toISOString(),
    }, { merge: true });
    return result.response;
  });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") {
    return res.status(200).json({ ok: true, service: "mercadoapp-muse-api", configured: !!process.env.MERCADO_API_TOKEN && !!process.env.FIREBASE_SERVICE_ACCOUNT_JSON });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  if (!authorized(req)) return res.status(401).json({ error: "Não autorizado." });

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const { action } = body;

    switch (action) {
      case "summary":
        return res.status(200).json(summary(await readData()));
      case "product":
        return res.status(200).json(productSummary(await readData(), body.product));
      case "catalog":
        return res.status(200).json({ items: catalog(await readData()) });
      case "purchases":
        return res.status(200).json(purchasesQuery(await readData(), body));
      case "list":
        return res.status(200).json({ items: shoppingList(await readData()) });

      case "preview_purchase": {
        const data = await readData();
        const { preview } = buildPurchase(data, body.purchase);
        return res.status(200).json({ preview, version: data._updatedAt || null });
      }

      case "create_purchase": {
        if (!body.idempotencyKey) throw new ApiError(422, "Informe idempotencyKey (chave única da nota).");
        const purchaseId = "api_" + createHash("sha256").update(String(body.idempotencyKey)).digest("hex").slice(0, 24);
        const response = await writePurchases({
          expectedUpdatedAt: body.expectedUpdatedAt,
          description: `create_purchase ${body.idempotencyKey}`,
          mutate(data) {
            if ((data.purchases || []).some((p) => p.id === purchaseId)) {
              throw new ApiError(409, "Compra já lançada com essa chave (duplicada recusada).");
            }
            const { purchase, preview } = buildPurchase(data, body.purchase);
            const saved = { id: purchaseId, ...purchase };
            return {
              purchases: [...(data.purchases || []), saved],
              response: { saved: true, purchaseId, preview },
            };
          },
        });
        return res.status(200).json(response);
      }

      case "correct_line": {
        const response = await writePurchases({
          expectedUpdatedAt: body.expectedUpdatedAt,
          description: `correct_line ${body.date || body.purchaseId || ""}`,
          mutate(data) {
            const fix = correctLine(data, body);
            return {
              purchases: fix.apply(data.purchases || []),
              response: {
                saved: true,
                purchaseId: fix.purchaseId,
                lineIndex: fix.lineIndex,
                warnings: fix.warnings,
                purchaseTotalBefore: fix.purchaseTotalBefore,
                purchaseTotalAfter: fix.purchaseTotalAfter,
              },
            };
          },
        });
        return res.status(200).json(response);
      }

      default:
        return res.status(400).json({ error: `Ação desconhecida: ${action}` });
    }
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 500;
    return res.status(status).json({ error: err.message || "Erro interno." });
  }
}
