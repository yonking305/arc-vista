-- ArcVista Platform v1.0.0 · MySQL schema
CREATE DATABASE IF NOT EXISTS arcvista
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE arcvista;

CREATE TABLE IF NOT EXISTS projects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug VARCHAR(64) NOT NULL,
  name VARCHAR(160) NOT NULL,
  kind VARCHAR(64) NOT NULL DEFAULT 'unknown',
  owner_name VARCHAR(64) NOT NULL DEFAULT '',
  status ENUM('ok', 'warn', 'risk', 'idle') NOT NULL DEFAULT 'idle',
  repo_url VARCHAR(500) NULL,
  stack JSON NULL,
  project_type VARCHAR(16) NULL,
  tags JSON NULL,
  enabled_modules JSON NULL,
  latest_snapshot_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_projects_slug (slug),
  KEY idx_projects_updated (updated_at)
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  version VARCHAR(32) NOT NULL,
  commit_sha VARCHAR(64) NULL,
  file_path VARCHAR(500) NULL,
  health TINYINT UNSIGNED NULL,
  endpoint_count INT UNSIGNED NULL,
  module_count INT UNSIGNED NULL,
  risk_count INT UNSIGNED NULL,
  coverage TINYINT UNSIGNED NULL,
  payload JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_snapshots_project_version (project_id, version),
  KEY idx_snapshots_project_created (project_id, created_at),
  CONSTRAINT fk_snapshots_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS requirements (
  id VARCHAR(32) NOT NULL,
  project_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(240) NOT NULL,
  stage ENUM('分析', '设计', '开发', '评审', '验收', '上线') NOT NULL DEFAULT '分析',
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  owner_name VARCHAR(64) NOT NULL DEFAULT '',
  started_at DATETIME NULL,
  target_at DATETIME NULL,
  estimated_finish_at DATETIME NULL,
  blocked_reason VARCHAR(500) NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'manual',
  last_activity_at DATETIME NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_requirements_project (project_id),
  KEY idx_requirements_target (target_at),
  CONSTRAINT fk_requirements_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE = InnoDB;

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

CREATE TABLE IF NOT EXISTS plugin_catalog (
  id VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  version VARCHAR(32) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'analysis',
  description VARCHAR(500) NOT NULL DEFAULT '',
  PRIMARY KEY (id)
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS project_plugins (
  project_id BIGINT UNSIGNED NOT NULL,
  plugin_id VARCHAR(64) NOT NULL,
  version VARCHAR(32) NULL,
  state ENUM('enabled', 'disabled', 'missing', 'config') NOT NULL DEFAULT 'missing',
  config JSON NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id, plugin_id),
  CONSTRAINT fk_project_plugins_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE,
  CONSTRAINT fk_project_plugins_plugin FOREIGN KEY (plugin_id) REFERENCES plugin_catalog (id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE IF NOT EXISTS sync_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(120) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  last_used_at DATETIME NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_sync_tokens_hash (token_hash)
) ENGINE = InnoDB;
