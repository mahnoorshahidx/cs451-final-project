package com.tripbudgetplanner.backend.search;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import com.tripbudgetplanner.backend.currency.SupportedCurrency;
import com.tripbudgetplanner.backend.search.dto.HotelPricesResponse.SitePrice;
import com.tripbudgetplanner.backend.search.SerpApiClient.SerpApiException;

import tools.jackson.databind.JsonNode;

// Flights and hotels from Google Flights and Google Hotels (through SerpApi).
// Everything shown comes straight from Google's results: no AI, no estimates.
//  - Flights: round trip, economy, priced for 1 adult with taxes, cheapest first. Google only gives the
//    outbound legs in this search; the return flight is picked on Google Flights (the link opens
//    this exact search). The group total is the 1-adult fare times the number of travelers.
//  - Hotels: Google's lowest price for 2 adults (one room), for the exact check-in and check-out
//    dates. When Google gives the total for the stay, the nightly price is that total / nights, so
//    the stay total on the card is exactly Google's (rates often differ night to night).
//    Rooms = travelers / 2, rounded up, like the rest of the app.
//    sitePrices() lists every booking site's price for one hotel (one more SerpApi search).
@Component
public class GoogleTravelSearch {

    static final String FLIGHTS_SOURCE = "google_flights";
    static final String HOTELS_SOURCE = "google_hotels";
    static final int MAX_RESULTS = 30;

    private static final SupportedCurrency PRICE_CURRENCY = SupportedCurrency.USD;
    private static final DateTimeFormatter GOOGLE_TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd H:mm", Locale.US);
    private static final DateTimeFormatter CHECK_IN = DateTimeFormatter.ofPattern("h:mm a", Locale.US);

    private final SerpApiClient serpApi;

    public GoogleTravelSearch(SerpApiClient serpApi) {
        this.serpApi = serpApi;
    }

    public boolean isEnabled() {
        return serpApi.isEnabled();
    }

