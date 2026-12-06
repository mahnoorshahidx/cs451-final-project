-- Money added to the group jar on behalf of everyone (instead of the adder's own jar).
-- NULL on existing rows means "your own jar".
-- (With spring.jpa.hibernate.ddl-auto=update, Hibernate adds this column itself.)
ALTER TABLE savings_contributions ADD COLUMN for_group BOOLEAN NULL;
