-- Runs once when the Postgres container is first created (self-host profile).
CREATE ROLE enclave_migrator LOGIN PASSWORD 'change-me-migrator' BYPASSRLS;
CREATE ROLE enclave_app LOGIN PASSWORD 'change-me-app' NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE enclave_readonly LOGIN PASSWORD 'change-me-readonly' NOBYPASSRLS NOSUPERUSER;
CREATE DATABASE enclave OWNER enclave_migrator;
\connect enclave
CREATE EXTENSION IF NOT EXISTS citext;
GRANT CONNECT ON DATABASE enclave TO enclave_app, enclave_readonly;
ALTER SCHEMA public OWNER TO enclave_migrator;
GRANT USAGE ON SCHEMA public TO enclave_app, enclave_readonly;
