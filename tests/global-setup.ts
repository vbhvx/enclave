import { execSync } from 'node:child_process'

/** Provisions an isolated `enclave_test` database (roles are shared, data is not) and migrates it. */
export default function setup() {
  const env = {
    ...process.env,
    ENCLAVE_DB: 'enclave_test',
    MIGRATOR_DATABASE_URL: 'postgres://enclave_migrator:enclave_migrator_dev@localhost:5432/enclave_test',
  }
  execSync('bash scripts/db-setup.sh --reset', { env, stdio: 'pipe' })
  execSync('npx tsx scripts/migrate.ts', { env, stdio: 'pipe' })
}
