CREATE TABLE external_guests (
  id uuid PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  invite_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'active', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  redeemed_at timestamptz,
  revoked_at timestamptz
);

CREATE TABLE external_guest_sessions (
  id uuid PRIMARY KEY,
  guest_id uuid NOT NULL REFERENCES external_guests(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX external_guest_sessions_active
  ON external_guest_sessions (guest_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE external_guest_audit (
  id bigserial PRIMARY KEY,
  guest_id uuid NOT NULL REFERENCES external_guests(id) ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL CHECK (action IN ('invited', 'redeemed', 'revoked', 'expired', 'accessed')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
