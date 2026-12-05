ALTER TABLE applications ADD COLUMN backend boolean;
UPDATE applications SET backend = profile <> 'experience';
ALTER TABLE applications ALTER COLUMN backend SET NOT NULL;
ALTER TABLE applications DROP COLUMN profile;
