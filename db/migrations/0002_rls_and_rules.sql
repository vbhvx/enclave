-- 0002_rls_and_rules: seed reference data, Row-Level Security, invariants, grants.

-- ---------------------------------------------------------------- reference data
INSERT INTO plans (id, key, name, price_cents, sort, limits) VALUES
  ('plan_free',  'free',  'Free',  0,     1, '{"boards":3,"members":5,"cards":100,"api_requests":1000}'),
  ('plan_team',  'team',  'Team',  2900,  2, '{"boards":50,"members":25,"cards":5000,"api_requests":100000}'),
  ('plan_scale', 'scale', 'Scale', 9900,  3, '{"boards":1000,"members":250,"cards":100000,"api_requests":2000000}');

INSERT INTO roles (id, org_id, key, name, description, is_system, rank) VALUES
  ('role_sys_owner',  NULL, 'owner',  'Owner',  'Full control, including billing and deletion.', true, 400),
  ('role_sys_admin',  NULL, 'admin',  'Admin',  'Manage people, roles and settings. No billing or deletion.', true, 300),
  ('role_sys_member', NULL, 'member', 'Member', 'Work with boards and cards.', true, 200),
  ('role_sys_viewer', NULL, 'viewer', 'Viewer', 'Read-only access.', true, 100);

INSERT INTO role_permissions (role_id, permission)
SELECT 'role_sys_owner', p FROM unnest(ARRAY[
  'org.update','org.archive','org.delete','members.read','members.invite','members.remove','members.role_change',
  'roles.manage','billing.manage','usage.read','analytics.read','audit.read','apikeys.manage','isolation.run',
  'boards.read','boards.create','boards.update','boards.delete',
  'cards.read','cards.create','cards.edit_own','cards.edit_any','cards.delete',
  'notifications.read','inbox.write','support.write'
]) p;

INSERT INTO role_permissions (role_id, permission)
SELECT 'role_sys_admin', permission FROM role_permissions
WHERE role_id = 'role_sys_owner' AND permission NOT IN ('org.delete','billing.manage');

INSERT INTO role_permissions (role_id, permission) VALUES
  ('role_sys_member','members.read'),('role_sys_member','usage.read'),
  ('role_sys_member','boards.read'),('role_sys_member','boards.create'),('role_sys_member','boards.update'),
  ('role_sys_member','cards.read'),('role_sys_member','cards.create'),('role_sys_member','cards.edit_own'),('role_sys_member','cards.delete'),
  ('role_sys_member','notifications.read'),('role_sys_member','inbox.write'),('role_sys_member','support.write'),
  ('role_sys_viewer','members.read'),('role_sys_viewer','usage.read'),
  ('role_sys_viewer','boards.read'),('role_sys_viewer','cards.read'),('role_sys_viewer','notifications.read');

-- ---------------------------------------------------------------- request context helpers
-- The app sets these with SET LOCAL (set_config(..., true)) at the start of every transaction.
CREATE FUNCTION app_org_id() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.org_id', true), '') $$;
CREATE FUNCTION app_user_id() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '') $$;
CREATE FUNCTION app_invite_hash() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.invite_hash', true), '') $$;

-- ---------------------------------------------------------------- RLS: plain tenant tables
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'subscriptions','usage_counters','usage_events','usage_period_totals','invoices','payment_methods',
    'api_keys','threads','messages','demo_boards','demo_cards','isolation_canaries','probe_runs','probe_results'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id())', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- RLS: organizations
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
-- Visible when it is the active org, or when the acting user is a member of it.
CREATE POLICY org_select ON organizations FOR SELECT USING (
  id = app_org_id()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = organizations.id AND m.user_id = app_user_id())
);
CREATE POLICY org_insert ON organizations FOR INSERT WITH CHECK (id = app_org_id());
CREATE POLICY org_update ON organizations FOR UPDATE USING (id = app_org_id()) WITH CHECK (id = app_org_id());

ALTER TABLE org_slug_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_slug_history FORCE ROW LEVEL SECURITY;
CREATE POLICY slug_history_select ON org_slug_history FOR SELECT USING (
  org_id = app_org_id()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = org_slug_history.org_id AND m.user_id = app_user_id())
);
CREATE POLICY slug_history_write ON org_slug_history FOR INSERT WITH CHECK (org_id = app_org_id());

