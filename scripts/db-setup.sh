#!/usr/bin/env bash
# Idempotent local Postgres bootstrap: database, extensions and the three least-privilege roles.
# Usage: bash scripts/db-setup.sh [--reset]
set -euo pipefail

SUPER_URL="${SUPERUSER_URL:-postgres:///postgres}"
DB="${ENCLAVE_DB:-enclave}"
MIGRATOR_PW="${ENCLAVE_MIGRATOR_PASSWORD:-enclave_migrator_dev}"
APP_PW="${ENCLAVE_APP_PASSWORD:-enclave_app_dev}"
RO_PW="${ENCLAVE_READONLY_PASSWORD:-enclave_readonly_dev}"

psql_super() { psql "$SUPER_URL" -v ON_ERROR_STOP=1 -q "$@"; }

if [[ "${1:-}" == "--reset" ]]; then
  psql_super -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)"
fi

psql_super <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'enclave_migrator') THEN
    CREATE ROLE enclave_migrator LOGIN PASSWORD '$MIGRATOR_PW' BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'enclave_app') THEN
    CREATE ROLE enclave_app LOGIN PASSWORD '$APP_PW' NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'enclave_readonly') THEN
    CREATE ROLE enclave_readonly LOGIN PASSWORD '$RO_PW' NOBYPASSRLS NOSUPERUSER;
  END IF;
END
\$\$;
SQL

if ! psql_super -Atc "SELECT 1 FROM pg_database WHERE datname = '$DB'" | grep -q 1; then
  psql_super -c "CREATE DATABASE \"$DB\" OWNER enclave_migrator"
fi

psql "${SUPER_URL%/*}/$DB" -v ON_ERROR_STOP=1 -q <<SQL
CREATE EXTENSION IF NOT EXISTS citext;
GRANT CONNECT ON DATABASE "$DB" TO enclave_app, enclave_readonly;
ALTER SCHEMA public OWNER TO enclave_migrator;
GRANT USAGE ON SCHEMA public TO enclave_app, enclave_readonly;
SQL

echo "database '$DB' ready (roles: enclave_migrator, enclave_app, enclave_readonly)"
