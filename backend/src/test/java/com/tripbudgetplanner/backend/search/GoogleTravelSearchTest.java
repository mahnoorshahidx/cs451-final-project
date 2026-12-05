package com.tripbudgetplanner.backend.search;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import org.springframework.web.server.ResponseStatusException;

import com.tripbudgetplanner.backend.search.SerpApiClient.SerpApiException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

// Google Flights / Google Hotels results (SerpApi's JSON) are copied into items exactly. No network.
class GoogleTravelSearchTest {

    private static final LocalDate START = LocalDate.of(2026, 12, 8);
    private static final LocalDate END = LocalDate.of(2026, 12, 13);

    private final ObjectMapper mapper = new ObjectMapper();
    private SerpApiClient serpApi;
    private GoogleTravelSearch google;

    @BeforeEach
    void setUp() {
        serpApi = mock(SerpApiClient.class);
        when(serpApi.isEnabled()).thenReturn(true);
        google = new GoogleTravelSearch(serpApi);
    }

    private JsonNode json(String text) {
        return mapper.readTree(text);
    }

    private SearchCriteria flights(int travelers) {
        return new SearchCriteria(TripItemType.FLIGHT, "Kyoto, Japan", START, END, travelers, "ORD", null, null,
            null, null).withDestinationAirports("KIX");
    }

    private static final String FLIGHTS = """
        {"search_metadata": {"google_flights_url": "https://www.google.com/travel/flights?hl=en&tfs=abc"},
         "price_insights": {"lowest_price": 1629, "typical_price_range": [1500, 1900]},
         "best_flights": [{
           "flights": [
             {"departure_airport": {"name": "O'Hare", "id": "ORD", "time": "2026-12-08 23:30"},
              "arrival_airport": {"name": "Taoyuan", "id": "TPE", "time": "2026-12-10 06:20"},
              "airline": "EVA Air", "flight_number": "BR 55"},
             {"departure_airport": {"name": "Taoyuan", "id": "TPE", "time": "2026-12-10 09:15"},
              "arrival_airport": {"name": "Kansai", "id": "KIX", "time": "2026-12-10 11:55"},
              "airline": "EVA Air", "flight_number": "BR 178"}],
           "layovers": [{"duration": 175, "name": "Taiwan Taoyuan International Airport", "id": "TPE"}],
           "total_duration": 1285, "price": 1629, "type": "Round trip", "departure_token": "tok-out"}],
         "other_flights": [
           {"flights": [
             {"departure_airport": {"id": "ORD", "time": "2026-12-08 12:05"},
              "arrival_airport": {"id": "KIX", "time": "2026-12-09 16:30"}, "airline": "Japan Airlines",
              "flight_number": "JL 9"}],
            "layovers": [], "total_duration": 805, "price": 2310},
           {"flights": [
             {"departure_airport": {"id": "ORD", "time": "2026-12-08 10:00"},
              "arrival_airport": {"id": "KIX", "time": "2026-12-09 15:00"}, "airline": "United",
              "flight_number": "UA 1"}],
            "total_duration": 780},
           {"flights": [
             {"departure_airport": {"id": "ORD", "time": "2026-12-08 09:00"},
              "arrival_airport": {"id": "HND", "time": "2026-12-08 22:00"}, "airline": "ANA",
              "flight_number": "NH 11"}],
            "total_duration": 600, "price": 1890}]}
        """;

    @Test
    void flightsAreCopiedExactlyFromGoogleCheapestFirst() {
        List<ProviderItem> items = google.readFlights(json(FLIGHTS), flights(2), "kyoto_japan");

        // The option without a price is left out; the rest are sorted by price
        assertEquals(3, items.size());
        assertEquals(List.of("1629", "1890", "2310"),
            items.stream().map(i -> i.unitPrice().toPlainString()).toList());

        ProviderItem eva = items.get(0);
        assertEquals("EVA Air", eva.name());
        assertEquals("ORD → TPE → KIX", eva.location());
        assertEquals(PriceBasis.PER_PERSON_ROUND_TRIP, eva.priceBasis());
        assertEquals(new BigDecimal("1629"), eva.unitPrice());
        assertEquals(2, eva.quantity());           // 1-adult fare x 2 travelers
        assertEquals(START, eva.date());
        assertEquals(END, eva.endDate());
        assertEquals(LocalTime.of(23, 30), eva.startTime());
        assertNull(eva.endTime());                 // lands on a later day
        Map<String, String> d = eva.details();
        assertEquals("google_flights", d.get("priceSource"));
        assertEquals("BR 55, BR 178", d.get("outboundFlight"));
        assertEquals("ORD", d.get("from"));
        assertEquals("KIX", d.get("to"));
        assertEquals("1", d.get("stops"));
        assertEquals("21h 25m", d.get("durationText"));
        assertEquals("2026-12-10", d.get("arrivesDate"));
        assertEquals("2h 55m in Taiwan Taoyuan International Airport (TPE)", d.get("layovers"));
        assertEquals("https://www.google.com/travel/flights?hl=en&tfs=abc", d.get("url"));
        assertEquals("1500", d.get("typicalLowUsd"));

        ProviderItem ana = items.get(1);
        assertEquals("0", ana.details().get("stops"));
        assertEquals(LocalTime.of(22, 0), ana.endTime());   // same-day arrival keeps its time
    }

