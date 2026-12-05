-- UC11 "Mark as booked": links an itinerary item to the actual expense recorded for it.
-- Run before starting the updated backend. (With spring.jpa.hibernate.ddl-auto=update, Hibernate
-- adds the column itself; then this only needs to run on databases where it didn't.)
ALTER TABLE itinerary_activities
    ADD COLUMN booked_expense_id BIGINT NULL;
