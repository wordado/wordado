import { DEFAULT_ENRICHMENT_PER_DAY, DOCUMENT_TYPES } from '@wordado/core'
import type { Db } from '../db/db'
import { lockLearner } from '../learner'

/** The plus tier's entitlement: the format is the free tier's, only `tier` and `source` differ (I5). */
export function plusEntitlementFields(): Record<string, unknown> {
  return { tier: 'plus', source: 'grant', expiresAt: null, quotas: { enrichmentPerDay: DEFAULT_ENRICHMENT_PER_DAY } }
}

/**
 * An operator's grant of the `plus` tier, until a paid tier exists (I5): one transaction
 * that locks the learner, rewrites the server-owned entitlement document at the next
 * number of the learner's document counter, and moves the counter so the next pull sends it.
 * Repeating it changes no content and still takes a new version. `staleAfter` is not stored: every pull
 * stamps server-owned copies with a fresh one (sync/pull.ts), so `_now` only keeps the operator-facing signature.
 */
export async function grantPlus(db: Db, userId: string, _now: number): Promise<void> {
  await db.transaction(async (tx) => {
    const learner = await lockLearner(tx, userId)
    const version = learner.documentVersion + 1
    await tx.query(
      `insert into document (user_id, type, key, class, version, fields, field_versions, deleted)
       values ($1, $2, '', 'server_owned', $3, $4::jsonb, '{}'::jsonb, false)
       on conflict (user_id, type, key) do update set class = 'server_owned', version = excluded.version,
         fields = excluded.fields, field_versions = '{}'::jsonb, deleted = false`,
      [userId, DOCUMENT_TYPES.entitlement, version, JSON.stringify(plusEntitlementFields())],
    )
    await tx.query('update learner set document_version = $2 where user_id = $1', [userId, version])
  })
}

/** The learner an operator named by id or by email address (matched as Better Auth stores it, lower-cased), or null. */
export async function findLearnerId(db: Db, idOrEmail: string): Promise<string | null> {
  const [row] = await db.query<{ id: string }>('select id from "user" where id = $1 or email = lower($1) limit 1', [idOrEmail.trim()])
  return row?.id ?? null
}
