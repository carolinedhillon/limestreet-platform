CREATE TABLE execution_tasks (
  id uuid PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  task_type text NOT NULL,
  task_version integer NOT NULL CHECK (task_version > 0),
  input jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('queued', 'leased', 'succeeded', 'failed', 'cancelled')),
  worker_id text,
  lease_expires_at timestamptz,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX execution_tasks_queue ON execution_tasks (status, created_at)
  WHERE status = 'queued';
CREATE INDEX execution_tasks_lease ON execution_tasks (status, lease_expires_at)
  WHERE status = 'leased';

CREATE TABLE execution_audit (
  id bigserial PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES execution_tasks(id) ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL CHECK (action IN ('submitted', 'leased', 'succeeded', 'failed', 'cancelled')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX execution_audit_task ON execution_audit (task_id, id);
