package com.tripbudgetplanner.backend.itinerary.dto;

import com.tripbudgetplanner.backend.expense.dto.ExpenseResponse;

// The itinerary item, now marked as booked, and the expense that was recorded for it
public record BookActivityResponse(
    ItineraryActivityResponse activity,
    ExpenseResponse expense
) {}
