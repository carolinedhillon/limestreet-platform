CREATE TABLE access_audit (
  id bigserial PRIMARY KEY,
  actor_subject text NOT NULL,
  actor_name text NOT NULL,
  action text NOT NULL CHECK (action IN ('invited', 'assigned', 'removed')),
  service_principal_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  principal_name text NOT NULL,
  role_value text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX access_audit_recent ON access_audit (created_at DESC);
