-- Add SDD delivery fields to an existing ArcVista MySQL database.
USE arcvista;

ALTER TABLE requirements
  ADD COLUMN started_at DATETIME NULL AFTER owner_name,
  ADD COLUMN target_at DATETIME NULL AFTER started_at,
  ADD COLUMN estimated_finish_at DATETIME NULL AFTER target_at,
  ADD COLUMN blocked_reason VARCHAR(500) NULL AFTER estimated_finish_at,
  ADD COLUMN source VARCHAR(32) NOT NULL DEFAULT 'manual' AFTER blocked_reason,
  ADD COLUMN last_activity_at DATETIME NULL AFTER source,
  ADD KEY idx_requirements_target (target_at);
