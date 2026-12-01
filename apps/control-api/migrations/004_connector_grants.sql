CREATE TABLE connector_grants (
  application_id text NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  connector_id text NOT NULL,
  secret_ref text,
  scopes text[] NOT NULL,
  expires_at timestamptz,
  PRIMARY KEY (application_id, connector_id),
  CONSTRAINT connector_grants_connector CHECK (connector_id IN ('github-repository', 'azure-storage')),
  CONSTRAINT connector_grants_secret_ref CHECK (
    secret_ref IS NULL OR secret_ref ~ '^[A-Z][A-Z0-9_]{2,127}$'
  )
);
