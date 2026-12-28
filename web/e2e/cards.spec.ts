import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { WORKER_LOG } from './accounts.setup'
import { SETTLE_MS, answer, expectAccessible, finishSetup, forwardConsole, heading, sampleEntries, studyNew } from './helpers'

// Personal cards end to end (design §6 point 2): a card added on one device is studied offline, and a second device
// agrees after sync. The first test needs the app alone; the second needs plan 5's Worker, which only
// `playwright.accounts.config.ts` starts (its global setup also writes WORKER_LOG), and is skipped without it.

const PHRASE = 'take a rain check'
const MEANING = 'to decline an offer for now'

/** Opens every closed library group: the library starts with all of them closed. */
async function openGroups(page: Page): Promise<void> {
  const closed = page.locator('.level-toggle[aria-expanded="false"]')
  await expect(page.locator('.level-toggle').first()).toBeVisible()
  for (const toggle of await closed.all()) await toggle.click()
}
/** The words the card is found by on the screens: its headword and meaning, as the learner typed them. */
const cardRow = (page: Page) => page.getByRole('listitem').filter({ hasText: PHRASE })

/** A context in English; with `ip`, its own client address, as Better Auth limits code requests per address. */
async function context(browser: Browser, ip?: string, viewport?: { width: number; height: number }): Promise<BrowserContext> {
  const ctx = await browser.newContext(viewport ? { viewport } : {})
  forwardConsole(ctx)
  if (ip !== undefined) await ctx.setExtraHTTPHeaders({ 'cf-connecting-ip': ip })
  await ctx.addInitScript(() => {
    if (localStorage.getItem('wordado.locale') === null) localStorage.setItem('wordado.locale', 'en')
  })
  return ctx
}

/** Adds the phrase card from the empty My cards screen, as the form asks for it, and waits for it in the list. */
async function addPhrase(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Add a phrase/ }).click()
  await page.getByRole('textbox', { name: 'Phrase', exact: true }).fill(PHRASE)
  await page.getByRole('textbox', { name: 'Meaning', exact: true }).fill(MEANING)
  await page.getByRole('button', { name: 'Save card' }).click()
  await expect(heading(page)).toHaveText('My cards')
  await openGroups(page)
  await expect(cardRow(page)).toBeVisible()
}

/** Adds a mistake card through the form's mistake route, and waits for it in the list. */
async function addMistake(page: Page): Promise<void> {
  await page.goto('/cards/new?type=error')
  await page.getByLabel('What I said', { exact: true }).fill('He go to school.')
  await page.getByLabel('The right version', { exact: true }).fill('He goes to school.')
  await page.getByRole('button', { name: 'Save card' }).click()
  await expect(heading(page)).toHaveText('My cards')
  await openGroups(page)
  await expect(page.getByRole('listitem').filter({ hasText: 'He goes to school.' })).toBeVisible()
}

/**
 * Studies in today's session until the learner's own card comes up (it is served among the day's new words), checks
 * its face, answers it, and stops there. A phrase card is a flashcard: its front is the meaning, never the phrase.
 */
async function studyCard(page: Page): Promise<void> {
  await page.goto('/study')
  const mine = page.locator('.card[data-phase="prompt"]', { has: page.getByText('My card', { exact: true }), hasText: MEANING })
  const prompt = page.locator('.card[data-phase="prompt"]')
  for (let i = 0; i < 12; i += 1) {
    await expect(prompt).toBeVisible()
    if (await mine.isVisible()) break
    await answer(page)
  }
  await expect(mine).toBeVisible()
  await expect(mine).toHaveAttribute('data-mode', 'flashcard')
  await expect(mine).toContainText(MEANING)
  await expect(mine).not.toContainText(PHRASE)
  await page.waitForTimeout(SETTLE_MS)
  await page.keyboard.press('Space')
  const revealed = page.locator('.card[data-phase="revealed"]')
  await expect(revealed).toContainText(PHRASE)
  await page.waitForTimeout(SETTLE_MS)
  await page.keyboard.press('3')
  await expect(page.locator('.card[data-phase="revealed"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Stop for now' }).click()
  await expect(page.locator('.done')).toBeVisible()
}

