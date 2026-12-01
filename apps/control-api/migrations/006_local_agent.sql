CREATE TABLE agent_devices (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  public_key text NOT NULL,
  credential_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  revoked_at timestamptz
);

CREATE TABLE agent_consents (
  id bigserial PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES agent_devices(id) ON DELETE CASCADE,
  task_type text NOT NULL,
  granted boolean NOT NULL,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (device_id, task_type)
);

CREATE TABLE agent_jobs (
  id uuid PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES agent_devices(id) ON DELETE CASCADE,
  task_type text NOT NULL,
  task_version integer NOT NULL CHECK (task_version > 0),
  input jsonb NOT NULL,
  signature text,
  status text NOT NULL CHECK (status IN ('pending-consent', 'queued', 'delivered', 'succeeded', 'failed', 'revoked')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE agent_audit (
  id bigserial PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES agent_devices(id) ON DELETE CASCADE,
  job_id uuid REFERENCES agent_jobs(id) ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
