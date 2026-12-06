package com.tripbudgetplanner.backend.trip.dto;

import java.time.LocalDate;

// Result of switching a trip to another currency.
// source: "live", "fallback" (fixed demo rates) or "none" (nothing needed converting)
// notice: a warning to show when demo rates were used, otherwise null
public record CurrencyChangeResponse(
    Long tripId,
    String from,
    String to,
    LocalDate rateDate,
    String source,
    String notice
) {}