-- ---------------------------------------------------------------- RLS: memberships
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
-- A user can always see their own memberships (needed to resolve "which orgs am I in").
CREATE POLICY mem_select ON memberships FOR SELECT USING (org_id = app_org_id() OR user_id = app_user_id());
CREATE POLICY mem_insert ON memberships FOR INSERT WITH CHECK (org_id = app_org_id());
CREATE POLICY mem_update ON memberships FOR UPDATE USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());
CREATE POLICY mem_delete ON memberships FOR DELETE USING (org_id = app_org_id());

-- ---------------------------------------------------------------- RLS: roles & permissions
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY roles_select ON roles FOR SELECT USING (org_id IS NULL OR org_id = app_org_id());
CREATE POLICY roles_insert ON roles FOR INSERT WITH CHECK (org_id = app_org_id() AND NOT is_system);
CREATE POLICY roles_update ON roles FOR UPDATE USING (org_id = app_org_id() AND NOT is_system) WITH CHECK (org_id = app_org_id() AND NOT is_system);
CREATE POLICY roles_delete ON roles FOR DELETE USING (org_id = app_org_id() AND NOT is_system);

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY rp_select ON role_permissions FOR SELECT USING (
  EXISTS (SELECT 1 FROM roles r WHERE r.id = role_permissions.role_id AND (r.org_id IS NULL OR r.org_id = app_org_id()))
);
CREATE POLICY rp_insert ON role_permissions FOR INSERT WITH CHECK (
  EXISTS (SELECT 1 FROM roles r WHERE r.id = role_permissions.role_id AND r.org_id = app_org_id() AND NOT r.is_system)
);
CREATE POLICY rp_delete ON role_permissions FOR DELETE USING (
  EXISTS (SELECT 1 FROM roles r WHERE r.id = role_permissions.role_id AND r.org_id = app_org_id() AND NOT r.is_system)
);

-- ---------------------------------------------------------------- RLS: invitations
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
-- An invitee presents a token; the app sets app.invite_hash to its hash so that one row becomes visible.
CREATE POLICY inv_select ON invitations FOR SELECT USING (org_id = app_org_id() OR token_hash = app_invite_hash());
CREATE POLICY inv_insert ON invitations FOR INSERT WITH CHECK (org_id = app_org_id());
CREATE POLICY inv_update ON invitations FOR UPDATE USING (org_id = app_org_id()) WITH CHECK (org_id = app_org_id());
CREATE POLICY inv_delete ON invitations FOR DELETE USING (org_id = app_org_id());

-- ---------------------------------------------------------------- RLS: audit_log
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON audit_log FOR SELECT USING (
  org_id = app_org_id() OR (org_id IS NULL AND actor_user_id = app_user_id())
);
CREATE POLICY audit_insert ON audit_log FOR INSERT WITH CHECK (
  org_id = app_org_id() OR (org_id IS NULL AND actor_user_id = app_user_id())
);

-- ---------------------------------------------------------------- RLS: notifications
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
CREATE POLICY notif_select ON notifications FOR SELECT USING (org_id = app_org_id() AND user_id = app_user_id());
CREATE POLICY notif_insert ON notifications FOR INSERT WITH CHECK (org_id = app_org_id());
CREATE POLICY notif_update ON notifications FOR UPDATE USING (org_id = app_org_id() AND user_id = app_user_id())
  WITH CHECK (org_id = app_org_id() AND user_id = app_user_id());

