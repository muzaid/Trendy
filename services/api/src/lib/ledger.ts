import { ledgerEntries, type Db } from "@vybe/db";
import type { LedgerName } from "@vybe/domain";
import { and, eq, isNull, sql } from "drizzle-orm";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | Db;

export interface Posting {
  ledger: LedgerName;
  accountType: "user" | "business";
  accountId: string;
  scopeId?: string | null;
  unit: string;
  amount: number;
  bucket?: "available" | "pending" | "held";
  kind: string;
  referenceType?: string;
  referenceId?: string;
  memo?: string;
  /** Same key = same posting. Retries never double-post. */
  idempotencyKey: string;
  createdBy?: string | null;
}

/**
 * Append entries to a ledger, once. If an entry with the same (ledger, idempotencyKey) exists, it's returned
 * instead of inserting a duplicate — so a retried request or a re-run job is harmless.
 */
export async function post(db: Tx, p: Posting) {
  if (!Number.isSafeInteger(p.amount) || p.amount === 0) throw new Error("Ledger amounts must be non-zero integers");
  const [row] = await db.insert(ledgerEntries).values({
    ledger: p.ledger, accountType: p.accountType, accountId: p.accountId, scopeId: p.scopeId ?? null, unit: p.unit, amount: p.amount,
    bucket: p.bucket ?? "available", kind: p.kind, referenceType: p.referenceType ?? null, referenceId: p.referenceId ?? null,
    memo: p.memo ?? null, idempotencyKey: p.idempotencyKey, createdBy: p.createdBy ?? null,
  }).onConflictDoNothing({ target: [ledgerEntries.ledger, ledgerEntries.idempotencyKey] }).returning();
  if (row) return { entry: row, duplicate: false };
  const [existing] = await db.select().from(ledgerEntries).where(and(eq(ledgerEntries.ledger, p.ledger), eq(ledgerEntries.idempotencyKey, p.idempotencyKey)));
  return { entry: existing!, duplicate: true };
}

/** Balance per bucket for one account (optionally within a scope, e.g. one business's loyalty program). */
export async function balances(db: Tx, ledger: LedgerName, accountType: "user" | "business", accountId: string, scopeId?: string | null) {
  const rows = await db.select({ bucket: ledgerEntries.bucket, unit: ledgerEntries.unit, total: sql<string>`sum(${ledgerEntries.amount})` })
    .from(ledgerEntries)
    .where(and(
      eq(ledgerEntries.ledger, ledger), eq(ledgerEntries.accountType, accountType), eq(ledgerEntries.accountId, accountId),
      scopeId === undefined ? undefined : scopeId === null ? isNull(ledgerEntries.scopeId) : eq(ledgerEntries.scopeId, scopeId),
    ))
    .groupBy(ledgerEntries.bucket, ledgerEntries.unit);
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) (out[r.unit] ??= {})[r.bucket] = Number(r.total);
  return out;
}

/** Debit only if the balance covers it, inside the caller's transaction (row lock on the account's entries). */
export async function debitIfCovered(db: Tx, p: Posting & { amount: number }) {
  if (p.amount >= 0) throw new Error("Debits are negative amounts");
  await db.execute(sql`select pg_advisory_xact_lock(hashtext(${`${p.ledger}:${p.accountType}:${p.accountId}:${p.scopeId ?? ""}`}))`);
  // A retry of a debit that already went through succeeds without checking the (now lower) balance again.
  const [prior] = await db.select({ id: ledgerEntries.id }).from(ledgerEntries).where(and(eq(ledgerEntries.ledger, p.ledger), eq(ledgerEntries.idempotencyKey, p.idempotencyKey)));
  if (prior) return { ok: true as const, balance: null, duplicate: true };
  const bal = (await balances(db, p.ledger, p.accountType, p.accountId, p.scopeId ?? null))[p.unit]?.[p.bucket ?? "available"] ?? 0;
  if (bal + p.amount < 0) return { ok: false as const, balance: bal };
  const r = await post(db, p);
  return { ok: true as const, balance: bal + p.amount, duplicate: r.duplicate };
}
