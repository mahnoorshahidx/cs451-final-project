package com.tripbudgetplanner.backend.savings;

import java.math.BigDecimal;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

// A person's own savings jar target on a shared trip (table: savings_member_targets).
// Without a row, a person's jar target is an equal share of the trip goal.
// Raising your own target is your own extra money: the trip budget doesn't change.
@Entity
@Table(name = "savings_member_targets",
    uniqueConstraints = @UniqueConstraint(name = "uq_savings_member_target", columnNames = {"trip_id", "user_id"}))
public class SavingsMemberTarget {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "trip_id", nullable = false)
    private Long tripId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "target_amount", nullable = false, precision = 12, scale = 2)
    private BigDecimal targetAmount;

    // Optional: what this person plans to put aside each month
    @Column(name = "planned_monthly_contribution", precision = 12, scale = 2)
    private BigDecimal plannedMonthlyContribution;

    protected SavingsMemberTarget() {}

    public SavingsMemberTarget(Long tripId, Long userId) {
        this.tripId = tripId;
        this.userId = userId;
    }

    public Long getId() { return id; }
    public Long getTripId() { return tripId; }
    public Long getUserId() { return userId; }

    public BigDecimal getTargetAmount() { return targetAmount; }
    public void setTargetAmount(BigDecimal targetAmount) { this.targetAmount = targetAmount; }

    public BigDecimal getPlannedMonthlyContribution() { return plannedMonthlyContribution; }
    public void setPlannedMonthlyContribution(BigDecimal plannedMonthlyContribution) {
        this.plannedMonthlyContribution = plannedMonthlyContribution;
    }
}
