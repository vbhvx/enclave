-- 0007: per-organization add-ons ("Products"), private files, and the API request log behind Analytics.
-- Every table here carries org_id with FORCE ROW LEVEL SECURITY and a tenant policy (same pattern as 0002),
-- and each has a probe in src/modules/isolation/probes.ts.

-- ---------------------------------------------------------------- add-ons
-- A missing row means "default": enabled when the plan allows it. A row only records an explicit choice.
CREATE TABLE org_addons (
  org_id      text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  addon_key   text NOT NULL CHECK (char_length(addon_key) BETWEEN 1 AND 40),
  enabled     boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, addon_key)
);

-- ---------------------------------------------------------------- files
-- `content` holds the bytes for the Postgres object store. An external store (R2 or S3) would leave it NULL.
CREATE TABLE org_files (
  id           text PRIMARY KEY,
  org_id       text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  mime         text NOT NULL,
  size         integer NOT NULL CHECK (size > 0),
  sha256       text NOT NULL,
  content      bytea,
  uploaded_by  text REFERENCES users(id) ON DELETE RESTRICT,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX org_files_org_idx ON org_files(org_id, created_at DESC);

-- ---------------------------------------------------------------- API request log
-- One row per API-key request. `route` is the route template (/orgs/{orgId}/boards), never raw ids, queries or bodies.
CREATE TABLE api_request_log (
  id           text PRIMARY KEY,
  org_id       text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  api_key_id   text,
  method       text NOT NULL,
  route        text NOT NULL,
  status       integer NOT NULL,
  duration_ms  integer NOT NULL CHECK (duration_ms >= 0),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_request_log_org_idx ON api_request_log(org_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['org_addons','org_files','api_request_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO enclave_app', t);
    EXECUTE format('GRANT SELECT ON %I TO enclave_readonly', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- permissions for the system roles
INSERT INTO role_permissions (role_id, permission) VALUES
  ('role_sys_owner',  'files.read'), ('role_sys_owner',  'files.write'),
  ('role_sys_admin',  'files.read'), ('role_sys_admin',  'files.write'),
  ('role_sys_member', 'files.read'), ('role_sys_member', 'files.write'),
  ('role_sys_viewer', 'files.read');

-- ---------------------------------------------------------------- purge_org must remove the new tables too
CREATE OR REPLACE FUNCTION purge_org(p_org text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = p_org AND status = 'pending_delete' AND delete_after < now()) THEN
    RAISE EXCEPTION 'organization is not due for deletion' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('enclave.purge', '1', true);
  DELETE FROM probe_results WHERE org_id = p_org;
  DELETE FROM probe_runs WHERE org_id = p_org;
  DELETE FROM isolation_canaries WHERE org_id = p_org;
  DELETE FROM messages WHERE org_id = p_org;
  DELETE FROM threads WHERE org_id = p_org;
  DELETE FROM demo_cards WHERE org_id = p_org;
  DELETE FROM demo_boards WHERE org_id = p_org;
  DELETE FROM notifications WHERE org_id = p_org;
  DELETE FROM api_keys WHERE org_id = p_org;
  DELETE FROM payment_methods WHERE org_id = p_org;
  DELETE FROM invoices WHERE org_id = p_org;
  DELETE FROM usage_period_totals WHERE org_id = p_org;
  DELETE FROM usage_events WHERE org_id = p_org;
  DELETE FROM usage_counters WHERE org_id = p_org;
  DELETE FROM subscriptions WHERE org_id = p_org;
  DELETE FROM invitations WHERE org_id = p_org;
  DELETE FROM org_files WHERE org_id = p_org;
  DELETE FROM org_addons WHERE org_id = p_org;
  DELETE FROM api_request_log WHERE org_id = p_org;
  DELETE FROM memberships WHERE org_id = p_org;
  DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE org_id = p_org);
  DELETE FROM roles WHERE org_id = p_org;
  DELETE FROM org_slug_history WHERE org_id = p_org;
  DELETE FROM audit_log WHERE org_id = p_org;
  UPDATE users SET last_org_id = NULL WHERE last_org_id = p_org;
  DELETE FROM organizations WHERE id = p_org;
END $$;

-- ---------------------------------------------------------------- retention: request log rows live 35 days
CREATE OR REPLACE FUNCTION purge_stale_rows() RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int := 0; c int;
BEGIN
  DELETE FROM invitations WHERE status IN ('accepted','revoked','expired') AND coalesce(accepted_at, expires_at, created_at) < now() - interval '30 days';
  GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM sessions WHERE (expires_at < now() - interval '30 days') OR (revoked_at < now() - interval '30 days');
  GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM email_tokens WHERE expires_at < now() - interval '30 days';
  GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM usage_events WHERE occurred_at < now() - interval '35 days';
  GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM outbox WHERE processed_at < now() - interval '14 days';
  GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  DELETE FROM api_request_log WHERE created_at < now() - interval '35 days';
  GET DIAGNOSTICS c = ROW_COUNT; n := n + c;
  RETURN n;
END $$;

-- ---------------------------------------------------------------- sandbox rows, so the control run can prove the new probes fail
-- Runs as the migrator (BYPASSRLS). The two sandbox tenants get one synthetic row in each new table.
INSERT INTO org_addons (org_id, addon_key, enabled) VALUES
  ('org_sandbox_northwind', 'analytics', true),
  ('org_sandbox_contoso',   'analytics', true);

INSERT INTO org_files (id, org_id, name, mime, size, sha256, content, uploaded_by) VALUES
  ('fil_sbx_nw_1', 'org_sandbox_northwind', 'northwind-notes.txt', 'text/plain', 24,
   encode(sha256('Northwind sandbox notes.'::bytea), 'hex'), 'Northwind sandbox notes.'::bytea, 'usr_system'),
  ('fil_sbx_ct_1', 'org_sandbox_contoso', 'contoso-notes.txt', 'text/plain', 22,
   encode(sha256('Contoso sandbox notes.'::bytea), 'hex'), 'Contoso sandbox notes.'::bytea, 'usr_system');

INSERT INTO api_request_log (id, org_id, api_key_id, method, route, status, duration_ms) VALUES
  ('rql_sbx_nw_1', 'org_sandbox_northwind', NULL, 'GET', '/orgs/{orgId}/boards', 200, 18),
  ('rql_sbx_ct_1', 'org_sandbox_contoso',   NULL, 'GET', '/orgs/{orgId}/boards', 200, 21);
