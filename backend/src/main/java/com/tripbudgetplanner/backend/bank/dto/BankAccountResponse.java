package com.tripbudgetplanner.backend.bank.dto;

import com.tripbudgetplanner.backend.bank.AccountType;

import java.math.BigDecimal;

// What the frontend gets back. Never includes the full account number.
// movedToTrips: total moved from this account into trip savings, so the demo balance can go down.
public record BankAccountResponse(
    Long id,
    AccountType accountType,
    String routingNumber,
    String accountLast4,
    BigDecimal movedToTrips
) {
    public BankAccountResponse(Long id, AccountType accountType, String routingNumber, String accountLast4) {
        this(id, accountType, routingNumber, accountLast4, BigDecimal.ZERO);
    }
}