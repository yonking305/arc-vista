-- ArcVista project type, tags and enabled modules.
-- Run once on an existing database before starting the new server.
ALTER TABLE projects
  ADD COLUMN project_type VARCHAR(16) NULL AFTER kind,
  ADD COLUMN tags JSON NULL AFTER stack,
  ADD COLUMN enabled_modules JSON NULL AFTER tags;
