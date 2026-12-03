-- Add workflow change storage to an existing ArcVista MySQL database.
-- Safe to run once; schema.sql already contains the table for fresh installs.
USE arcvista;

CREATE TABLE IF NOT EXISTS workflow_changes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  change_key VARCHAR(200) NOT NULL,
  requirement_id VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  title VARCHAR(240) NOT NULL,
  summary VARCHAR(500) NULL,
  workflow VARCHAR(32) NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  phase VARCHAR(32) NOT NULL DEFAULT 'unknown',
  owner_name VARCHAR(64) NOT NULL DEFAULT '',
  started_at DATETIME NULL,
  target_at DATETIME NULL,
  estimated_finish_at DATETIME NULL,
  completed_at DATETIME NULL,
  last_activity_at DATETIME NULL,
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  acceptance_total INT UNSIGNED NOT NULL DEFAULT 0,
  acceptance_passed INT UNSIGNED NOT NULL DEFAULT 0,
  blocked_reason VARCHAR(500) NULL,
  capabilities JSON NULL,
  progress_source VARCHAR(32) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_workflow_changes_project_key (project_id, change_key),
  KEY idx_workflow_changes_status (status),
  KEY idx_workflow_changes_started (started_at),
  KEY idx_workflow_changes_completed (completed_at),
  CONSTRAINT fk_workflow_changes_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE = InnoDB;
