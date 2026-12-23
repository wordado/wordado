import { createPool, pgDb } from '../src/db/db'
import { findLearnerId, grantPlus } from '../src/account/grant'

/** Grants a learner the `plus` tier until a paid tier exists (I5): `pnpm grant-plus <learner id or email>`. */
const url = process.env['DATABASE_URL']
if (!url) throw new Error('DATABASE_URL is not set')
const who = process.argv[2]
if (!who) {
  console.error('Usage: DATABASE_URL=<url> pnpm --filter @wordado/server grant-plus <learner id or email>')
  process.exit(2)
}
const db = pgDb(createPool(url, 1))
try {
  const userId = await findLearnerId(db, who)
  if (!userId) {
    console.error('No learner has that id or email')
    process.exitCode = 1
  } else {
    await grantPlus(db, userId, Date.now())
    console.log(`Granted plus to learner ${userId}`)
  }
} finally {
  await db.end()
}
