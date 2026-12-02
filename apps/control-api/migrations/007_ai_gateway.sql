CREATE TABLE ai_model_allowlist (
  model_id text PRIMARY KEY,
  provider text NOT NULL,
  status text NOT NULL CHECK (status IN ('enabled', 'disabled')),
  input_limit integer NOT NULL CHECK (input_limit > 0),
  output_limit integer NOT NULL CHECK (output_limit > 0)
);

CREATE TABLE ai_budget (
  application_id text PRIMARY KEY REFERENCES applications(id) ON DELETE CASCADE,
  max_requests integer NOT NULL CHECK (max_requests >= 0),
  max_input_tokens integer NOT NULL CHECK (max_input_tokens >= 0),
  max_output_tokens integer NOT NULL CHECK (max_output_tokens >= 0),
  requests_used integer NOT NULL DEFAULT 0 CHECK (requests_used >= 0),
  input_tokens_used integer NOT NULL DEFAULT 0 CHECK (input_tokens_used >= 0),
  output_tokens_used integer NOT NULL DEFAULT 0 CHECK (output_tokens_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_tool_policy (
  application_id text NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  tool_name text NOT NULL,
  allowed boolean NOT NULL,
  PRIMARY KEY (application_id, tool_name)
);

CREATE TABLE ai_evaluations (
  id uuid PRIMARY KEY,
  application_id text NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  model_id text NOT NULL REFERENCES ai_model_allowlist(model_id),
  name text NOT NULL,
  prompt text NOT NULL,
  expected text NOT NULL,
  actual text,
  status text NOT NULL CHECK (status IN ('pending', 'passed', 'failed')),
  score numeric(5,4) NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_gateway_audit (
  id bigserial PRIMARY KEY,
  application_id text NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  model_id text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
