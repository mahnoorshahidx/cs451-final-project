package com.tripbudgetplanner.backend.search.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

// Every booking site's price for one hotel from a search, as Google Hotels lists them (UC6).
// Amounts are in USD (Google's prices), for one room for 2 adults, for the exact dates.
public record HotelPricesResponse(
    String itemId,
    String hotel,
    String currency,
    LocalDate checkIn,
    LocalDate checkOut,
    int nights,
    List<SitePrice> prices
) {

    // official: the hotel's own website. nightly and total are null when Google doesn't give them.
    // taxesIncluded is null when Google doesn't say. freeCancellation is null when unknown.
    public record SitePrice(
        String source,
        String link,
        boolean official,
        BigDecimal nightly,
        BigDecimal total,
        Boolean taxesIncluded,
        Boolean freeCancellation
    ) {}
}
