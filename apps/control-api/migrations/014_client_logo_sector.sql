ALTER TABLE client_logos ADD COLUMN sector text NOT NULL DEFAULT 'other' CHECK (sector IN ('banking', 'insurance', 'other'));

UPDATE client_logos SET sector = 'banking' WHERE lower(name) IN ('hsbc', 'citi', 'natwest');
UPDATE client_logos SET sector = 'insurance' WHERE lower(name) IN ('lockton', 'qbe', 'standard life', 'hiscox', 'aviva', 'intact', 'tryg');
