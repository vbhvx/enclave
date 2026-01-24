-- 0004_job_functions: cross-tenant work for scheduled jobs, exposed as narrow SECURITY DEFINER functions
-- so the worker can run as enclave_app (no BYPASSRLS) like everything else.

CREATE FUNCTION expire_invitations() RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  UPDATE invitations SET status = 'expired' WHERE status = 'pending' AND expires_at <= now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Terminal invitations are removed 30 days after they ended; expired sessions and consumed tokens after 30 days.
CREATE FUNCTION purge_stale_rows() RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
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
  RETURN n;
END $$;

CREATE FUNCTION jobs_due_purges() RETURNS TABLE (kind text, id text) LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public, pg_temp AS $$
  SELECT 'org'::text, o.id FROM organizations o WHERE o.status = 'pending_delete' AND o.delete_after < now()
  UNION ALL
  SELECT 'user'::text, u.id FROM users u WHERE u.status = 'pending_delete' AND u.delete_after < now()
$$;

CREATE FUNCTION jobs_due_subscriptions() RETURNS TABLE (org_id text) LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public, pg_temp AS $$
  SELECT s.org_id FROM subscriptions s JOIN organizations o ON o.id = s.org_id WHERE s.period_end < now() AND o.status <> 'pending_delete'
$$;

CREATE FUNCTION jobs_active_orgs() RETURNS TABLE (org_id text) LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public, pg_temp AS $$
  SELECT id FROM organizations WHERE status <> 'pending_delete'
$$;

REVOKE ALL ON FUNCTION expire_invitations(), purge_stale_rows(), jobs_due_purges(), jobs_due_subscriptions(), jobs_active_orgs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION expire_invitations(), purge_stale_rows(), jobs_due_purges(), jobs_due_subscriptions(), jobs_active_orgs() TO enclave_app;
