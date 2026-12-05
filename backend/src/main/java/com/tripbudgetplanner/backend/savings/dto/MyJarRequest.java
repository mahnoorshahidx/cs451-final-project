package com.tripbudgetplanner.backend.savings.dto;

import java.math.BigDecimal;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;

// Your own jar on a shared trip. targetAmount null = go back to an equal share of the trip goal.
// plannedMonthlyContribution is optional.
public record MyJarRequest(

    @DecimalMin(value = "0.01", message = "Your target must be greater than 0")
    @Digits(integer = 10, fraction = 2, message = "Your target can have at most 2 decimal places")
    BigDecimal targetAmount,

    @DecimalMin(value = "0", message = "Monthly savings can't be negative")
    @Digits(integer = 10, fraction = 2, message = "Monthly savings can have at most 2 decimal places")
    BigDecimal plannedMonthlyContribution
) {}
