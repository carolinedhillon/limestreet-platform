CREATE TABLE oidc_sessions (
    sid varchar PRIMARY KEY,
    sess json NOT NULL,
    expire timestamp(6) NOT NULL
);

CREATE INDEX oidc_sessions_expire_idx ON oidc_sessions (expire);
