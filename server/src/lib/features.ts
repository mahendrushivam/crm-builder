import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { companyFeatures } from '../db/schema.js';

/**
 * Feature switches for staged rollout (docs/roadmap/README.md, M6): internal company → 10% → all.
 *
 * Each feature has an environment default, FEATURE_<NAME>:
 *   on (default) · off · <n>% (on for a stable n% of companies, by company id)
 * and a per-company override in `company_features` (set with `npm run features`), which wins.
 *
 * scoped_access: restricted categories are enforced (M5). Off = every category is visible to
 *   everyone in the company (M4 behaviour); editor groups still decide who edits.
 */
export const FEATURES = ['scoped_access'] as const;
export type Feature = (typeof FEATURES)[number];

export function isFeature(value: string): value is Feature {
  return (FEATURES as readonly string[]).includes(value);
}

/** Stable bucket 0–99 for a company, so a percentage rollout doesn't flip-flop between requests. */
export function rolloutBucket(companyId: number): number {
  // Knuth's multiplicative hash spreads sequential ids evenly.
  return Number((BigInt(companyId) * 2654435761n) % 4294967296n) % 100;
}

export function environmentDefault(
  feature: Feature,
  companyId: number,
  env = process.env,
): boolean {
  const raw = (env[`FEATURE_${feature.toUpperCase()}`] ?? 'on').trim().toLowerCase();
  if (raw === 'on' || raw === 'true' || raw === '100%') return true;
  if (raw === 'off' || raw === 'false' || raw === '0%') return false;
  const percent = /^(\d{1,3})%$/.exec(raw);
  if (percent) return rolloutBucket(companyId) < Math.min(100, Number(percent[1]));
  throw new Error(`FEATURE_${feature.toUpperCase()} must be on, off or a percentage like 10%`);
}

export async function isFeatureEnabled(feature: Feature, companyId: number): Promise<boolean> {
  const [override] = await db
    .select({ enabled: companyFeatures.enabled })
    .from(companyFeatures)
    .where(and(eq(companyFeatures.companyId, companyId), eq(companyFeatures.feature, feature)));
  return override ? override.enabled : environmentDefault(feature, companyId);
}

/** Every feature's state for a company (sent to the client with the session). */
export async function featuresFor(companyId: number): Promise<Record<Feature, boolean>> {
  const entries = await Promise.all(
    FEATURES.map(async (f) => [f, await isFeatureEnabled(f, companyId)] as const),
  );
  return Object.fromEntries(entries) as Record<Feature, boolean>;
}

/** Sets (or with `enabled: null`, clears) a company's override. */
export async function setCompanyFeature(
  companyId: number,
  feature: Feature,
  enabled: boolean | null,
) {
  if (enabled === null) {
    await db
      .delete(companyFeatures)
      .where(and(eq(companyFeatures.companyId, companyId), eq(companyFeatures.feature, feature)));
    return;
  }
  await db
    .insert(companyFeatures)
    .values({ companyId, feature, enabled })
    .onConflictDoUpdate({
      target: [companyFeatures.companyId, companyFeatures.feature],
      set: { enabled, updatedAt: new Date() },
    });
}