    @Test
    void theSameFlightGetsTheSameIdInEverySearchSoItCantBeAddedTwice() {
        List<ProviderItem> first = google.readFlights(json(FLIGHTS), flights(2), "kyoto_japan");
        List<ProviderItem> again = google.readFlights(json(FLIGHTS), flights(2), "kyoto_japan");
        SearchCriteria otherDates = new SearchCriteria(TripItemType.FLIGHT, "Kyoto, Japan", START, END.plusDays(1), 2,
            "ORD", null, null, null, null).withDestinationAirports("KIX");
        List<ProviderItem> later = google.readFlights(json(FLIGHTS), otherDates, "kyoto_japan");

        assertEquals(first.get(0).itemId(), again.get(0).itemId());
        assertTrue(first.get(0).itemId().startsWith("ai-flight-"));
        assertTrue(!first.get(0).itemId().equals(first.get(1).itemId()));
        assertTrue(!first.get(0).itemId().equals(later.get(0).itemId()));
    }

    @Test
    void returnFlightsBecomeFullRoundTripsAtGooglesPriceForThePair() {
        ProviderItem eva = google.readFlights(json(FLIGHTS), flights(2), "kyoto_japan").get(0);
        assertEquals("tok-out", eva.details().get("departureToken"));
        assertEquals("KIX", eva.details().get("searchTo"));

        List<ProviderItem> returns = google.readReturns(json("""
            {"search_metadata": {"google_flights_url": "https://www.google.com/travel/flights?tfs=pair"},
             "best_flights": [{
               "flights": [
                 {"departure_airport": {"id": "KIX", "time": "2026-12-13 10:05"},
                  "arrival_airport": {"id": "TPE", "time": "2026-12-13 12:10"}, "airline": "EVA Air",
                  "flight_number": "BR 177"},
                 {"departure_airport": {"id": "TPE", "time": "2026-12-13 16:30"},
                  "arrival_airport": {"id": "ORD", "time": "2026-12-13 15:20"}, "airline": "EVA Air",
                  "flight_number": "BR 56"}],
               "layovers": [{"duration": 260, "name": "Taoyuan", "id": "TPE"}],
               "total_duration": 1215, "price": 1702}],
             "other_flights": [{
               "flights": [{"departure_airport": {"id": "KIX", "time": "2026-12-13 17:00"},
                            "arrival_airport": {"id": "ORD", "time": "2026-12-14 06:00"},
                            "airline": "United", "flight_number": "UA 2"}],
               "total_duration": 780, "price": 1650}]}
            """), eva);

        assertEquals(2, returns.size());
        ProviderItem united = returns.get(0);            // cheapest first
        assertEquals(new BigDecimal("1650"), united.unitPrice());
        assertEquals("EVA Air + United", united.name());
        assertEquals(LocalTime.of(17, 0), united.returnStartTime());
        assertNull(united.returnEndTime());              // lands the next day
        assertEquals("2026-12-14", united.details().get("returnArrivesDate"));

        ProviderItem pair = returns.get(1);
        assertEquals(eva.startTime(), pair.startTime());   // outbound kept
        assertEquals("BR 55, BR 178", pair.details().get("outboundFlight"));
        assertEquals("BR 177, BR 56", pair.details().get("returnFlight"));
        assertEquals(LocalTime.of(10, 5), pair.returnStartTime());
        assertEquals(LocalTime.of(15, 20), pair.returnEndTime());
        assertEquals("1", pair.details().get("returnStops"));
        assertEquals("true", pair.details().get("returnChosen"));
        assertEquals("https://www.google.com/travel/flights?tfs=pair", pair.details().get("url"));
        assertNull(pair.details().get("departureToken"));
        assertEquals(2, pair.quantity());
        assertTrue(!pair.itemId().equals(eva.itemId()));
    }

