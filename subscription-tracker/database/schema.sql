-- Subscription Tracker: MySQL schema
-- Run with:  mysql -u root -p < database/schema.sql

CREATE DATABASE IF NOT EXISTS subscription_tracker;
USE subscription_tracker;

-- Drop in dependency order so the script can be re-run
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS subscriptions;
DROP TABLE IF EXISTS payment_methods;
DROP TABLE IF EXISTS billing_cycles;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
  user_id       INT AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE categories (
  category_id INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(50) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE billing_cycles (
  cycle_id        INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(30) NOT NULL UNIQUE,
  months_interval TINYINT NOT NULL            -- 1 = monthly, 12 = yearly
) ENGINE=InnoDB;

CREATE TABLE payment_methods (
  method_id   INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  label       VARCHAR(50) NOT NULL,           -- e.g. "Visa ending 4242"
  method_type ENUM('credit','debit','paypal','bank','other') NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  INDEX idx_pm_user_label (user_id, label)
) ENGINE=InnoDB;

CREATE TABLE subscriptions (
  subscription_id   INT AUTO_INCREMENT PRIMARY KEY,
  user_id           INT NOT NULL,
  category_id       INT NOT NULL,
  cycle_id          INT NOT NULL,
  method_id         INT NULL,
  service_name      VARCHAR(100) NOT NULL,
  price             DECIMAL(8,2) NOT NULL,
  start_date        DATE NOT NULL,
  next_renewal_date DATE NOT NULL,
  status            ENUM('active','paused','cancelled') NOT NULL DEFAULT 'active',
  notes             VARCHAR(255),
  version           INT NOT NULL DEFAULT 1,   -- optimistic-locking counter, +1 on every change
  FOREIGN KEY (user_id)     REFERENCES users(user_id)             ON DELETE CASCADE,
  FOREIGN KEY (category_id) REFERENCES categories(category_id),
  FOREIGN KEY (cycle_id)    REFERENCES billing_cycles(cycle_id),
  FOREIGN KEY (method_id)   REFERENCES payment_methods(method_id) ON DELETE SET NULL,
  INDEX idx_user_renewal (user_id, next_renewal_date)
) ENGINE=InnoDB;

CREATE TABLE payments (
  payment_id      INT AUTO_INCREMENT PRIMARY KEY,
  subscription_id INT NOT NULL,
  amount          DECIMAL(8,2) NOT NULL,
  paid_on         DATE NOT NULL,
  FOREIGN KEY (subscription_id) REFERENCES subscriptions(subscription_id) ON DELETE CASCADE
  -- (MySQL creates the index on subscription_id that this foreign key needs)
) ENGINE=InnoDB;
