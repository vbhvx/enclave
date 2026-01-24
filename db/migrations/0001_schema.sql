-- 0001_schema: tables, constraints and indexes.
-- Tenancy model: shared schema, org_id on every tenant row. RLS policies live in 0002.

-- ---------------------------------------------------------------- identity
CREATE TABLE users (
  id                    text PRIMARY KEY,
  email                 citext NOT NULL UNIQUE,
  email_verified_at     timestamptz,
  password_hash         text,
  display_name          text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated','pending_delete','deleted')),
  totp_secret_enc       text,
  totp_enabled_at       timestamptz,
  email_otp_enabled     boolean NOT NULL DEFAULT false,
  locale                text NOT NULL DEFAULT 'en',
  timezone              text NOT NULL DEFAULT 'UTC',
  preferences           jsonb NOT NULL DEFAULT '{}'::jsonb,
  onboarding_step       text NOT NULL DEFAULT 'profile',
  onboarding_done_at    timestamptz,
  last_org_id           text,
  failed_login_count    int NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  deactivated_at        timestamptz,
  delete_after          timestamptz,
  deleted_at            timestamptz
);

CREATE TABLE oauth_accounts (
  id                    text PRIMARY KEY,
  user_id               text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider              text NOT NULL CHECK (provider IN ('google','github')),
  provider_account_id   text NOT NULL,
  email                 citext,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_account_id)
);
CREATE INDEX oauth_accounts_user_idx ON oauth_accounts(user_id);

CREATE TABLE sessions (
  id                    text PRIMARY KEY,
  user_id               text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  token_hash            text NOT NULL UNIQUE,
  mfa_pending           boolean NOT NULL DEFAULT false,
  ip                    text,
  user_agent            text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  last_seen_at          timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL,
  reauth_at             timestamptz,
  revoked_at            timestamptz
);
CREATE INDEX sessions_user_active_idx ON sessions(user_id) WHERE revoked_at IS NULL;