    @Test
    void theFlightSearchAsksGoogleForARoundTripForOneAdultCheapestFirst() {
        when(serpApi.search(any())).thenReturn(json("{\"best_flights\": [], \"other_flights\": []}"));

        google.search(flights(3), "kyoto_japan");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, String>> params = ArgumentCaptor.forClass(Map.class);
        verify(serpApi).search(params.capture());
        Map<String, String> p = params.getValue();
        assertEquals("google_flights", p.get("engine"));
        assertEquals("ORD", p.get("departure_id"));
        assertEquals("KIX", p.get("arrival_id"));
        assertEquals("2026-12-08", p.get("outbound_date"));
        assertEquals("2026-12-13", p.get("return_date"));
        assertEquals("1", p.get("type"));
        assertEquals("1", p.get("adults"));
        assertEquals("2", p.get("sort_by"));
    }

    @Test
    void flightsNeedTheAirportYouFlyTo() {
        SearchCriteria noAirport = new SearchCriteria(TripItemType.FLIGHT, "Kyoto", START, END, 2, "ORD", null,
            null, null, null);

        assertThrows(IllegalArgumentException.class, () -> google.search(noAirport, "kyoto"));
    }

    private static final String HOTELS = """
        {"search_metadata": {"google_hotels_url": "https://www.google.com/travel/hotels/Kyoto"},
         "properties": [
           {"type": "hotel", "name": "Hotel Kanra Kyoto", "link": "https://www.hotelkanra.jp/en/",
            "gps_coordinates": {"latitude": 34.99, "longitude": 135.76},
            "check_in_time": "3:00 PM", "check_out_time": "11:00 AM",
            "rate_per_night": {"lowest": "$262", "extracted_lowest": 262, "before_taxes_fees": "$238",
                               "extracted_before_taxes_fees": 238},
            "total_rate": {"lowest": "$1,310", "extracted_lowest": 1310}, "property_token": "tok-kanra",
            "prices": [{"source": "Booking.com", "rate_per_night": {"extracted_lowest": 262}},
                       {"source": "Expedia", "rate_per_night": {"extracted_lowest": 270}}],
            "nearby_places": [{"name": "Kyoto Station"}],
            "hotel_class": "4-star hotel", "extracted_hotel_class": 4, "overall_rating": 4.6, "reviews": 1840},
           {"type": "hotel", "name": "Sold Out Inn", "overall_rating": 4.9},
           {"type": "hotel", "name": "Low Rated Lodge", "rate_per_night": {"extracted_lowest": 90},
            "total_rate": {"extracted_lowest": 512}, "overall_rating": 3.1}
         ]}
        """;

    @Test
    void hotelsUseGooglesNightlyRateForTheExactDates() {
        SearchCriteria c = new SearchCriteria(TripItemType.HOTEL, "Kyoto, Japan", START, END, 3, null, null, null,
            null, null);

        List<ProviderItem> items = google.readHotels(json(HOTELS), c, "kyoto_japan");

        assertEquals(2, items.size());            // "Sold Out Inn" has no price
        ProviderItem kanra = items.get(0);
        assertEquals("Hotel Kanra Kyoto", kanra.name());
        assertEquals("Near Kyoto Station", kanra.location());
        assertEquals(new BigDecimal("262.00"), kanra.unitPrice());
        assertEquals(PriceBasis.PER_ROOM_PER_NIGHT, kanra.priceBasis());
        assertEquals(10, kanra.quantity());       // 3 travelers -> 2 rooms, 5 nights
        assertEquals("2 rooms x 5 nights", kanra.quantityDescription());
        assertEquals(LocalTime.of(15, 0), kanra.startTime());
        Map<String, String> d = kanra.details();
        assertEquals("google_hotels", d.get("priceSource"));
        assertTrue(d.get("priceNote").contains("taxes and fees included"));
        assertEquals("https://www.hotelkanra.jp/en/", d.get("url"));
        assertEquals("4", d.get("stars"));
        assertEquals("1310", d.get("stayTotalUsd"));
        assertEquals("Booking.com $262 · Expedia $270", d.get("siteRates"));
        assertTrue(d.get("mapsUrl").contains("34.99,135.76"));
    }