/**
 * Cuts the network, reloads on My cards, studies the card with none and reloads again: the card is still there and
 * still studied (its stage moved on from New). The network comes back at the end.
 */
async function studyOffline(ctx: BrowserContext, page: Page): Promise<void> {
  await ctx.setOffline(true)
  await page.goto('/cards')
  await openGroups(page)
  await expect(cardRow(page)).toContainText('New')
  await studyCard(page)
  await page.goto('/cards')
  await openGroups(page)
  await expect(cardRow(page)).toContainText('Learning')
  await ctx.setOffline(false)
}

test('adds a card, studies it, and still studies it after reloading offline (design §6 point 2)', async ({ browser, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright’s WebKit fails page.goto while offline ("WebKit encountered an internal error"); Safari offline is on the release checklist (docs/deploy.md)')
  const ctx = await context(browser)
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.goto('/cards')
  await expect(heading(page)).toHaveText('My cards')
  await expect(page.getByRole('heading', { name: 'Keep a phrase you met, or a mistake you made' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Add a phrase/ })).toBeVisible()
  await expectAccessible(page, { dark: true })
  await page.getByRole('button', { name: /^Add a phrase/ }).click()
  await expectAccessible(page, { dark: true })
  await page.getByRole('button', { name: 'Cancel' }).click()
  await addPhrase(page)
  await addMistake(page)
  await expectAccessible(page, { dark: true })
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Study one way' }).getByRole('link', { name: 'My cards' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Your cards' })).toHaveCount(0)
  await expectAccessible(page, { dark: true })
  await page.goto('/cards')
  await studyOffline(ctx, page)
  await ctx.close()
})

test('card tiles keep the tile size', async ({ browser }) => {
  const ctx = await context(browser)
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  // Started words make Practice list its mode rows beside the card rows.
  await studyNew(page, 3)
  await page.goto('/cards')
  await addPhrase(page)
  await addMistake(page)
  for (const viewport of [{ width: 320, height: 640 }, { width: 360, height: 720 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'Study one way' }).getByRole('link', { name: 'Mistake hunt' })).toBeVisible()
    const boxes = await page.locator('.one-way .tile').evaluateAll((tiles) => tiles.map((tile) => { const r = tile.getBoundingClientRect(); return { width: r.width, height: r.height, left: r.left, top: r.top } }))
    for (const { width, height } of boxes) {
      expect(Math.abs(width - boxes[0]!.width)).toBeLessThanOrEqual(1)
      expect(Math.abs(height - boxes[0]!.height)).toBeLessThanOrEqual(1)
    }
    // At most 3 tiles a row, and the card tiles start their own row below the games.
    for (const top of new Set(boxes.map((box) => Math.round(box.top)))) expect(boxes.filter((box) => Math.abs(box.top - top) <= 1).length).toBeLessThanOrEqual(3)
    const mine = boxes[boxes.length - 2]!
    expect(Math.abs(mine.left - boxes[0]!.left)).toBeLessThanOrEqual(1)
    expect(mine.top).toBeGreaterThan(boxes[boxes.length - 3]!.top)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await page.goto('/practice')
    await expect(page.locator('.practice-row').nth(4)).toBeVisible()
    const icons = await page.locator('.practice-row .practice-icon').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height] }))
    expect(icons.length).toBeGreaterThanOrEqual(5)
    for (const [width, height] of icons) {
      expect(Math.abs(width! - icons[0]![0]!)).toBeLessThanOrEqual(1)
      expect(Math.abs(height! - icons[0]![1]!)).toBeLessThanOrEqual(1)
    }
  }
  for (const path of ['/', '/practice', '/themes']) {
    await page.goto(path)
    await expectAccessible(page, { dark: true })
  }
  await ctx.close()
})

