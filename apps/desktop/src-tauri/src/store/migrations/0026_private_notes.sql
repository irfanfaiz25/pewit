-- A private note (D-199): only the person sees it. Agents, links and copies made of notes leave it out.
ALTER TABLE notes ADD COLUMN private INTEGER NOT NULL DEFAULT 0 CHECK (private IN (0, 1));
