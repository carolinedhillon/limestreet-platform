ALTER TABLE applications ADD COLUMN kind text;
UPDATE applications SET kind = CASE WHEN backend THEN 'application' ELSE 'page' END;
ALTER TABLE applications ALTER COLUMN kind SET NOT NULL;
ALTER TABLE applications ADD CONSTRAINT applications_kind_check CHECK (kind IN ('page', 'application') AND backend = (kind = 'application'));
