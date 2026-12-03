/**
 * Per-company feature switches (docs/roadmap/README.md, M6 rollout).
 *
 *   npm run features --workspace server -- list [companyId]
 *   npm run features --workspace server -- set <companyId> <feature> on|off
 *   npm run features --workspace server -- clear <companyId> <feature>      # back to the FEATURE_<NAME> default
 */
import { asc } from 'drizzle-orm';
import { db, queryClient } from '../db/index.js';
import { companies } from '../db/schema.js';
import { FEATURES, featuresFor, isFeature, setCompanyFeature } from '../lib/features.js';

const [command, companyArg, featureArg, valueArg] = process.argv.slice(2);

async function list(companyId?: number) {
  const rows = await db
    .select({ id: companies.id, name: companies.name })
    .from(companies)
    .orderBy(asc(companies.id));
  for (const company of rows.filter((c) => !companyId || c.id === companyId)) {
    const features = await featuresFor(company.id);
    console.log(
      `${company.id}\t${company.name}\t${FEATURES.map((f) => `${f}=${features[f] ? 'on' : 'off'}`).join(' ')}`,
    );
  }
}

try {
  if (command === 'list') {
    await list(companyArg ? Number(companyArg) : undefined);
  } else if (
    (command === 'set' || command === 'clear') &&
    companyArg &&
    featureArg &&
    isFeature(featureArg)
  ) {
    const enabled =
      command === 'clear'
        ? null
        : valueArg === 'on'
          ? true
          : valueArg === 'off'
            ? false
            : undefined;
    if (enabled === undefined) throw new Error('Use on or off');
    await setCompanyFeature(Number(companyArg), featureArg, enabled);
    await list(Number(companyArg));
  } else {
    console.error(
      `Usage: list [companyId] | set <companyId> <${FEATURES.join('|')}> on|off | clear <companyId> <feature>`,
    );
    process.exitCode = 2;
  }
} finally {
  await queryClient.end();
}
