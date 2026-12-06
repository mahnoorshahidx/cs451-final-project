package com.tripbudgetplanner.backend.savings;

import jakarta.persistence.*;

import java.math.BigDecimal;
import java.time.LocalDate;

// A simulated deposit toward a trip's savings goal (table: transactions).
// Not a real bank transfer. bankAccountId is optional.
@Entity
@Table(name = "transactions")
public class SavingsContribution {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "savings_goal_id", nullable = false)
    private Long savingsGoalId;

    @Column(name = "bank_account_id")
    private Long bankAccountId;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal amount;

    @Column(name = "transaction_date", nullable = false)
    private LocalDate transactionDate;

    @Column(length = 255)
    private String description;

    // Who added this contribution (UC9). Older rows were filled in with the trip owner
    // by the migration; if it is still null, the trip owner is treated as the creator.
    @Column(name = "created_by_user_id")
    private Long createdByUserId;

    // True when added to the group jar on behalf of everyone, not to the adder's own jar.
    // Nullable so existing rows (null) read as "your own jar".
    @Column(name = "for_group")
    private Boolean forGroup;

    // Set when someone removes it (e.g. added by mistake). It stays in the activity list as a removal
    // but no longer counts toward savings or comes out of the bank balance.
    @Column(name = "removed_on")
    private LocalDate removedOn;

    protected SavingsContribution() {}

    public SavingsContribution(Long savingsGoalId, Long bankAccountId, BigDecimal amount, LocalDate transactionDate,
                               String description, Long createdByUserId) {
        this.savingsGoalId = savingsGoalId;
        this.bankAccountId = bankAccountId;
        this.amount = amount;
        this.transactionDate = transactionDate;
        this.description = description;
        this.createdByUserId = createdByUserId;
    }

    public Long getId() { return id; }
    public Long getSavingsGoalId() { return savingsGoalId; }
    public Long getBankAccountId() { return bankAccountId; }
    public BigDecimal getAmount() { return amount; }
    // Only for converting a trip to another currency
    public void setAmount(BigDecimal amount) { this.amount = amount; }
    public LocalDate getTransactionDate() { return transactionDate; }
    public String getDescription() { return description; }
    public Long getCreatedByUserId() { return createdByUserId; }
    public boolean isForGroup() { return Boolean.TRUE.equals(forGroup); }
    public void setForGroup(boolean forGroup) { this.forGroup = forGroup; }
    public LocalDate getRemovedOn() { return removedOn; }
    public boolean isRemoved() { return removedOn != null; }
    public void markRemoved(LocalDate on) { this.removedOn = on; }
}
