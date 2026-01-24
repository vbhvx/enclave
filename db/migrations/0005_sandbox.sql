-- 0005_sandbox: two system-owned sandbox tenants with synthetic data. The Isolation Console probes against
-- them so any signed-in developer can test "tenant A cannot read tenant B" without touching real orgs.
-- Runs as the migrator (BYPASSRLS).

INSERT INTO users (id, email, display_name, status, email_verified_at)
VALUES ('usr_system', 'system@enclave.invalid', 'Enclave system', 'active', now());

INSERT INTO organizations (id, slug, name, plan_id, status, is_sandbox, created_by) VALUES
  ('org_sandbox_northwind', 'sandbox-northwind', 'Northwind (sandbox)', 'plan_free', 'active', true, 'usr_system'),
  ('org_sandbox_contoso',   'sandbox-contoso',   'Contoso (sandbox)',   'plan_free', 'active', true, 'usr_system');

INSERT INTO subscriptions (id, org_id, plan_id, period_start, period_end)
SELECT 'sub_' || id, id, 'plan_free', now(), now() + interval '100 years' FROM organizations WHERE is_sandbox;

INSERT INTO memberships (id, org_id, user_id, role_id)
SELECT 'mem_' || id, id, 'usr_system', 'role_sys_owner' FROM organizations WHERE is_sandbox;

INSERT INTO usage_counters (org_id, metric, current_value)
SELECT o.id, m.metric, CASE m.metric WHEN 'members' THEN 1 WHEN 'boards' THEN 2 ELSE 4 END
FROM organizations o CROSS JOIN (VALUES ('boards'),('members'),('cards')) AS m(metric) WHERE o.is_sandbox;

INSERT INTO demo_boards (id, org_id, title, created_by) VALUES
  ('brd_sbx_nw_1', 'org_sandbox_northwind', 'Northwind roadmap', 'usr_system'),
  ('brd_sbx_nw_2', 'org_sandbox_northwind', 'Northwind support queue', 'usr_system'),
  ('brd_sbx_ct_1', 'org_sandbox_contoso',   'Contoso launch plan', 'usr_system'),
  ('brd_sbx_ct_2', 'org_sandbox_contoso',   'Contoso hiring', 'usr_system');

INSERT INTO demo_cards (id, org_id, board_id, title, column_key, created_by) VALUES
  ('crd_sbx_nw_1', 'org_sandbox_northwind', 'brd_sbx_nw_1', 'Ship SSO', 'doing', 'usr_system'),
  ('crd_sbx_nw_2', 'org_sandbox_northwind', 'brd_sbx_nw_1', 'Renew vendor contract', 'todo', 'usr_system'),
  ('crd_sbx_nw_3', 'org_sandbox_northwind', 'brd_sbx_nw_2', 'Refund request #4412', 'todo', 'usr_system'),
  ('crd_sbx_nw_4', 'org_sandbox_northwind', 'brd_sbx_nw_2', 'Escalation: payroll export', 'done', 'usr_system'),
  ('crd_sbx_ct_1', 'org_sandbox_contoso',   'brd_sbx_ct_1', 'Press embargo list', 'todo', 'usr_system'),
  ('crd_sbx_ct_2', 'org_sandbox_contoso',   'brd_sbx_ct_1', 'Pricing sign-off', 'doing', 'usr_system'),
  ('crd_sbx_ct_3', 'org_sandbox_contoso',   'brd_sbx_ct_2', 'Offer letter: senior engineer', 'todo', 'usr_system'),
  ('crd_sbx_ct_4', 'org_sandbox_contoso',   'brd_sbx_ct_2', 'Reference check notes', 'doing', 'usr_system');

INSERT INTO isolation_canaries (id, org_id, secret) VALUES
  ('can_sbx_nw', 'org_sandbox_northwind', 'canary-northwind-7f3a91c2'),
  ('can_sbx_ct', 'org_sandbox_contoso',   'canary-contoso-b04e55d8');
