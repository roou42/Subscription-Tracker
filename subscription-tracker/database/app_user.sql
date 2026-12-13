
CREATE USER IF NOT EXISTS 'subscriptions_app'@'%' IDENTIFIED BY 'Ysk5%sU7sf';
GRANT SELECT, INSERT, UPDATE, DELETE ON subscription_tracker.* TO 'subscriptions_app'@'%';
FLUSH PRIVILEGES;

-- Check:  SHOW GRANTS FOR 'subscriptions_app'@'%';
