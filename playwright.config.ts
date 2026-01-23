import { tmpdir } from 'node:os'
import { defineConfig } from '@playwright/test'

// Runs against an already-running server (npm run dev or npm start) and its dev database.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  outputDir: `${tmpdir()}/enclave-e2e-results`,
})
