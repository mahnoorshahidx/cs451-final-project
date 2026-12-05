package com.tripbudgetplanner.backend.search;

import java.util.List;
import java.util.Optional;

// A source of travel search results (UC6).
// Today: MockTravelSearchProvider (demo data). To use a real travel API later, add another
// implementation and select it with app.search.provider. Keys go in environment variables.
public interface TravelSearchProvider {

    // Short name stored with added items, e.g. "demo"
    String name();

    // False for demo data; true for a real API
    boolean live();

    // Results for the criteria (non-price filters applied), at most ~20
    List<ProviderItem> search(SearchCriteria criteria);

    // Looks up a result again by its ID (so prices come from the provider, never the client).
    // Empty if the ID is unknown, malformed or no longer available.
    Optional<ProviderItem> findItem(String itemId);

    // How this provider names a destination, used to check an item belongs to the trip
    String destinationKey(String destination);

    // Every booking site's price for one hotel result. Only live providers can; others say so.
    default List<com.tripbudgetplanner.backend.search.dto.HotelPricesResponse.SitePrice> hotelSitePrices(
            ProviderItem hotel, int travelers) {
        throw new IllegalArgumentException("Comparing prices isn't available with demo data");
    }

    // The return flights for one outbound flight result, each as a full round trip. Live providers only.
    default List<ProviderItem> flightReturns(ProviderItem outbound) {
        throw new IllegalArgumentException("Choosing a return flight isn't available with demo data");
    }

    // A line to show with the results (null for none). Demo data says so by default.
    default String notice() {
        return live() ? null : TravelSearchService.DEMO_NOTICE;
    }
}