test('themes shows my cards and the quiet row', async ({ browser }) => {
  const ctx = await context(browser, undefined, { width: 1280, height: 800 })
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.goto('/themes')
  await page.getByRole('link', { name: 'Add your own phrases and mistakes' }).click()
  await expect(page).toHaveURL(/\/cards\/new/)
  await page.goto('/themes')
  await page.getByRole('link', { name: 'Import a deck' }).click()
  await expect(page).toHaveURL(/\/cards\/import/)
  await page.goto('/cards')
  await addPhrase(page)
  await addMistake(page)
  await page.goto('/themes')
  const group = page.locator('.theme-group-mine')
  await expect(group.getByRole('link', { name: 'My cards' }).first()).toBeVisible()
  await expect(group.getByRole('heading', { name: 'Mistake hunt' })).toBeVisible()
  // The cards of My decks and of Words are one size.
  await expect(group.locator('.theme-card').first()).toBeVisible()
  const widths = await page.locator('.theme-group-mine .theme-card, .theme-group-words .theme-card').evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().width))
  expect(widths.length).toBeGreaterThanOrEqual(2)
  for (const width of widths) expect(Math.abs(width - widths[0]!)).toBeLessThanOrEqual(1)
  await group.getByRole('link', { name: 'Practise: Mistake hunt' }).click()
  await expect(page).toHaveURL(/scope=mistakes/)
  await ctx.close()
})

test('deletes a card from the ⋯ menu by keyboard', async ({ browser }) => {
  const ctx = await context(browser)
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.goto('/cards')
  await addPhrase(page)
  await addMistake(page)
  const deleteFrom = async (more: Locator): Promise<void> => {
    await more.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Delete…' }).focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Delete', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
  }
  await deleteFrom(page.getByRole('button', { name: `More for “${PHRASE}”` }))
  await expect(cardRow(page)).toHaveCount(0)
  // With a card left, focus lands on the remaining card's open button, not on the body.
  await expect(page.locator('.card-tile-open')).toHaveCount(1)
  await expect(page.locator('.card-tile-open')).toBeFocused()
  await deleteFrom(page.getByRole('button', { name: /^More for / }))
  await expect(page.getByRole('heading', { name: 'Keep a phrase you met, or a mistake you made' })).toBeVisible()
  await expect(page.locator('#cards-title')).toBeFocused()
  await ctx.close()
})

/** A `wordado-cards-1` file of `count` phrase cards: every 5th is on topic Travel, every 5th after it on Work emails. */
function cardFile(count: number): Buffer {
  const cards = Array.from({ length: count }, (_, i) => ({
    id: randomUUID(),
    revision: 1,
    type: 'phrase',
    text: `phrase number ${String(i).padStart(3, '0')}`,
    meaning: `meaning number ${i}`,
    ...(i % 5 === 0 ? { topic: 'Travel' } : i % 5 === 1 ? { topic: 'Work emails' } : {}),
  }))
  return Buffer.from(JSON.stringify({ format: 'wordado-cards-1', exportedAt: '2027-02-01T18:30:00Z', target: 'en', l1: 'bg', cards }))
}

function smallCardFile(): Buffer {
  const cards = [['one', 'Travel'], ['two', 'Travel'], ['three', 'Work emails']].map(([text, topic]) => ({
    id: randomUUID(),
    revision: 1,
    type: 'phrase',
    text: `dropped ${text}`,
    meaning: `meaning ${text}`,
    topic,
  }))
  return Buffer.from(JSON.stringify({ format: 'wordado-cards-1', exportedAt: '2027-02-01T18:30:00Z', target: 'en', l1: 'bg', cards }))
}

test('the add form works by keyboard and More details says whether it is open', async ({ browser }) => {
  const ctx = await context(browser, undefined, { width: 360, height: 720 })
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.goto('/cards/new')
  await expect(page.locator('label.card-type')).toHaveCount(2)
  const boxes = await page.locator('label.card-type').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as { top: number; bottom: number }))
  expect(boxes).toHaveLength(2)
  expect(boxes[1]!.top).toBeGreaterThanOrEqual(boxes[0]!.bottom)
  await page.getByRole('textbox', { name: 'Phrase', exact: true }).fill('a very long phrase '.repeat(8))
  await expect(page.locator('.card-preview')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.getByRole('textbox', { name: 'Phrase', exact: true }).fill('')
  await page.getByRole('radio').first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Mistake' })).toBeChecked()
  await expect(page.getByLabel('What I said', { exact: true })).toBeVisible()
  const more = page.getByRole('button', { name: 'More details' })
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(more).toBeFocused()
  await expect(page.getByLabel('What do you want to be asked?')).toBeVisible()
  await expectAccessible(page, { dark: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.keyboard.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await expect(more).toBeFocused()
  await page.getByLabel('What I said', { exact: true }).fill('He go to school.')
  await page.getByLabel('The right version', { exact: true }).fill('He goes to school.')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/cards$/)
})

