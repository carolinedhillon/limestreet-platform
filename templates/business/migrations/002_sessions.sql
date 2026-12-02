CREATE TABLE IF NOT EXISTS business_sessions (
    digest text PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('login', 'member')),
    data jsonb NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS business_sessions_expiry ON business_sessions (expires_at);
