CREATE TABLE applications (
    id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    profile text NOT NULL CHECK (profile IN ('experience', 'business', 'intelligent'))
);
