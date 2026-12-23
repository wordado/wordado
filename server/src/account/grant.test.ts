import { canUse, ENTITLEMENT_STALE_AFTER_MS, SYNC_PROTOCOL_VERSION, type Entitlement, type WireDocument } from '@wordado/core'
import { describe, expect, it } from 'vitest'
import { harness, type Harness, type Session } from '../../test/harness'
import { findLearnerId, grantPlus } from './grant'

const pull = async (s: Session, documentsSince = 0) =>
  (await s.post('/v1/sync/pull', { protocolVersion: SYNC_PROTOCOL_VERSION, deviceId: 'dev-a', documentsSince })).body as {
    documents: WireDocument[]
    documentsVersion: number
  }

const entitlementOf = (documents: readonly WireDocument[]): WireDocument => documents.find((d) => d.type === 'entitlement')!

async function documentVersion(h: Harness, userId: string): Promise<number> {
  const [row] = await h.deps.db.query<{ document_version: number }>('select document_version from learner where user_id = $1', [userId])
  return row!.document_version
}

describe('grantPlus (I5)', () => {
  it('writes a plus entitlement from the grant, in the format the free one has, and the next pull sends it', async () => {
    const h = harness()
    const s = await h.signIn()
    const first = await pull(s)
    expect(entitlementOf(first.documents).fields).toMatchObject({ tier: 'free', source: 'default' })
    await grantPlus(h.deps.db, s.userId, h.clock.now)
    const after = await pull(s, first.documentsVersion)
    const entitlement = entitlementOf(after.documents)
    expect(entitlement).toMatchObject({
      class: 'server_owned',
      version: first.documentsVersion + 1,
      fields: { tier: 'plus', source: 'grant', expiresAt: null, quotas: { enrichmentPerDay: 20 } },
      staleAfter: h.clock.now + ENTITLEMENT_STALE_AFTER_MS,
    })
    expect(after.documentsVersion).toBe(entitlement.version)
    const cached: Entitlement = { ...(entitlement.fields as Omit<Entitlement, 'version' | 'staleAfter'>), version: entitlement.version, staleAfter: entitlement.staleAfter! }
    expect(canUse('capture.import', cached, h.clock.now)).toBe(true)
  })

  it('grants a learner who has never pulled: the entitlement is then at the version after the first', async () => {
    const h = harness()
    const s = await h.signIn()
    await grantPlus(h.deps.db, s.userId, h.clock.now)
    expect(await documentVersion(h, s.userId)).toBe(2)
    expect(entitlementOf((await pull(s)).documents)).toMatchObject({ version: 2, fields: { tier: 'plus' } })
  })

  it('is idempotent in content and still takes a new version', async () => {
    const h = harness()
    const s = await h.signIn()
    await grantPlus(h.deps.db, s.userId, h.clock.now)
    const once = entitlementOf((await pull(s)).documents)
    await grantPlus(h.deps.db, s.userId, h.clock.now)
    const twice = entitlementOf((await pull(s)).documents)
    expect(twice.fields).toEqual(once.fields)
    expect(twice.version).toBe(once.version + 1)
    expect(await documentVersion(h, s.userId)).toBe(twice.version)
  })

  it('leaves another learner on the free tier', async () => {
    const h = harness()
    const granted = await h.signIn()
    const other = await h.signIn()
    await grantPlus(h.deps.db, granted.userId, h.clock.now)
    expect(entitlementOf((await pull(other)).documents).fields).toMatchObject({ tier: 'free', source: 'default' })
  })
})

describe('findLearnerId', () => {
  it('finds a learner by id or by email in any case, and nobody else', async () => {
    const h = harness()
    const s = await h.signIn('Someone.Else@Example.com')
    expect(await findLearnerId(h.deps.db, s.userId)).toBe(s.userId)
    expect(await findLearnerId(h.deps.db, ' Someone.Else@Example.com ')).toBe(s.userId)
    expect(await findLearnerId(h.deps.db, 'nobody@example.com')).toBeNull()
  })
})
