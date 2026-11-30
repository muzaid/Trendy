import { featureFlags, type Db } from "@vybe/db";
import { DomainError, ErrorCode, evaluateFlag, FEATURE_FLAG_KEYS, type FeatureFlagKey, type FlagRow } from "@vybe/domain";
import type { SessionUser } from "./session";

type Tx = Pick<Db, "select">;

/** Overrides change rarely; cache them briefly per process. Writes clear the cache. */
let cache: { at: number; rows: Map<string, FlagRow> } | null = null;
const TTL_MS = 15_000;

export function clearFlagCache() { cache = null; }

async function overrides(db: Tx) {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows;
  const rows = await db.select().from(featureFlags);
  cache = { at: Date.now(), rows: new Map(rows.map((r) => [r.key, { state: r.state, percentage: r.percentage, countries: r.countries }])) };
  return cache.rows;
}

const viewerOf = (user: SessionUser | null) => ({
  subject: user?.id ?? null,
  staff: user?.platformRole === "moderator" || user?.platformRole === "admin",
  country: user?.country ?? null,
});

export async function isEnabled(db: Tx, key: FeatureFlagKey, user: SessionUser | null) {
  return evaluateFlag(key, (await overrides(db)).get(key), viewerOf(user));
}

/** Every flag evaluated for this viewer (sent to clients so they only show what works). */
export async function evaluatedFlags(db: Tx, user: SessionUser | null) {
  const rows = await overrides(db);
  return Object.fromEntries(FEATURE_FLAG_KEYS.map((k) => [k, evaluateFlag(k, rows.get(k), viewerOf(user))])) as Record<FeatureFlagKey, boolean>;
}

/** A feature that's switched off behaves as if it doesn't exist. */
export async function requireFlag(db: Tx, key: FeatureFlagKey, user: SessionUser | null) {
  if (!(await isEnabled(db, key, user))) throw new DomainError(ErrorCode.NOT_FOUND, "This feature isn't available yet.");
}