    @Test
    void theStayTotalIsGooglesAndTheNightlyPriceIsItsAverage() {
        SearchCriteria c = new SearchCriteria(TripItemType.HOTEL, "Kyoto", START, END, 2, null, null, null, null,
            null);

        ProviderItem lodge = google.readHotels(json(HOTELS), c, "kyoto").get(1);

        // Google's 5-night total is 512, though the cheapest night is 90
        assertEquals(new BigDecimal("102.40"), lodge.unitPrice());
        assertEquals(5, lodge.quantity());
        assertEquals("90", lodge.details().get("nightlyLowestUsd"));
        assertEquals("tok-kanra", google.readHotels(json(HOTELS), c, "kyoto").get(0).details().get("propertyToken"));
    }

    @Test
    void sitePricesListEveryBookingSiteCheapestFirst() {
        List<com.tripbudgetplanner.backend.search.dto.HotelPricesResponse.SitePrice> prices = google.readSitePrices(json("""
            {"featured_prices": [
               {"source": "Hotel Kanra Kyoto", "link": "https://www.hotelkanra.jp/book", "official": true,
                "rate_per_night": {"extracted_lowest": 280, "extracted_before_taxes_fees": 255},
                "total_rate": {"extracted_lowest": 1400}, "free_cancellation": true}],
             "prices": [
               {"source": "Agoda", "link": "https://www.agoda.com/x",
                "rate_per_night": {"extracted_lowest": 262}, "total_rate": {"extracted_lowest": 1310}},
               {"source": "Hotel Kanra Kyoto", "rate_per_night": {"extracted_lowest": 280}},
               {"source": "No Price Site"}]}
            """));

        assertEquals(2, prices.size());
        assertEquals("Agoda", prices.get(0).source());
        assertEquals(new BigDecimal("1310"), prices.get(0).total());
        assertNull(prices.get(0).taxesIncluded());
        var official = prices.get(1);
        assertTrue(official.official());
        assertEquals("https://www.hotelkanra.jp/book", official.link());
        assertEquals(Boolean.TRUE, official.taxesIncluded());
        assertEquals(Boolean.TRUE, official.freeCancellation());
    }

    @Test
    void comparingPricesAsksGoogleForThatHotelsDetails() {
        when(serpApi.search(any())).thenReturn(json("{\"prices\": []}"));
        SearchCriteria c = new SearchCriteria(TripItemType.HOTEL, "Kyoto", START, END, 3, null, null, null, null,
            null);
        ProviderItem kanra = google.readHotels(json(HOTELS), c, "kyoto").get(0);

        google.sitePrices(kanra, 3);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, String>> params = ArgumentCaptor.forClass(Map.class);
        verify(serpApi).search(params.capture());
        assertEquals("tok-kanra", params.getValue().get("property_token"));
        assertEquals("2026-12-08", params.getValue().get("check_in_date"));
        assertEquals("2", params.getValue().get("adults"));
    }

    @Test
    void minRatingDropsLowerRatedHotels() {
        SearchCriteria c = new SearchCriteria(TripItemType.HOTEL, "Kyoto", START, END, 2, null, null, null, null,
            new BigDecimal("4"));

        List<ProviderItem> items = google.readHotels(json(HOTELS), c, "kyoto");

        assertEquals(List.of("Hotel Kanra Kyoto"), items.stream().map(ProviderItem::name).toList());
    }

    @Test
    void googleProblemsAre503sWithTheReason() {
        when(serpApi.search(any())).thenThrow(new SerpApiException("Your account has run out of searches."));
        SearchCriteria c = new SearchCriteria(TripItemType.HOTEL, "Kyoto", START, END, 2, null, null, null, null,
            null);

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> google.search(c, "kyoto"));
        assertEquals(503, e.getStatusCode().value());
        assertTrue(e.getReason().contains("run out of searches"));
    }

    @Test
    void withoutAKeyItSaysHowToGetOne() {
        when(serpApi.isEnabled()).thenReturn(false);
        SearchCriteria c = new SearchCriteria(TripItemType.HOTEL, "Kyoto", START, END, 2, null, null, null, null,
            null);

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> google.search(c, "kyoto"));
        assertTrue(e.getReason().contains("SERPAPI_KEY"));
    }
}
