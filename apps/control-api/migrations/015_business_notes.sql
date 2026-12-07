CREATE TABLE IF NOT EXISTS business_notes (
    id uuid PRIMARY KEY,
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT now()
);
