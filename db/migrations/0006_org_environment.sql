-- 0006: initial configuration captured during onboarding (workspace region and environment).
ALTER TABLE organizations
  ADD COLUMN region text NOT NULL DEFAULT 'primary' CHECK (region IN ('primary')),
  ADD COLUMN environment text NOT NULL DEFAULT 'production' CHECK (environment IN ('development','staging','production'));
