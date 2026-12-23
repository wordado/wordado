import { defineConfig } from '@playwright/test'
import { selectProjects } from './e2e/projects'

/** Accounts end to end: the preview build, proxying /api and /v1 to plan 5's Worker, which global setup starts. */
export default defineConfig({
  testDir: 'e2e',
  testMatch: ['accounts.spec.ts', 'cards.spec.ts'],
  // Its own folder: each run empties its outputDir first, and CI runs this suite after the demo's, whose traces
  // (a failure, or a first attempt the retry got past) must survive until they are uploaded.
  outputDir: 'test-results/accounts',
  globalSetup: './e2e/accounts.setup.ts',
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure' },
  // Spec §13's matrix; E2E_PROJECTS picks (CI runs one project per job, Chromium alone locally).
  projects: selectProjects(process.env['E2E_PROJECTS']),
  webServer: {
    command: 'pnpm build && pnpm preview',
    url: 'http://localhost:4173',
    // English alone, as a build without the variable offers, whatever the shell has set (as `playwright.config.ts`).
    env: { VITE_COURSE_TARGETS: '' },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