CREATE TABLE email_tokens (
  id                    text PRIMARY KEY,
  user_id               text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  purpose               text NOT NULL CHECK (purpose IN ('verify','reset','otp','reactivate')),
  token_hash            text NOT NULL,
  attempts              int NOT NULL DEFAULT 0,
  expires_at            timestamptz NOT NULL,
  consumed_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_tokens_lookup_idx ON email_tokens(purpose, token_hash);
CREATE INDEX email_tokens_user_idx ON email_tokens(user_id, purpose);

CREATE TABLE recovery_codes (
  id                    text PRIMARY KEY,
  user_id               text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  code_hash             text NOT NULL,
  used_at               timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recovery_codes_user_idx ON recovery_codes(user_id) WHERE used_at IS NULL;

-- ---------------------------------------------------------------- plans
CREATE TABLE plans (
  id                    text PRIMARY KEY,
  key                   text NOT NULL UNIQUE CHECK (key IN ('free','team','scale')),
  name                  text NOT NULL,
  price_cents           int NOT NULL CHECK (price_cents >= 0),
  sort                  int NOT NULL,
  limits                jsonb NOT NULL
);

-- ---------------------------------------------------------------- organizations
CREATE TABLE organizations (
  id                    text PRIMARY KEY,
  slug                  text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  plan_id               text NOT NULL REFERENCES plans(id),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','pending_delete')),
  is_sandbox            boolean NOT NULL DEFAULT false,
  created_by            text REFERENCES users(id) ON DELETE RESTRICT,
  slug_changed_at       timestamptz,
  version               int NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  archived_at           timestamptz,
  delete_after          timestamptz
);
CREATE INDEX organizations_created_by_idx ON organizations(created_by);

CREATE TABLE org_slug_history (
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  old_slug              text NOT NULL UNIQUE,
  changed_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX org_slug_history_org_idx ON org_slug_history(org_id);

-- ---------------------------------------------------------------- rbac
CREATE TABLE roles (
  id                    text PRIMARY KEY,
  org_id                text REFERENCES organizations(id) ON DELETE RESTRICT,
  key                   text NOT NULL CHECK (key ~ '^[a-z0-9_]{2,40}$'),
  name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  description           text,
  is_system             boolean NOT NULL DEFAULT false,
  rank                  int NOT NULL CHECK (rank BETWEEN 1 AND 1000),
  version               int NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((is_system AND org_id IS NULL) OR (NOT is_system AND org_id IS NOT NULL))
);
CREATE UNIQUE INDEX roles_scope_key_idx ON roles (coalesce(org_id, ''), key);
CREATE INDEX roles_org_idx ON roles(org_id);

CREATE TABLE role_permissions (
  role_id               text NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  permission            text NOT NULL,
  PRIMARY KEY (role_id, permission)
);

CREATE TABLE memberships (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id               text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id               text NOT NULL REFERENCES roles(id),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  version               int NOT NULL DEFAULT 1,
  joined_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
);
CREATE INDEX memberships_user_idx ON memberships(user_id);
CREATE INDEX memberships_org_role_idx ON memberships(org_id, role_id);

CREATE TABLE invitations (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  email                 citext NOT NULL,
  role_id               text NOT NULL REFERENCES roles(id),
  token_hash            text NOT NULL UNIQUE,
  invited_by            text REFERENCES users(id) ON DELETE RESTRICT,
  status                text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked','expired')),
  expires_at            timestamptz NOT NULL,
  resend_count          int NOT NULL DEFAULT 0,
  last_sent_at          timestamptz NOT NULL DEFAULT now(),
  created_at            timestamptz NOT NULL DEFAULT now(),
  accepted_at           timestamptz,
  accepted_by           text REFERENCES users(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX invitations_one_pending_idx ON invitations(org_id, email) WHERE status = 'pending';
CREATE INDEX invitations_org_status_idx ON invitations(org_id, status);

-- ---------------------------------------------------------------- limits & billing (simulated)
CREATE TABLE subscriptions (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE RESTRICT,
  plan_id               text NOT NULL REFERENCES plans(id),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','canceling','canceled')),
  period_start          timestamptz NOT NULL,
  period_end            timestamptz NOT NULL,
  cancel_at_period_end  boolean NOT NULL DEFAULT false,
  pending_plan_id       text REFERENCES plans(id),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE usage_counters (
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  metric                text NOT NULL CHECK (metric IN ('boards','members','cards')),
  current_value         int NOT NULL DEFAULT 0 CHECK (current_value >= 0),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, metric)
);

CREATE TABLE usage_events (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  metric                text NOT NULL CHECK (metric IN ('boards','members','cards','api_requests')),
  quantity              int NOT NULL CHECK (quantity >= 0),
  occurred_at           timestamptz NOT NULL,
  idempotency_key       text NOT NULL,
  UNIQUE (org_id, idempotency_key)
);
CREATE INDEX usage_events_idx ON usage_events(org_id, metric, occurred_at);

CREATE TABLE usage_period_totals (
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  metric                text NOT NULL,
  period_start          date NOT NULL,
  total                 bigint NOT NULL DEFAULT 0 CHECK (total >= 0),
  PRIMARY KEY (org_id, metric, period_start)
);

CREATE TABLE invoices (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  number                text NOT NULL UNIQUE,
  plan_id               text NOT NULL REFERENCES plans(id),
  amount_cents          int NOT NULL CHECK (amount_cents >= 0),
  status                text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','void')),
  period_start          timestamptz NOT NULL,
  period_end            timestamptz NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_org_idx ON invoices(org_id, created_at DESC);

-- Billing is simulated: only a user-chosen label is stored, never card data.
CREATE TABLE payment_methods (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  label                 text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  is_default            boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_methods_org_idx ON payment_methods(org_id);

-- ---------------------------------------------------------------- api keys
CREATE TABLE api_keys (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name                  text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  prefix                text NOT NULL UNIQUE,
  key_hash              text NOT NULL UNIQUE,
  scopes                text[] NOT NULL DEFAULT '{}',
  created_by            text REFERENCES users(id) ON DELETE RESTRICT,
  created_at            timestamptz NOT NULL DEFAULT now(),
  last_used_at          timestamptz,
  revoked_at            timestamptz
);
CREATE INDEX api_keys_org_idx ON api_keys(org_id);

-- ---------------------------------------------------------------- audit (append-only, hash chained)
CREATE TABLE audit_log (
  seq                   bigserial PRIMARY KEY,
  id                    text NOT NULL UNIQUE,
  org_id                text REFERENCES organizations(id) ON DELETE RESTRICT,
  actor_user_id         text REFERENCES users(id) ON DELETE RESTRICT,
  action                text NOT NULL,
  target_type           text,
  target_id             text,
  diff                  jsonb,
  ip                    text,
  request_id            text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  scope                 text GENERATED ALWAYS AS (coalesce(org_id, 'user:' || coalesce(actor_user_id, 'system'))) STORED,
  prev_hash             text,
  hash                  text
);
CREATE INDEX audit_log_org_created_idx ON audit_log(org_id, created_at DESC);
CREATE INDEX audit_log_org_action_idx ON audit_log(org_id, action, created_at DESC);
CREATE INDEX audit_log_scope_seq_idx ON audit_log(scope, seq DESC);

-- ---------------------------------------------------------------- notifications, outbox, dev mail
CREATE TABLE notifications (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id               text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind                  text NOT NULL,
  title                 text NOT NULL,
  body                  text,
  payload               jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at               timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(org_id, user_id, created_at DESC);

CREATE TABLE outbox (
  id                    text PRIMARY KEY,
  topic                 text NOT NULL,
  org_id                text,
  payload               jsonb NOT NULL,
  sequence              bigserial,
  available_at          timestamptz NOT NULL DEFAULT now(),
  attempts              int NOT NULL DEFAULT 0,
  last_error            text,
  leased_until          timestamptz,
  processed_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_pending_idx ON outbox(available_at) WHERE processed_at IS NULL;

-- Mail captured when no email provider is configured (development only).
CREATE TABLE dev_mail (
  id                    text PRIMARY KEY,
  to_email              text NOT NULL,
  subject               text NOT NULL,
  body_text             text NOT NULL,
  link                  text,
  created_at            timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- inbox / support
CREATE TABLE threads (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  kind                  text NOT NULL CHECK (kind IN ('team','support')),
  subject               text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 140),
  status                text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by            text REFERENCES users(id) ON DELETE RESTRICT,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX threads_org_idx ON threads(org_id, updated_at DESC);

CREATE TABLE messages (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  thread_id             text NOT NULL REFERENCES threads(id) ON DELETE RESTRICT,
  author_user_id        text REFERENCES users(id) ON DELETE RESTRICT,
  is_system             boolean NOT NULL DEFAULT false,
  body                  text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_thread_idx ON messages(org_id, thread_id, created_at);

-- ---------------------------------------------------------------- host demo ("Boards")
CREATE TABLE demo_boards (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  title                 text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  created_by            text REFERENCES users(id) ON DELETE RESTRICT,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX demo_boards_org_idx ON demo_boards(org_id, created_at DESC);

CREATE TABLE demo_cards (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  board_id              text NOT NULL REFERENCES demo_boards(id) ON DELETE RESTRICT,
  title                 text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  column_key            text NOT NULL DEFAULT 'todo' CHECK (column_key IN ('todo','doing','done')),
  created_by            text REFERENCES users(id) ON DELETE RESTRICT,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX demo_cards_board_idx ON demo_cards(org_id, board_id);

-- ---------------------------------------------------------------- isolation console
-- Canary rows hold a known secret per org so probes can prove it never crosses a tenant boundary.
CREATE TABLE isolation_canaries (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  secret                text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id)
);

CREATE TABLE probe_runs (
  id                    text PRIMARY KEY,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  org_a                 text NOT NULL,
  org_b                 text NOT NULL,
  mode                  text NOT NULL DEFAULT 'enforced' CHECK (mode IN ('enforced','control')),
  status                text NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
  started_by            text REFERENCES users(id) ON DELETE RESTRICT,
  total                 int NOT NULL DEFAULT 0,
  passed                int NOT NULL DEFAULT 0,
  created_at            timestamptz NOT NULL DEFAULT now(),
  finished_at           timestamptz
);
CREATE INDEX probe_runs_org_idx ON probe_runs(org_id, created_at DESC);

CREATE TABLE probe_results (
  id                    text PRIMARY KEY,
  run_id                text NOT NULL REFERENCES probe_runs(id) ON DELETE RESTRICT,
  org_id                text NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  position              int NOT NULL,
  probe_key             text NOT NULL,
  title                 text NOT NULL,
  expected              text NOT NULL,
  actual                text NOT NULL,
  passed                boolean NOT NULL,
  denial_source         text NOT NULL CHECK (denial_source IN ('rls','api_guard','none')),
  detail                text
);
CREATE INDEX probe_results_run_idx ON probe_results(org_id, run_id, position);
