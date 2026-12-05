-- Personal savings jars on shared trips: a person's own jar target (and monthly plan).
-- Without a row, a person's target is an equal share of the trip's savings goal.
-- (With spring.jpa.hibernate.ddl-auto=update, Hibernate creates this table itself.)
CREATE TABLE IF NOT EXISTS savings_member_targets (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    trip_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    target_amount DECIMAL(12, 2) NOT NULL,
    planned_monthly_contribution DECIMAL(12, 2) NULL,
    CONSTRAINT uq_savings_member_target UNIQUE (trip_id, user_id),
    CONSTRAINT fk_savings_member_target_trip FOREIGN KEY (trip_id) REFERENCES trips (id) ON DELETE CASCADE,
    CONSTRAINT chk_savings_member_target_amount CHECK (target_amount > 0)
);
