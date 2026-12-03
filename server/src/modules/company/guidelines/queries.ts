import { sql } from 'drizzle-orm';
import {
  guidelineAcknowledgments,
  guidelineVersions,
  guidelines,
  users,
} from '../../../db/schema.js';
import { userCanSeeCategorySql } from '../../../auth/scope.js';

/**
 * SQL fragments shared by the guideline endpoints.
 *
 * "Up to date" (M3): the user acknowledged the current version or any version since the latest
 * *material* change (`ack_required_from_version`). Minor changes don't reset it.
 */

/** When the user became up to date (null if they still need to acknowledge). */
export function upToDateAckAt(userId: number) {
  return sql<Date | null>`(
    select max(a.${sql.identifier('acknowledged_at')})
    from ${guidelineVersions} v
    join ${guidelineAcknowledgments} a on a.${sql.identifier('guideline_version_id')} = v.${sql.identifier('id')}
    where v.${sql.identifier('guideline_id')} = ${guidelines.id}
      and v.${sql.identifier('version_number')} >= ${guidelines.ackRequiredFromVersion}
      and a.${sql.identifier('user_id')} = ${userId}
  )`.mapWith(guidelines.createdAt);
}

/** The latest version the user acknowledged, e.g. { versionNumber: 3, acknowledgedAt: '…' }. */
export function lastAcknowledgment(userId: number) {
  return sql<{ versionNumber: number; acknowledgedAt: string } | null>`(
    select json_build_object('versionNumber', v.${sql.identifier('version_number')}, 'acknowledgedAt', a.${sql.identifier('acknowledged_at')})
    from ${guidelineAcknowledgments} a
    join ${guidelineVersions} v on v.${sql.identifier('id')} = a.${sql.identifier('guideline_version_id')}
    where a.${sql.identifier('guideline_id')} = ${guidelines.id} and a.${sql.identifier('user_id')} = ${userId}
    order by v.${sql.identifier('version_number')} desc, a.${sql.identifier('acknowledged_at')} desc
    limit 1
  )`;
}

const audienceMember = (alias: string, enforced: boolean) =>
  userCanSeeCategorySql(
    { id: sql.raw(`${alias}.id`), role: sql.raw(`${alias}.role`) },
    sql`${guidelines.categoryId}`,
    enforced,
  );

/**
 * How many people in the guideline's audience are up to date (for the acknowledgment report).
 * The audience is active people in the company who can see the guideline's category (M5).
 */
export const upToDateCount = (enforced: boolean) => sql<number>`(
  select count(distinct a.${sql.identifier('user_id')})::int
  from ${guidelineVersions} v
  join ${guidelineAcknowledgments} a on a.${sql.identifier('guideline_version_id')} = v.${sql.identifier('id')}
  join ${users} u on u.${sql.identifier('id')} = a.${sql.identifier('user_id')} and u.${sql.identifier('company_id')} = ${guidelines.companyId}
    and u.${sql.identifier('status')} = 'active'
  -- Driven from this guideline's versions (index on guideline_id, version_number), not every acknowledgment.
  where v.${sql.identifier('guideline_id')} = ${guidelines.id}
    and v.${sql.identifier('version_number')} >= ${guidelines.ackRequiredFromVersion}
    and ${audienceMember('u', enforced)}
)`;

/** The denominator: how many active people can see the guideline. */
export const audienceCount = (enforced: boolean) => sql<number>`(
  select count(*)::int from ${users} au
  where au.${sql.identifier('company_id')} = ${guidelines.companyId}
    and au.${sql.identifier('status')} = 'active'
    and ${audienceMember('au', enforced)}
)`;

export const hasDraft = sql<boolean>`exists (
  select 1 from ${guidelineVersions} d
  where d.${sql.identifier('guideline_id')} = ${guidelines.id} and d.${sql.identifier('status')} = 'draft'
)`;
