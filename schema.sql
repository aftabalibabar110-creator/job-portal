-- Job Portal schema (MySQL 8+ / MariaDB 10.5+)
-- The server runs this automatically on startup (src/db.js), so running it by hand is optional.

CREATE DATABASE IF NOT EXISTS job_portal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE job_portal;

-- Every person who can log in. "role" decides what they may do.
CREATE TABLE IF NOT EXISTS users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(190) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  role          ENUM('admin','employer','candidate') NOT NULL,
  is_active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

-- Company profile (one per employer user)
CREATE TABLE IF NOT EXISTS employers (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id      INT UNSIGNED NOT NULL,
  company_name VARCHAR(160) NOT NULL,
  website      VARCHAR(255) NULL,
  description  TEXT NULL,
  location     VARCHAR(120) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_employers_user (user_id),
  CONSTRAINT fk_employers_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Job seeker profile (one per candidate user)
CREATE TABLE IF NOT EXISTS candidates (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  phone      VARCHAR(30)  NULL,
  headline   VARCHAR(160) NULL,
  skills     VARCHAR(500) NULL,       -- comma separated, e.g. "node,mysql,react"
  location   VARCHAR(120) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_candidates_user (user_id),
  CONSTRAINT fk_candidates_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Uploaded resume files (a candidate can keep several)
CREATE TABLE IF NOT EXISTS resumes (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  candidate_id  INT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name   VARCHAR(100) NOT NULL,   -- random file name on disk
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INT UNSIGNED NOT NULL,
  is_default    TINYINT(1)   NOT NULL DEFAULT 0,
  uploaded_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_resumes_candidate (candidate_id),
  CONSTRAINT fk_resumes_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Job listings posted by employers
CREATE TABLE IF NOT EXISTS jobs (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  employer_id      INT UNSIGNED NOT NULL,
  title            VARCHAR(160) NOT NULL,
  description      TEXT NOT NULL,
  location         VARCHAR(120) NULL,
  job_type         ENUM('full_time','part_time','contract','internship','remote') NOT NULL DEFAULT 'full_time',
  experience_level ENUM('entry','mid','senior') NOT NULL DEFAULT 'entry',
  salary_min       INT UNSIGNED NULL,
  salary_max       INT UNSIGNED NULL,
  skills           VARCHAR(500) NULL,
  status           ENUM('open','closed') NOT NULL DEFAULT 'open',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_jobs_employer (employer_id),
  KEY idx_jobs_status_created (status, created_at),
  FULLTEXT KEY ft_jobs_search (title, description, skills),
  CONSTRAINT fk_jobs_employer FOREIGN KEY (employer_id) REFERENCES employers(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- A candidate applying to a job (only once per job)
CREATE TABLE IF NOT EXISTS applications (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  job_id       INT UNSIGNED NOT NULL,
  candidate_id INT UNSIGNED NOT NULL,
  resume_id    INT UNSIGNED NULL,
  cover_letter TEXT NULL,
  status       ENUM('applied','reviewing','shortlisted','interview','offered','rejected','withdrawn') NOT NULL DEFAULT 'applied',
  applied_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_application_once (job_id, candidate_id),
  KEY idx_applications_candidate (candidate_id),
  KEY idx_applications_status (status),
  CONSTRAINT fk_app_job       FOREIGN KEY (job_id)       REFERENCES jobs(id)       ON DELETE CASCADE,
  CONSTRAINT fk_app_candidate FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE,
  CONSTRAINT fk_app_resume    FOREIGN KEY (resume_id)    REFERENCES resumes(id)    ON DELETE SET NULL
) ENGINE=InnoDB;

-- Every status change, so candidates can track progress over time
CREATE TABLE IF NOT EXISTS application_status_history (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  application_id INT UNSIGNED NOT NULL,
  status         VARCHAR(20)  NOT NULL,
  note           VARCHAR(500) NULL,
  changed_by     INT UNSIGNED NULL,
  changed_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_history_application (application_id),
  CONSTRAINT fk_history_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- In-app notifications (employer gets one per new application, candidate gets one per status change)
CREATE TABLE IF NOT EXISTS notifications (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  type       VARCHAR(40)  NOT NULL,
  message    VARCHAR(500) NOT NULL,
  link       VARCHAR(255) NULL,
  is_read    TINYINT(1)   NOT NULL DEFAULT 0,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_user (user_id, is_read, created_at),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