test('imports a dropped deck file, shows it grouped, and refuses a second file', async ({ browser }) => {
  const ctx = await context(browser, undefined, { width: 390, height: 664 })
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.goto('/cards/import')
  await expect(page.getByText('Drop a deck file here')).toBeVisible()
  const area = page.locator('.card-drop')
  const drop = async (count: number) => {
    const files = Array.from({ length: count }, () => smallCardFile().toString('base64'))
    const transfer = await page.evaluateHandle((contents: string[]) => {
      const dt = new DataTransfer()
      contents.forEach((b64, i) => dt.items.add(new File([atob(b64)], `cards${i}.json`, { type: 'application/json' })))
      return dt
    }, files)
    await area.dispatchEvent('dragenter', { dataTransfer: transfer })
    await area.dispatchEvent('dragover', { dataTransfer: transfer })
    await expect(area).toHaveAttribute('data-state', 'over')
    await area.dispatchEvent('drop', { dataTransfer: transfer })
  }
  await drop(1)
  await expect(page.getByRole('button', { name: 'Add 3 cards' })).toBeVisible()
  await expect(page.locator('.card-import-preview button[aria-expanded]')).toHaveCount(2)
  const rows = await page.locator('.import-words > li').count()
  expect(rows).toBeGreaterThan(0)
  await expect(page.locator('.import-words > li .import-status')).toHaveCount(rows)
  await expect(page.locator('.import-summary li')).toHaveCount(3)
  await expectAccessible(page, { dark: true })

  await page.reload()
  await drop(2)
  await expect(page.getByRole('alert')).toHaveText('Drop one .json file.')
  await expect(page.locator('.card-drop .note')).toContainText('Expected a Wordado cards file')
  const choose = page.getByRole('button', { name: 'Choose a file' })
  for (let i = 0; i < 40 && !(await choose.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.tagName === 'INPUT')).toBe(false)
  }
  await expect(choose).toBeFocused()
  await expectAccessible(page, { dark: true })
})

