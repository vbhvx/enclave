-- ---------------------------------------------------------------- API key bootstrap lookup
-- A bearer request arrives with no tenant yet. This returns only the org id for a key prefix; the
-- caller must then prove the full hash inside that org's RLS context.
CREATE FUNCTION api_key_lookup(p_prefix text) RETURNS TABLE (org_id text) LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public, pg_temp AS $$
  SELECT k.org_id FROM api_keys k WHERE k.prefix = p_prefix AND k.revoked_at IS NULL
$$;
REVOKE ALL ON FUNCTION api_key_lookup(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION api_key_lookup(text) TO enclave_app;
