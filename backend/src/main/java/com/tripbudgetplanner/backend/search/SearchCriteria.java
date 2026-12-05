package com.tripbudgetplanner.backend.search;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

// What a provider searches for. Already validated by TravelSearchService.
// startDate/endDate: flight depart/return, hotel check-in/check-out,
// or the day for restaurants and activities (endDate null).
// Price filters are NOT here: they are applied in the trip's currency after conversion.
public record SearchCriteria(
    TripItemType type,
    String destination,
    LocalDate startDate,
    LocalDate endDate,
    int travelers,
    String origin,        // flights only, 3-letter airport code
    String cuisine,       // restaurants only
    Integer priceLevel,   // restaurants only, 1-4
    String keyword,       // activities only
    BigDecimal minRating,
    List<String> exclude,  // names already shown, so "Show 5 new" gets different results (AI search)
    String destinationAirports,  // flights only, optional: "KIX" or "KIX,ITM" (Google Flights search)
    String area                  // restaurants and activities, optional: another city or area for that day
) {

    public SearchCriteria {
        exclude = exclude == null ? List.of() : List.copyOf(exclude);
    }

    // The original form, without exclusions
    public SearchCriteria(TripItemType type, String destination, LocalDate startDate, LocalDate endDate,
                          int travelers, String origin, String cuisine, Integer priceLevel, String keyword,
                          BigDecimal minRating) {
        this(type, destination, startDate, endDate, travelers, origin, cuisine, priceLevel, keyword, minRating,
            List.of(), null, null);
    }

    public SearchCriteria withExclude(List<String> names) {
        return new SearchCriteria(type, destination, startDate, endDate, travelers, origin, cuisine, priceLevel,
            keyword, minRating, names, destinationAirports, area);
    }

    public SearchCriteria withDestinationAirports(String airports) {
        return new SearchCriteria(type, destination, startDate, endDate, travelers, origin, cuisine, priceLevel,
            keyword, minRating, exclude, airports, area);
    }

    // Restaurants and activities in another city or area for the day (a day trip). null = the destination.
    public SearchCriteria withArea(String place) {
        return new SearchCriteria(type, destination, startDate, endDate, travelers, origin, cuisine, priceLevel,
            keyword, minRating, exclude, destinationAirports, place);
    }
}