    // Every result Google returned, in Google's order (cheapest first for flights), at most 30
    public List<ProviderItem> search(SearchCriteria c, String destinationKey) {
        if (!isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Flight and hotel search needs a SerpApi key: start the backend with SERPAPI_KEY "
                    + "(free at serpapi.com), or set SEARCH_PROVIDER=mock to use demo data.");
        }
        try {
            return switch (c.type()) {
                case FLIGHT -> flights(c, destinationKey);
                case HOTEL -> hotels(c, destinationKey);
                default -> throw new IllegalArgumentException("Google search only covers flights and hotels");
            };
        } catch (SerpApiException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Google results aren't available right now (" + e.getMessage() + "). Try again in a minute.");
        }
    }

    // ---------- Flights ----------

    List<ProviderItem> flights(SearchCriteria c, String destinationKey) {
        if (c.destinationAirports() == null) {
            throw new IllegalArgumentException("Enter the airport you're flying to, like KIX for Kyoto");
        }
        Map<String, String> params = new LinkedHashMap<>();
        params.put("engine", "google_flights");
        params.put("departure_id", c.origin());
        params.put("arrival_id", c.destinationAirports());
        params.put("outbound_date", c.startDate().toString());
        params.put("return_date", c.endDate().toString());
        params.put("type", "1");          // round trip
        params.put("travel_class", "1");  // economy
        params.put("adults", "1");        // per-person fare, like Google's own price
        params.put("sort_by", "2");       // price
        params.put("currency", PRICE_CURRENCY.name());
        params.put("hl", "en");
        params.put("gl", "us");
        return readFlights(serpApi.search(params), c, destinationKey);
    }

    List<ProviderItem> readFlights(JsonNode root, SearchCriteria c, String destinationKey) {
        String googleUrl = root.path("search_metadata").path("google_flights_url").asString();
        JsonNode insights = root.path("price_insights");

        List<JsonNode> options = new ArrayList<>();
        root.path("best_flights").forEach(options::add);
        root.path("other_flights").forEach(options::add);

        List<ProviderItem> items = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (JsonNode option : options) {
            ProviderItem item = flight(option, c, destinationKey, googleUrl, insights);
            // best_flights and other_flights can repeat an itinerary; keep it once
            if (item != null && seen.add(item.details().get("outboundFlight") + "|" + item.unitPrice())) {
                items.add(item);
            }
        }
        items.sort((a, b) -> a.unitPrice().compareTo(b.unitPrice()));
        return items.size() > MAX_RESULTS ? items.subList(0, MAX_RESULTS) : items;
    }

    private ProviderItem flight(JsonNode option, SearchCriteria c, String destinationKey, String googleUrl,
                                JsonNode insights) {
        BigDecimal price = number(option.path("price"));
        JsonNode legs = option.path("flights");
        if (price == null || legs.size() == 0) {
            return null;   // Google shows some options without a price ("price unavailable")
        }
        JsonNode first = legs.get(0);
        JsonNode last = legs.get(legs.size() - 1);
        LocalDateTime departs = dateTime(first.path("departure_airport").path("time"));
        LocalDateTime arrives = dateTime(last.path("arrival_airport").path("time"));

        Set<String> airlines = new LinkedHashSet<>();
        List<String> numbers = new ArrayList<>();
        for (JsonNode leg : legs) {
            String airline = leg.path("airline").asString();
            if (!airline.isBlank()) {
                airlines.add(airline);
            }
            String number = leg.path("flight_number").asString();
            if (!number.isBlank()) {
                numbers.add(number);
            }
        }
        String airlineText = String.join(" + ", airlines);
        String from = first.path("departure_airport").path("id").asString();
        String to = last.path("arrival_airport").path("id").asString();

        List<String> stops = new ArrayList<>();
        StringBuilder route = new StringBuilder(from);
        for (JsonNode layover : option.path("layovers")) {
            String id = layover.path("id").asString();
            route.append(" → ").append(id);
            stops.add(minutes(layover.path("duration").asInt()) + " in " + layover.path("name").asString()
                + (id.isBlank() ? "" : " (" + id + ")") + (layover.path("overnight").asBoolean() ? ", overnight" : ""));
        }
        route.append(" → ").append(to);

        Map<String, String> details = new LinkedHashMap<>();
        details.put("priceSource", FLIGHTS_SOURCE);
        details.put("source", "Google Flights");
        details.put("priceNote", "Google Flights fare for 1 adult, round trip, economy, taxes included");
        if (!googleUrl.isBlank()) {
            details.put("url", googleUrl);
        }
        details.put("airline", airlineText.isBlank() ? "Flight" : airlineText);
        details.put("outboundFlight", numbers.isEmpty() ? details.get("airline") : String.join(", ", numbers));
        details.put("returnFlight", details.get("airline") + ", return picked on Google Flights");
        details.put("from", from);
        details.put("to", to);
        details.put("stops", String.valueOf(stops.size()));
        if (!stops.isEmpty()) {
            details.put("layovers", String.join("; ", stops));
        }
        int total = option.path("total_duration").asInt();
        if (total > 0) {
            details.put("durationText", minutes(total));
        }
        if (departs != null && arrives != null && !arrives.toLocalDate().equals(departs.toLocalDate())) {
            details.put("arrivesDate", arrives.toLocalDate().toString());
        }
        // Lets the person pick the return flight for this outbound (returnFlights)
        String token = option.path("departure_token").asString();
        if (!token.isBlank()) {
            details.put("departureToken", token);
        }
        if (c.destinationAirports() != null) {
            details.put("searchTo", c.destinationAirports());
        }
        JsonNode range = insights.path("typical_price_range");
        if (range.size() == 2) {
            details.put("typicalLowUsd", range.get(0).asString());
            details.put("typicalHighUsd", range.get(1).asString());
        }

        int travelers = Math.max(1, c.travelers());
        // A later arrival day means the itinerary shows "arrives the next day" (no end time)
        LocalTime start = departs == null ? null : departs.toLocalTime();
        LocalTime end = departs != null && arrives != null && arrives.toLocalDate().equals(departs.toLocalDate())
            ? arrives.toLocalTime() : null;

        // The same flights on the same dates always get the same ID (see ItemIds)
        String id = ItemIds.of("ai-flight", from, to, c.startDate().toString(), c.endDate().toString(),
            String.join(",", numbers), details.get("airline"));
        return new ProviderItem(id, TripItemType.FLIGHT,
            details.get("airline"), route.toString(), null,
            c.startDate(), c.endDate(), start, end, null, null,
            PriceBasis.PER_PERSON_ROUND_TRIP, price, PRICE_CURRENCY,
            travelers, travelers + (travelers == 1 ? " traveler" : " travelers"),
            destinationKey, travelers, details);
    }

    // ---------- Return flights for one outbound ----------

    // Google's return flights for one outbound result, cheapest first. Each comes back as a full
    // round trip: the outbound's flights and times plus the return's, at Google's exact price for
    // that pair (1 adult). One more SerpApi search.
    public List<ProviderItem> returnFlights(ProviderItem outbound) {
        Map<String, String> d = outbound.details();
        String token = d == null ? null : d.get("departureToken");
        if (token == null || token.isBlank()) {
            throw new IllegalArgumentException("Google didn't give return flights for this result. Search again.");
        }
        if (!isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Return flights need SERPAPI_KEY.");
        }
        Map<String, String> params = new LinkedHashMap<>();
        params.put("engine", "google_flights");
        params.put("departure_id", d.get("from"));
        params.put("arrival_id", d.getOrDefault("searchTo", d.get("to")));
        params.put("outbound_date", outbound.date().toString());
        params.put("return_date", outbound.endDate().toString());
        params.put("type", "1");
        params.put("travel_class", "1");
        params.put("adults", "1");
        params.put("currency", PRICE_CURRENCY.name());
        params.put("hl", "en");
        params.put("gl", "us");
        params.put("departure_token", token);
        try {
            return readReturns(serpApi.search(params), outbound);
        } catch (SerpApiException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Google results aren't available right now (" + e.getMessage() + "). Try again in a minute.");
        }
    }

    List<ProviderItem> readReturns(JsonNode root, ProviderItem outbound) {
        String googleUrl = root.path("search_metadata").path("google_flights_url").asString();
        List<JsonNode> options = new ArrayList<>();
        root.path("best_flights").forEach(options::add);
        root.path("other_flights").forEach(options::add);

        List<ProviderItem> items = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (JsonNode option : options) {
            BigDecimal price = number(option.path("price"));
            JsonNode legs = option.path("flights");
            if (price == null || legs.size() == 0) {
                continue;
            }
            LocalDateTime departs = dateTime(legs.get(0).path("departure_airport").path("time"));
            LocalDateTime arrives = dateTime(legs.get(legs.size() - 1).path("arrival_airport").path("time"));
            Set<String> airlines = new LinkedHashSet<>();
            for (String a : outbound.details().getOrDefault("airline", "").split(" \\+ ")) {
                if (!a.isBlank()) {
                    airlines.add(a);
                }
            }
            List<String> numbers = new ArrayList<>();
            for (JsonNode leg : legs) {
                String airline = leg.path("airline").asString();
                if (!airline.isBlank()) {
                    airlines.add(airline);
                }
                String number = leg.path("flight_number").asString();
                if (!number.isBlank()) {
                    numbers.add(number);
                }
            }
            if (!seen.add(String.join(",", numbers) + "|" + price)) {
                continue;
            }
            List<String> stops = new ArrayList<>();
            for (JsonNode layover : option.path("layovers")) {
                String id = layover.path("id").asString();
                stops.add(minutes(layover.path("duration").asInt()) + " in " + layover.path("name").asString()
                    + (id.isBlank() ? "" : " (" + id + ")"));
            }

            Map<String, String> details = new LinkedHashMap<>(outbound.details());
            details.remove("departureToken");
            details.remove("typicalLowUsd");
            details.remove("typicalHighUsd");
            details.put("airline", String.join(" + ", airlines));
            details.put("returnFlight", numbers.isEmpty() ? details.get("airline") : String.join(", ", numbers));
            details.put("returnStops", String.valueOf(stops.size()));
            if (!stops.isEmpty()) {
                details.put("returnLayovers", String.join("; ", stops));
            } else {
                details.remove("returnLayovers");
            }
            int total = option.path("total_duration").asInt();
            if (total > 0) {
                details.put("returnDurationText", minutes(total));
            }
            if (departs != null && arrives != null && !arrives.toLocalDate().equals(departs.toLocalDate())) {
                details.put("returnArrivesDate", arrives.toLocalDate().toString());
            }
            details.put("returnChosen", "true");
            details.put("priceNote", "Google Flights fare for 1 adult for this outbound and return, economy, "
                + "taxes included");
            if (!googleUrl.isBlank()) {
                details.put("url", googleUrl);
            }

            LocalTime returnStart = departs == null ? null : departs.toLocalTime();
            LocalTime returnEnd = departs != null && arrives != null
                && arrives.toLocalDate().equals(departs.toLocalDate()) ? arrives.toLocalTime() : null;
            String id = ItemIds.of("ai-flight", details.get("from"), details.get("to"), outbound.date().toString(),
                outbound.endDate().toString(), details.get("outboundFlight"), details.get("returnFlight"));
            items.add(new ProviderItem(id, TripItemType.FLIGHT, details.get("airline"), outbound.location(), null,
                outbound.date(), outbound.endDate(), outbound.startTime(), outbound.endTime(), returnStart, returnEnd,
                PriceBasis.PER_PERSON_ROUND_TRIP, price, PRICE_CURRENCY, outbound.quantity(),
                outbound.quantityDescription(), outbound.destinationKey(), outbound.travelers(), details));
        }
        items.sort((a, b) -> a.unitPrice().compareTo(b.unitPrice()));
        return items.size() > MAX_RESULTS ? items.subList(0, MAX_RESULTS) : items;
    }

    // ---------- Hotels ----------

    List<ProviderItem> hotels(SearchCriteria c, String destinationKey) {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("engine", "google_hotels");
        params.put("q", "hotels in " + c.destination());
        params.put("check_in_date", c.startDate().toString());
        params.put("check_out_date", c.endDate().toString());
        params.put("adults", String.valueOf(Math.min(2, Math.max(1, c.travelers()))));   // one room
        params.put("currency", PRICE_CURRENCY.name());
        params.put("hl", "en");
        params.put("gl", "us");
        return readHotels(serpApi.search(params), c, destinationKey);
    }

    List<ProviderItem> readHotels(JsonNode root, SearchCriteria c, String destinationKey) {
        String googleUrl = root.path("search_metadata").path("google_hotels_url").asString();
        int travelers = Math.max(1, c.travelers());
        int rooms = (travelers + 1) / 2;
        int nights = (int) Math.max(1, ChronoUnit.DAYS.between(c.startDate(), c.endDate()));

        List<ProviderItem> items = new ArrayList<>();
        for (JsonNode p : root.path("properties")) {
            String name = p.path("name").asString().trim();
            JsonNode rate = p.path("rate_per_night");
            BigDecimal nightly = number(rate.path("extracted_lowest"));
            if (name.isEmpty() || nightly == null) {
                continue;   // no price for these dates (sold out or not shown)
            }
            BigDecimal rating = number(p.path("overall_rating"));
            if (rating != null) {
                rating = rating.setScale(1, RoundingMode.HALF_UP);
            }
            if (c.minRating() != null && (rating == null || rating.compareTo(c.minRating()) < 0)) {
                continue;
            }

            BigDecimal beforeTaxes = number(rate.path("extracted_before_taxes_fees"));
            boolean taxesIncluded = beforeTaxes != null && nightly.compareTo(beforeTaxes) > 0;
            // Google's own total for the whole stay (one room); the nightly price becomes its average
            BigDecimal stay = number(p.path("total_rate").path("extracted_lowest"));
            BigDecimal unit = stay != null
                ? stay.divide(BigDecimal.valueOf(nights), 2, RoundingMode.HALF_UP)
                : nightly.setScale(2, RoundingMode.HALF_UP);

            Map<String, String> details = new LinkedHashMap<>();
            details.put("priceSource", HOTELS_SOURCE);
            details.put("source", "Google Hotels");
            details.put("priceNote", (stay != null
                    ? "Google Hotels price for " + nights + (nights == 1 ? " night" : " nights") + ", averaged per night"
                    : "Google Hotels lowest nightly rate")
                + ", 2 adults, " + (taxesIncluded ? "taxes and fees included" : "before taxes and fees"));
            details.put("nightlyLowestUsd", nightly.toPlainString());
            String token = p.path("property_token").asString();
            if (!token.isBlank()) {
                details.put("propertyToken", token);
            }
            String link = p.path("link").asString();
            details.put("url", !link.isBlank() ? link : googleUrl);
            if (!link.isBlank() && link.contains("://")) {
                details.put("websiteName", link.replaceFirst("^https?://(www\\.)?", "").replaceFirst("/.*$", ""));
            }
            Integer stars = whole(p.path("extracted_hotel_class"));
            if (stars != null && stars >= 1 && stars <= 5) {
                details.put("stars", String.valueOf(stars));
            }
            String type = p.path("type").asString();
            if (!type.isBlank()) {
                details.put("kind", type);
            }
            long reviews = p.path("reviews").asLong();
            if (reviews > 0) {
                details.put("reviews", String.valueOf(reviews));
            }
            if (stay != null) {
                details.put("stayTotalUsd", stay.toPlainString());
            }
            JsonNode gps = p.path("gps_coordinates");
            if (gps.has("latitude") && gps.has("longitude")) {
                details.put("mapsUrl", "https://www.google.com/maps/search/?api=1&query="
                    + gps.path("latitude").asString() + "," + gps.path("longitude").asString());
            }
            List<String> sites = new ArrayList<>();
            for (JsonNode offer : p.path("prices")) {
                String source = offer.path("source").asString();
                BigDecimal offerRate = number(offer.path("rate_per_night").path("extracted_lowest"));
                if (!source.isBlank() && offerRate != null && sites.size() < 4) {
                    sites.add(source + " $" + offerRate.setScale(0, RoundingMode.HALF_UP).toPlainString());
                }
            }
            if (!sites.isEmpty()) {
                details.put("siteRates", String.join(" · ", sites));
            }
            details.put("nights", String.valueOf(nights));
            details.put("rooms", String.valueOf(rooms));
            details.put("checkOut", c.endDate().toString());
            details.put("bookingSearchUrl", "https://www.booking.com/searchresults.html?ss="
                + encode(name + ", " + c.destination()) + "&checkin=" + c.startDate() + "&checkout=" + c.endDate()
                + "&group_adults=" + travelers + "&no_rooms=" + rooms);

            LocalTime checkIn = clock(p.path("check_in_time").asString());
            // The same property on the same dates always gets the same ID (see ItemIds)
            String id = ItemIds.of("ai-hotel", token.isBlank() ? name : token, c.startDate().toString(),
                c.endDate().toString());
            items.add(new ProviderItem(id, TripItemType.HOTEL, name,
                nearby(p), rating, c.startDate(), c.endDate(),
                checkIn != null ? checkIn : LocalTime.of(15, 0), null, null, null,
                PriceBasis.PER_ROOM_PER_NIGHT, unit, PRICE_CURRENCY,
                rooms * nights, rooms + (rooms == 1 ? " room" : " rooms") + " x " + nights
                    + (nights == 1 ? " night" : " nights"),
                destinationKey, travelers, details));
            if (items.size() >= MAX_RESULTS) {
                break;
            }
        }
        return items;
    }

    // ---------- One hotel: every booking site's price ----------

    // Uses the hotel's property token from the search result. Cheapest first, the hotel's own site marked.
    public List<SitePrice> sitePrices(ProviderItem hotel, int travelers) {
        String token = hotel.details() == null ? null : hotel.details().get("propertyToken");
        if (token == null || token.isBlank()) {
            throw new IllegalArgumentException("Google didn't give a way to compare prices for this hotel");
        }
        if (!isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Comparing hotel prices needs SERPAPI_KEY.");
        }
        Map<String, String> params = new LinkedHashMap<>();
        params.put("engine", "google_hotels");
        params.put("property_token", token);
        params.put("q", hotel.name());
        params.put("check_in_date", hotel.date().toString());
        params.put("check_out_date", hotel.endDate().toString());
        params.put("adults", String.valueOf(Math.min(2, Math.max(1, travelers))));
        params.put("currency", PRICE_CURRENCY.name());
        params.put("hl", "en");
        params.put("gl", "us");
        try {
            return readSitePrices(serpApi.search(params));
        } catch (SerpApiException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "Google results aren't available right now (" + e.getMessage() + "). Try again in a minute.");
        }
    }

    List<SitePrice> readSitePrices(JsonNode root) {
        Map<String, SitePrice> bySource = new LinkedHashMap<>();
        List<JsonNode> entries = new ArrayList<>();
        root.path("featured_prices").forEach(entries::add);
        root.path("prices").forEach(entries::add);
        for (JsonNode e : entries) {
            String source = e.path("source").asString().trim();
            if (source.isEmpty() || bySource.containsKey(source.toLowerCase(Locale.ROOT))) {
                continue;
            }
            BigDecimal nightly = number(e.path("rate_per_night").path("extracted_lowest"));
            BigDecimal total = number(e.path("total_rate").path("extracted_lowest"));
            if (nightly == null && total == null) {
                continue;
            }
            BigDecimal before = number(e.path("rate_per_night").path("extracted_before_taxes_fees"));
            Boolean taxes = nightly == null || before == null ? null : nightly.compareTo(before) > 0;
            JsonNode cancel = e.path("free_cancellation");
            String link = e.path("link").asString();
            bySource.put(source.toLowerCase(Locale.ROOT), new SitePrice(source, link.isBlank() ? null : link,
                e.path("official").asBoolean(), nightly, total, taxes,
                cancel.isBoolean() ? cancel.asBoolean() : null));
        }
        List<SitePrice> prices = new ArrayList<>(bySource.values());
        prices.sort((a, b) -> {
            BigDecimal x = a.total() != null ? a.total() : a.nightly();
            BigDecimal y = b.total() != null ? b.total() : b.nightly();
            return x.compareTo(y);
        });
        return prices;
    }

    // "Near Kyoto Station" from the first nearby place, when Google gives one
    private static String nearby(JsonNode p) {
        JsonNode place = p.path("nearby_places").path(0);
        String name = place.path("name").asString();
        return name.isBlank() ? null : "Near " + name;
    }

    // ---------- Helpers ----------

    private static BigDecimal number(JsonNode node) {
        if (node.isNumber()) {
            BigDecimal value = node.decimalValue();
            return value.signum() > 0 ? value : null;
        }
        return null;
    }

    private static Integer whole(JsonNode node) {
        return node.isNumber() ? node.asInt() : null;
    }

    private static LocalDateTime dateTime(JsonNode node) {
        String value = node.asString();
        if (value.isBlank()) {
            return null;
        }
        try {
            return LocalDateTime.parse(value.trim(), GOOGLE_TIME);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static LocalTime clock(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return LocalTime.parse(value.trim().toUpperCase(Locale.US), CHECK_IN);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    // 1285 -> "21h 25m"
    static String minutes(int total) {
        int h = total / 60;
        int m = total % 60;
        return h == 0 ? m + "m" : m == 0 ? h + "h" : h + "h " + m + "m";
    }

    private static String encode(String text) {
        return URLEncoder.encode(text, StandardCharsets.UTF_8);
    }
}