-- ---------------------------------------------------------------- audit hash chain + append-only
CREATE FUNCTION audit_hash_input(p audit_log, prev text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(prev, '') || '|' || p.id || '|' || coalesce(p.org_id, '') || '|' || coalesce(p.actor_user_id, '') || '|'
      || p.action || '|' || coalesce(p.target_type, '') || '|' || coalesce(p.target_id, '') || '|'
      || coalesce(p.diff::text, '') || '|' || extract(epoch from p.created_at)::text
$$;

CREATE FUNCTION audit_chain() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE prev text; sc text;
BEGIN
  sc := coalesce(NEW.org_id, 'user:' || coalesce(NEW.actor_user_id, 'system'));
  PERFORM pg_advisory_xact_lock(hashtextextended(sc, 0));
  SELECT hash INTO prev FROM audit_log WHERE scope = sc ORDER BY seq DESC LIMIT 1;
  NEW.prev_hash := prev;
  NEW.hash := encode(sha256(convert_to(audit_hash_input(NEW, prev), 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER audit_chain_trg BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_chain();

CREATE FUNCTION audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('enclave.purge', true) = '1' THEN
    RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER audit_immutable_trg BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_immutable();

-- Re-walks one chain and reports the first row whose hash does not match. Caller must own the scope.
CREATE FUNCTION audit_verify(p_scope text) RETURNS TABLE (ok boolean, checked bigint, first_bad text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r audit_log; prev text := NULL; n bigint := 0; bad text := NULL;
BEGIN
  IF p_scope IS DISTINCT FROM app_org_id() AND p_scope IS DISTINCT FROM ('user:' || app_user_id()) THEN
    RAISE EXCEPTION 'scope not accessible' USING ERRCODE = '42501';
  END IF;
  FOR r IN SELECT * FROM audit_log WHERE scope = p_scope ORDER BY seq LOOP
    n := n + 1;
    IF r.prev_hash IS DISTINCT FROM prev
       OR r.hash IS DISTINCT FROM encode(sha256(convert_to(audit_hash_input(r, prev), 'UTF8')), 'hex') THEN
      bad := r.id; EXIT;
    END IF;
    prev := r.hash;
  END LOOP;
  RETURN QUERY SELECT bad IS NULL, n, bad;
END $$;

-- ---------------------------------------------------------------- invariants
-- A membership/invitation may only reference a system role or one of its own org's roles.
CREATE FUNCTION assert_role_scope() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r_org text;
BEGIN
  SELECT org_id INTO r_org FROM roles WHERE id = NEW.role_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'unknown role' USING ERRCODE = '23503'; END IF;
  IF r_org IS NOT NULL AND r_org <> NEW.org_id THEN
    RAISE EXCEPTION 'role belongs to another organization' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER memberships_role_scope BEFORE INSERT OR UPDATE OF role_id ON memberships FOR EACH ROW EXECUTE FUNCTION assert_role_scope();
CREATE TRIGGER invitations_role_scope BEFORE INSERT OR UPDATE OF role_id ON invitations FOR EACH ROW EXECUTE FUNCTION assert_role_scope();

-- Every active org keeps at least one active owner (checked at COMMIT so multi-step changes can pass through).
CREATE FUNCTION assert_org_has_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE o text; st text;
BEGIN
  o := CASE WHEN TG_OP = 'DELETE' THEN OLD.org_id ELSE NEW.org_id END;
  SELECT status INTO st FROM organizations WHERE id = o;
  IF st = 'active' AND NOT EXISTS (
    SELECT 1 FROM memberships WHERE org_id = o AND role_id = 'role_sys_owner' AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'organization must keep at least one owner' USING ERRCODE = '23514', CONSTRAINT = 'last_owner';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER memberships_owner_invariant
  AFTER INSERT OR UPDATE OR DELETE ON memberships
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION assert_org_has_owner();

-- ---------------------------------------------------------------- ordered purge (never a blind cascade)
CREATE FUNCTION purge_org(p_org text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
  DELETE FROM memberships WHERE org_id = p_org;
  DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE org_id = p_org);
  DELETE FROM roles WHERE org_id = p_org;
  DELETE FROM org_slug_history WHERE org_id = p_org;
  DELETE FROM audit_log WHERE org_id = p_org;
  UPDATE users SET last_org_id = NULL WHERE last_org_id = p_org;
  DELETE FROM organizations WHERE id = p_org;
END $$;

CREATE FUNCTION purge_user(p_user text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user AND status = 'pending_delete' AND delete_after < now()) THEN
    RAISE EXCEPTION 'user is not due for deletion' USING ERRCODE = '42501';
  END IF;
  DELETE FROM sessions WHERE user_id = p_user;
  DELETE FROM email_tokens WHERE user_id = p_user;
  DELETE FROM recovery_codes WHERE user_id = p_user;
  DELETE FROM oauth_accounts WHERE user_id = p_user;
  DELETE FROM notifications WHERE user_id = p_user;
  DELETE FROM memberships WHERE user_id = p_user;
  -- The row stays so authored content and audit entries read "Deleted user" and foreign keys hold.
  UPDATE users SET status = 'deleted', deleted_at = now(), email = ('deleted+' || id || '@invalid.local')::citext,
    display_name = 'Deleted user', password_hash = NULL, totp_secret_enc = NULL, totp_enabled_at = NULL,
    email_otp_enabled = false, preferences = '{}'::jsonb, last_org_id = NULL
  WHERE id = p_user;
END $$;

REVOKE ALL ON FUNCTION purge_org(text), purge_user(text), audit_verify(text) FROM PUBLIC;

-- ---------------------------------------------------------------- grants (enclave_app has no DDL, no BYPASSRLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO enclave_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM enclave_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO enclave_app;
GRANT EXECUTE ON FUNCTION purge_org(text), purge_user(text), audit_verify(text) TO enclave_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO enclave_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO enclave_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO enclave_app;
