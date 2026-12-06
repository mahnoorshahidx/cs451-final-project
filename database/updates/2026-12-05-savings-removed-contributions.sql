-- Removing a contribution keeps it as a removal in the activity list instead of deleting it.
-- Removed rows don't count toward savings or come out of the bank balance.
-- (With spring.jpa.hibernate.ddl-auto=update, Hibernate adds this column itself.)
ALTER TABLE savings_contributions ADD COLUMN removed_on DATE NULL;
