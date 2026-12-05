USE trip_budget_planner;

-- Password recovery: at most one reset challenge per user.
-- Codes are hashed; used_at marks successful consumption.
CREATE TABLE IF NOT EXISTS password_reset_challenges (
    user_id BIGINT NOT NULL PRIMARY KEY,
    code_hash VARCHAR(100) NOT NULL,
    expires_at DATETIME(6) NOT NULL,
    attempts INT NOT NULL DEFAULT 0,
    used_at DATETIME(6) NULL,
    CONSTRAINT fk_password_reset_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);
