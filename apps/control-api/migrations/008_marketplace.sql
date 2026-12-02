CREATE TABLE marketplace_artifacts (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9.-]{1,63}$'),
  kind text NOT NULL CHECK (kind IN ('skill', 'template')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL CHECK (length(description) <= 2048),
  version text NOT NULL CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK (status IN ('pending', 'approved', 'revoked')),
  approved_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, version)
);

CREATE TABLE marketplace_grants (
  artifact_id text NOT NULL REFERENCES marketplace_artifacts(id) ON DELETE CASCADE,
  application_id text NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  granted boolean NOT NULL,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (artifact_id, application_id)
);

CREATE TABLE marketplace_audit (
  id bigserial PRIMARY KEY,
  artifact_id text,
  application_id text,
  actor text NOT NULL,
  action text NOT NULL CHECK (action IN ('submitted', 'approved', 'revoked', 'granted', 'denied', 'installed')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