test('pages, filters and practises 500 imported cards on a phone, accessible in light and dark', async ({ browser }) => {
  const ctx = await context(browser, undefined, { width: 390, height: 664 })
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.goto('/cards/import')
  await page.locator('input[type="file"]').setInputFiles({ name: 'cards.json', mimeType: 'application/json', buffer: cardFile(500) })
  await page.getByRole('button', { name: 'Add 500 cards' }).click()
  await expect(page).toHaveURL(/\/cards$/, { timeout: 30_000 })
  await expect(heading(page)).toHaveText('My cards')

  const rows = page.locator('[data-card]')
  await expect(rows).toHaveCount(0)
  await page.getByRole('button', { name: /^Own cards/ }).click()
  await expect(rows).toHaveCount(50)
  // "Show more" by keyboard puts focus on the first row it added.
  await page.getByRole('button', { name: 'Show more' }).focus()
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(100)
  await expect(rows.nth(50)).toBeFocused()

  // The stage filter narrows the list and says so; Escape closes the popover and returns focus to its button.
  const filters = page.locator('.cards-filter-button')
  await expect(filters).toHaveAccessibleName('Filters')
  await filters.click()
  await expect(filters).toHaveAttribute('aria-expanded', 'true')
  await expectAccessible(page, { dark: true })
  await page.getByRole('group', { name: 'Stage' }).getByRole('radio', { name: 'New' }).check({ force: true })
  await expect(page.getByRole('status').filter({ hasText: 'of 500 cards' })).toContainText('of 500 cards')
  await expect(page.getByRole('button', { name: 'Remove filter: New' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(filters).toBeFocused()
  await expect(filters).toHaveAttribute('aria-expanded', 'false')
  await expectAccessible(page, { dark: true })

  // Clear the filter, group by topic and practise the Travel group.
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await filters.click()
  await page.getByRole('group', { name: 'Group by' }).getByRole('radio', { name: 'Topic' }).check({ force: true })
  await page.keyboard.press('Escape')
  // With no filter the groups are closed: open Travel.
  await page.getByRole('button', { name: /^Travel/ }).click()
  await expect(page.getByRole('button', { name: /^Travel/ })).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('button', { name: 'Practise this topic (100 cards)' }).click()
  await expect(page).toHaveURL(/\/practice\/words\?.*scope=cards.*topic=/)
  await expect(page.locator('.card[data-phase="prompt"]')).toBeVisible()
  await ctx.close()
})

/** Whether plan 5's Worker answers: a log left by an earlier run says nothing about this one. */
const workerUp = async (): Promise<boolean> => {
  try {
    return (await fetch('http://localhost:8787/health')).ok
  } catch {
    return false
  }
}

// Signing in with an emailed code, as accounts.spec.ts does (spec §8.6): the code is read from the Worker's log.
const address = () => `e2e-cards-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`

async function codeFor(email: string, already: number): Promise<string> {
  const pattern = new RegExp(`Sign-in code for ${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: (\\d{6})`, 'g')
  const deadline = Date.now() + 15_000
  for (;;) {
    const matches = [...readFileSync(WORKER_LOG, 'utf8').matchAll(pattern)]
    if (matches.length > already) return matches.at(-1)![1]!
    if (Date.now() > deadline) throw new Error(`No sign-in code for ${email} in ${WORKER_LOG}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/** Signs in with a code. A new address passes the age step first; `returning` is one that has an account. */
async function signIn(page: Page, email: string, already: number, returning = false): Promise<void> {
  await page.goto('/signin')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('Code').fill(await codeFor(email, already))
  await page.getByRole('button', { name: 'Sign in' }).click()
  if (!returning) {
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
    await page.getByLabel('Country where you live').selectOption('BG')
    await page.getByRole('checkbox', { name: /^I’m \d+ or older$/ }).check()
    await page.getByRole('button', { name: 'Create account' }).click()
  }
  await expect(page).toHaveURL('/')
}

/** The sync line lives in the account menu: open it (it stays open until the next navigation) and read it. */
async function synced(page: Page): Promise<void> {
  const circle = page.getByRole('button', { name: /^Account: / })
  if ((await circle.getAttribute('aria-expanded')) !== 'true') await circle.click()
  await expect(page.getByText('All progress saved to your account')).toBeVisible({ timeout: 15_000 })
}

interface Exported {
  readonly documents: { readonly type: string; readonly key: string; readonly fields: Record<string, unknown>; readonly deleted?: boolean }[]
}

/** The card documents the server holds for the signed-in account. */
async function serverCards(page: Page): Promise<Exported['documents']> {
  const response = await page.request.get('/v1/export')
  expect(response.status()).toBe(200)
  return ((await response.json()) as Exported).documents.filter((d) => d.type === 'card' && d.deleted !== true)
}

test('a card added on one device is studied offline and on another, and both agree after sync (design §6 point 2)', async ({ browser, browserName }) => {
  test.skip(!(await workerUp()), 'Needs the real server: run it with playwright.accounts.config.ts')
  test.skip(browserName === 'webkit', 'Playwright’s WebKit fails page.goto while offline ("WebKit encountered an internal error"); Safari offline is on the release checklist (docs/deploy.md)')
  const run = Math.floor(Math.random() * 250)
  const email = address()

  const first = await context(browser, `10.${run}.77.1`)
  const a = await first.newPage()
  await a.goto('/')
  await a.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await signIn(a, email, 0)
  await finishSetup(a)
  // A new account has no cards: Themes offers the quiet row, which leads to the form.
  await a.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Themes' }).click()
  await a.getByRole('link', { name: 'Add your own phrases and mistakes' }).click()
  await a.getByRole('textbox', { name: 'Phrase', exact: true }).fill(PHRASE)
  await a.getByRole('textbox', { name: 'Meaning', exact: true }).fill(MEANING)
  await a.getByRole('button', { name: 'Save card' }).click()
  await expect(heading(a)).toHaveText('My cards')
  await openGroups(a)
  await expect(cardRow(a)).toBeVisible()
  // With a card, Themes has the My cards card to follow.
  await a.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Themes' }).click()
  await a.locator('.theme-group-mine').getByRole('link', { name: 'My cards' }).first().click()
  await expect(heading(a)).toHaveText('My cards')
  await studyOffline(first, a)
  await a.goto('/cards')
  await synced(a)
  const held = await serverCards(a)
  expect(held).toHaveLength(1)
  expect(held[0]!.fields).toMatchObject({ type: 'phrase', text: PHRASE, meaning: MEANING, source: 'manual' })

  // Another device: the same card arrives with the account, already studied, and the server still holds one card.
  const second = await context(browser, `10.${run}.77.2`)
  const b = await second.newPage()
  await signIn(b, email, 1, true)
  await synced(b)
  await b.goto('/cards')
  await openGroups(b)
  await expect(cardRow(b)).toBeVisible()
  await expect(cardRow(b)).toHaveCount(1)
  await expect(cardRow(b)).toContainText('Learning')
  expect((await serverCards(b)).map((d) => d.key)).toEqual(held.map((d) => d.key))
  // The first device agrees after its own sync: one card, the same one.
  await a.goto('/cards')
  await synced(a)
  await openGroups(a)
  await expect(cardRow(a)).toHaveCount(1)
  await expect(cardRow(a)).toContainText('Learning')
  await first.close()
  await second.close()
})

test('the Add menu and the filter popover keep focus by keyboard', async ({ browser }) => {
  const ctx = await context(browser)
  const page = await ctx.newPage()
  await page.goto('/')
  await finishSetup(page)
  await page.goto('/cards')
  await addPhrase(page)
  const add = page.getByRole('button', { name: 'Add', exact: true })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(add).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: /^(Write a phrase|Write a mistake|Import a deck file)$/ })).toHaveCount(3)
  await page.keyboard.press('Escape')
  await expect(add).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Write a mistake' }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/cards\/new\?type=error/)

  await page.goto('/cards')
  const filters = page.getByRole('button', { name: 'Filters' })
  await filters.focus()
  await page.keyboard.press('Enter')
  await expect(filters).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('group', { name: 'Filters' }).getByRole('radio').first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(filters).toBeFocused()
  await expect(filters).toHaveAttribute('aria-expanded', 'false')

  await page.keyboard.press('Enter')
  await expect(filters).toHaveAttribute('aria-expanded', 'true')
  await page.locator('#cards-title').click()
  await expect(filters).toHaveAttribute('aria-expanded', 'false')
  await ctx.close()
})

test('the Progress page with cards fits a phone (360, 320)', async ({ browser }) => {
  const longDeck = 'a'.repeat(64)
  const longDeckName = 'A' + 'a'.repeat(63)
  const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  for (const viewport of [{ width: 360, height: 720 }, { width: 320, height: 640 }]) {
    const ctx = await context(browser, undefined, viewport)
    const page = await ctx.newPage()
    await page.goto('/')
    await finishSetup(page)
    await page.goto('/cards')
    await addPhrase(page)
    await page.goto('/cards/import')
    const file = JSON.stringify({ format: 'wordado-cards-1', target: 'en', l1: 'bg', cards: [{ id: randomUUID(), revision: 1, source: longDeck, type: 'phrase', text: 'long deck phrase', meaning: 'm' }] })
    await page.locator('input[type="file"]').setInputFiles({ name: 'cards.json', mimeType: 'application/json', buffer: Buffer.from(file) })
    await page.getByRole('button', { name: 'Add 1 card' }).click()
    await expect(page).toHaveURL(/\/cards$/)
    await page.goto('/progress')
    await expect(page.getByRole('heading', { name: 'Decks' })).toBeVisible()
    expect(await noOverflow(page)).toBe(true)
    const row = await page.locator('.deck-row', { hasText: longDeckName }).boundingBox()
    expect(row!.x).toBeGreaterThanOrEqual(0)
    expect(row!.x + row!.width).toBeLessThanOrEqual(viewport.width)
    await ctx.close()
  }
})

test('the Themes page with cards and an imported deck fits a phone (360, 320)', async ({ browser }) => {
  const longDeck = 'a'.repeat(64)
  const longDeckName = 'A' + 'a'.repeat(63)
  const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  for (const viewport of [{ width: 360, height: 720 }, { width: 320, height: 640 }]) {
    const ctx = await context(browser, undefined, viewport)
    const page = await ctx.newPage()
    await page.goto('/')
    await finishSetup(page)
    await page.goto('/cards')
    await addPhrase(page)
    await addMistake(page)
    await page.goto('/cards/import')
    const file = JSON.stringify({ format: 'wordado-cards-1', target: 'en', l1: 'bg', cards: [{ id: randomUUID(), revision: 1, source: longDeck, type: 'phrase', text: 'long deck phrase', meaning: 'm' }] })
    await page.locator('input[type="file"]').setInputFiles({ name: 'cards.json', mimeType: 'application/json', buffer: Buffer.from(file) })
    await page.getByRole('button', { name: 'Add 1 card' }).click()
    await expect(page).toHaveURL(/\/cards$/)
    await page.goto('/themes')
    await expect(page.getByRole('heading', { name: 'Imported decks' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Your cards' })).toBeVisible()
    expect(await noOverflow(page)).toBe(true)
    const card = await page.locator('.theme-card', { hasText: longDeckName }).boundingBox()
    expect(card!.x).toBeGreaterThanOrEqual(0)
    expect(card!.x + card!.width).toBeLessThanOrEqual(viewport.width)
    await expectAccessible(page, { dark: true, within: '.theme-group-mine' })
    await ctx.close()
  }
})

test('the library top fits a phone (360, 320)', async ({ browser }) => {
  const longDeck = 'a'.repeat(64)
  const longDeckName = 'A' + 'a'.repeat(63)
  const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  for (const viewport of [{ width: 360, height: 720 }, { width: 320, height: 640 }]) {
    const ctx = await context(browser, undefined, viewport)
    const page = await ctx.newPage()
    await page.goto('/')
    await finishSetup(page)
    await page.goto('/cards')
    await addPhrase(page)
    // A deck with a long name, imported beside the own card.
    await page.goto('/cards/import')
    const file = JSON.stringify({ format: 'wordado-cards-1', target: 'en', l1: 'bg', cards: [{ id: randomUUID(), revision: 1, source: longDeck, type: 'phrase', text: 'long deck phrase', meaning: 'm', register: 'informal', topic: 'Work emails and other long topic names' }] })
    await page.locator('input[type="file"]').setInputFiles({ name: 'cards.json', mimeType: 'application/json', buffer: Buffer.from(file) })
    await page.getByRole('button', { name: 'Add 1 card' }).click()
    await expect(page).toHaveURL(/\/cards$/)
    await expect(page.locator('.level-toggle').first()).toBeVisible()
    const back = await page.locator('.cards-head .back-link').boundingBox()
    const title = await heading(page).boundingBox()
    expect(back!.y + back!.height).toBeLessThanOrEqual(title!.y + 1)
    // The stage counts sit above the search row.
    const stages = await page.locator('.cards-stages').boundingBox()
    const search = await page.getByRole('search').boundingBox()
    expect(stages!.y + stages!.height).toBeLessThanOrEqual(search!.y + 1)
    const add = page.getByRole('button', { name: 'Add', exact: true })
    const box = await add.boundingBox()
    expect(Math.abs(search!.y - box!.y)).toBeLessThanOrEqual(4)
    expect(box!.width).toBeLessThanOrEqual(3.5 * 16)
    expect(await noOverflow(page)).toBe(true)
    // The long deck's fold header stays inside the viewport.
    const header = await page.locator('.level-toggle', { hasText: longDeckName }).boundingBox()
    expect(header!.x).toBeGreaterThanOrEqual(0)
    expect(header!.x + header!.width).toBeLessThanOrEqual(viewport.width)
    // Icon left of the name; the summary sits under the name.
    const fold = page.locator('.level-toggle', { hasText: longDeckName })
    const icon = await fold.locator('.theme-icon').boundingBox()
    const name = await fold.locator('.fold-name').boundingBox()
    const summary = await fold.locator('.level-summary').boundingBox()
    expect(icon!.x).toBeLessThan(name!.x)
    expect(summary!.y).toBeGreaterThan(name!.y)
    expect(Math.abs(summary!.x - name!.x)).toBeLessThanOrEqual(2)
    // Open popover: inside the viewport, no horizontal overflow.
    await page.getByRole('button', { name: 'Filters' }).click()
    const panel = await page.locator('.cards-filter-panel').boundingBox()
    expect(panel!.x).toBeGreaterThanOrEqual(0)
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(viewport.width)
    expect(await noOverflow(page)).toBe(true)
    await page.keyboard.press('Escape')
    // The Own cards group open: still no overflow.
    await page.getByRole('button', { name: /^Own cards/ }).click()
    await expect(cardRow(page)).toBeVisible()
    expect(await noOverflow(page)).toBe(true)
    // A tile with a register and a long topic: its meta line stays left of the menu button.
    await page.locator('.level-toggle', { hasText: longDeckName }).click()
    const tile = page.locator('.card-tile', { hasText: 'long deck phrase' })
    const meta = await tile.locator('.card-tile-meta').boundingBox()
    const menu = await tile.locator('.word-menu-button').boundingBox()
    expect(meta!.x + meta!.width).toBeLessThanOrEqual(menu!.x)
    expect(await noOverflow(page)).toBe(true)
    await ctx.close()
  }
})

test('the add form at desktop and phone', async ({ browser }) => {
  const headword = sampleEntries()[0]!.headword
  const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 720 }, { width: 320, height: 640 }]) {
    const ctx = await context(browser, undefined, viewport)
    const page = await ctx.newPage()
    await page.goto('/')
    await finishSetup(page)
    await page.goto('/cards/new')
    await expect(page.locator('label.card-type')).toHaveCount(2)
    const boxes = await page.locator('label.card-type').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
    if (viewport.width === 1280) expect(Math.abs(boxes[0]! - boxes[1]!)).toBeLessThanOrEqual(1)
    await page.getByRole('textbox', { name: 'Phrase', exact: true }).fill(headword)
    await expect(page.locator('.card-course')).toBeVisible()
    await expect(page.locator('.card-preview')).toBeVisible()
    await page.getByRole('button', { name: 'More details' }).click()
    if (viewport.width === 1280) await expectAccessible(page, { dark: true })
    else expect(await noOverflow(page)).toBe(true)
    await ctx.close()
  }
})

test('the import preview fits a phone', async ({ browser }) => {
  const longDeck = 'a'.repeat(64)
  const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  const long = 'a-translation-that-goes-on-and-on '.repeat(4).trim()
  const file = JSON.stringify({
    format: 'wordado-cards-1',
    target: 'en',
    l1: 'bg',
    cards: [1, 2].map((i) => ({ id: randomUUID(), revision: 1, source: longDeck, type: 'phrase', text: `long deck phrase ${i}`, meaning: long, topic: 'Work emails and other long topic names' })),
  })
  for (const viewport of [{ width: 360, height: 720 }, { width: 320, height: 640 }]) {
    const ctx = await context(browser, undefined, viewport)
    const page = await ctx.newPage()
    await page.goto('/')
    await finishSetup(page)
    await page.goto('/cards/import')
    const input = page.locator('input[type="file"]')
    await input.setInputFiles({ name: 'cards.json', mimeType: 'application/json', buffer: Buffer.from(file) })
    await expect(page.getByRole('button', { name: 'Add 2 cards' })).toBeVisible()
    expect(await noOverflow(page)).toBe(true)
    const header = await page.locator('.card-import-preview .level-toggle').first().boundingBox()
    expect(header!.x).toBeGreaterThanOrEqual(0)
    expect(header!.x + header!.width).toBeLessThanOrEqual(viewport.width)
    await expectAccessible(page, { dark: true, within: '.card-import' })
    await page.reload()
    await page.locator('input[type="file"]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
    await expect(page.getByRole('alert').first()).toBeVisible()
    expect(await noOverflow(page)).toBe(true)
    await expectAccessible(page, { dark: true, within: '.card-import' })
    await ctx.close()
  }
})
