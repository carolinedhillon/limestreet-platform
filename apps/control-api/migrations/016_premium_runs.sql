CREATE TABLE premium_runs (
  id uuid PRIMARY KEY,
  batch_id text NOT NULL UNIQUE,
  requested_count integer NOT NULL CHECK (requested_count BETWEEN 1 AND 5000),
  actor_subject text NOT NULL,
  actor_name text NOT NULL,
  reviewed_by_subject text,
  reviewed_by_name text,
  reviewed_at timestamptz,
  status text NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'uncertain', 'acknowledged')),
  stage text NOT NULL,
  update_id text,
  received integer,
  validated integer,
  rejected integer,
  events jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX premium_runs_single_active ON premium_runs ((true))
  WHERE status IN ('running', 'uncertain');
