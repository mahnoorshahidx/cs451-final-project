package com.tripbudgetplanner.backend.itinerary.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

// "Mark as booked" (UC11): what was actually paid for an itinerary item.
// amount is in the trip's currency. expenseDate defaults to today; description to the item's title.
// category defaults to the budget category of a search item (Flights, Accommodation, Food, Activities).
public record BookActivityRequest(

    @NotNull(message = "Amount is required")
    @DecimalMin(value = "0.01", message = "Amount must be greater than 0")
    @Digits(integer = 10, fraction = 2, message = "Amount can have at most 2 decimal places")
    BigDecimal amount,

    LocalDate expenseDate,

    @Size(max = 255, message = "Description can be at most 255 characters")
    String description,

    @Size(max = 50, message = "Category can be at most 50 characters")
    String category
) {}
