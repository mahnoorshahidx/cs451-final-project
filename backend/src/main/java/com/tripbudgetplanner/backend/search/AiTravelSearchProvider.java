package com.tripbudgetplanner.backend.search;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import com.tripbudgetplanner.backend.ai.AiClientException;
import com.tripbudgetplanner.backend.ai.AnthropicClient;
import com.tripbudgetplanner.backend.ai.AnthropicClient.WebSearchReply;
import com.tripbudgetplanner.backend.ai.AnthropicClient.WebSource;
import com.tripbudgetplanner.backend.currency.SupportedCurrency;

import tools.jackson.databind.JsonNode;

// UC6 travel search with live data (app.search.provider=ai, the default):
//  - Flights and hotels come from Google Flights and Google Hotels (GoogleTravelSearch, through SerpApi).
//    Exact prices and times from Google, no AI involved. Needs SERPAPI_KEY.
//  - Restaurants and things to do are found by Claude with a live web search (Anthropic's web search
//    tool): the top 5 real places with links. Their prices are the AI's estimates. Needs ANTHROPIC_API_KEY.
//
// For AI results, a link is only kept if its website was one of the search results; otherwise the
// result links to a Google search for it.
//
// Results are kept in memory for a few hours, so adding one to the trip uses the same price
// the person saw (the browser only sends the item ID). A restart forgets them: search again.
// The same search within 30 minutes (flights/hotels: 60) is answered from memory without a new request.
// For restaurants and activities, "Show 5 new" sends the names already shown (SearchCriteria.exclude).
//
// SEARCH_PROVIDER=mock uses the demo data instead.
@Component
@ConditionalOnProperty(name = "app.search.provider", havingValue = "ai")
public class AiTravelSearchProvider implements TravelSearchProvider {

    private static final Logger log = LoggerFactory.getLogger(AiTravelSearchProvider.class);

    static final String NAME = "ai";
    static final String NOTICE = "Flights and hotels: live Google prices. Restaurants and things to do: found by AI "
        + "with a web search, so their prices are estimates.";
    static final int RESULT_COUNT = 5;

    private static final SupportedCurrency PRICE_CURRENCY = SupportedCurrency.USD;
    private static final Duration ITEM_LIFETIME = Duration.ofHours(6);
    private static final Duration SEARCH_REUSE = Duration.ofMinutes(30);
    private static final Duration GOOGLE_REUSE = Duration.ofMinutes(60);
    private static final int MAX_STORED_ITEMS = 5000;

    private final AnthropicClient ai;
    private final GoogleTravelSearch google;
    private final Clock clock;
    private final int maxSearches;
    private final Duration timeout;

    // itemId -> the result, so adding it later uses the same name, link and price
    private final Map<String, Stored> items = new ConcurrentHashMap<>();
    // search -> its results, to answer the same search again for free
    private final Map<String, StoredSearch> searches = new ConcurrentHashMap<>();

    // itemId -> every booking site's price for that hotel (one SerpApi search each)
    private final Map<String, StoredPrices> sitePrices = new ConcurrentHashMap<>();

    private record Stored(ProviderItem item, Instant at) {}
    private record StoredPrices(List<com.tripbudgetplanner.backend.search.dto.HotelPricesResponse.SitePrice> prices,
                                Instant at) {}
    private record StoredSearch(List<ProviderItem> items, Instant at) {}

    @Autowired
    public AiTravelSearchProvider(AnthropicClient ai, GoogleTravelSearch google,
                                  @Value("${app.search.ai.max-web-searches:6}") int maxSearches,
                                  @Value("${app.search.ai.timeout-seconds:120}") int timeoutSeconds) {
        this(ai, google, maxSearches, Duration.ofSeconds(timeoutSeconds), Clock.systemUTC());
    }

    AiTravelSearchProvider(AnthropicClient ai, GoogleTravelSearch google, int maxSearches, Duration timeout,
                           Clock clock) {
        this.ai = ai;
        this.google = google;
        this.maxSearches = Math.max(1, maxSearches);
        this.timeout = timeout;
        this.clock = clock;
    }

    @Override
    public String name() {
        return NAME;
    }

    @Override
    public boolean live() {
        return true;
    }

    @Override
    public String notice() {
        return NOTICE;
    }

    @Override
    public String destinationKey(String destination) {
        String plain = Normalizer.normalize(destination == null ? "" : destination, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9]+", "_")
            .replaceAll("^_+|_+$", "");
        if (plain.isEmpty()) {
            return "trip";
        }
        return plain.length() > 40 ? plain.substring(0, 40) : plain;
    }

    @Override
    public Optional<ProviderItem> findItem(String itemId) {
        if (itemId == null) {
            return Optional.empty();
        }
        Stored stored = items.get(itemId);
        if (stored == null || stored.at().plus(ITEM_LIFETIME).isBefore(clock.instant())) {
            return Optional.empty();
        }
        return Optional.of(stored.item());
    }

    @Override
    public List<ProviderItem> search(SearchCriteria c) {
        forgetOld();
        if (c.type() == TripItemType.FLIGHT || c.type() == TripItemType.HOTEL) {
            return googleSearch(c);
        }
        if (!ai.isEnabled()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "AI search isn't set up: start the backend with ANTHROPIC_API_KEY, or set SEARCH_PROVIDER=mock "
                    + "to use demo data.");
        }

        String key = searchKey(c);
        StoredSearch earlier = searches.get(key);
        if (c.exclude().isEmpty() && earlier != null && earlier.at().plus(SEARCH_REUSE).isAfter(clock.instant())) {
            return earlier.items();
        }

        WebSearchReply reply;
        try {
            reply = ai.completeWithWebSearch(systemPrompt(), userPrompt(c, LocalDate.now(clock)), 4000, timeout,
                maxSearches);
        } catch (AiClientException e) {
            log.warn("AI travel search failed: {}", e.getMessage());
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "AI search isn't available right now (" + e.getMessage() + "). Try again in a minute.");
        }

        List<ProviderItem> found = parse(reply, c);
        if (found.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                "The AI couldn't find results for that search. Try again or change the filters.");
        }
        Instant now = clock.instant();
        found.forEach(item -> items.put(item.itemId(), new Stored(item, now)));
        searches.put(key, new StoredSearch(found, now));
        return found;
    }

    @Override
    public List<com.tripbudgetplanner.backend.search.dto.HotelPricesResponse.SitePrice> hotelSitePrices(
            ProviderItem hotel, int travelers) {
        StoredPrices earlier = sitePrices.get(hotel.itemId());
        if (earlier != null && earlier.at().plus(GOOGLE_REUSE).isAfter(clock.instant())) {
            return earlier.prices();
        }
        var prices = google.sitePrices(hotel, travelers);
        sitePrices.put(hotel.itemId(), new StoredPrices(prices, clock.instant()));
        return prices;
    }

    @Override
    public List<ProviderItem> flightReturns(ProviderItem outbound) {
        String key = "returns|" + outbound.itemId();
        StoredSearch earlier = searches.get(key);
        if (earlier != null && earlier.at().plus(GOOGLE_REUSE).isAfter(clock.instant())) {
            return earlier.items();
        }
        List<ProviderItem> found = google.returnFlights(outbound);
        Instant now = clock.instant();
        found.forEach(item -> items.put(item.itemId(), new Stored(item, now)));
        searches.put(key, new StoredSearch(found, now));
        return found;
    }

    // Every Google result (up to 30, cheapest flights first). The search service applies the price
    // filter, sorting and limit; the page shows 5 at a time.
    private List<ProviderItem> googleSearch(SearchCriteria c) {
        String key = searchKey(c);
        StoredSearch earlier = searches.get(key);
        if (earlier != null && earlier.at().plus(GOOGLE_REUSE).isAfter(clock.instant())) {
            return earlier.items();
        }
        List<ProviderItem> found = google.search(c, destinationKey(c.destination()));
        Instant now = clock.instant();
        found.forEach(item -> items.put(item.itemId(), new Stored(item, now)));
        searches.put(key, new StoredSearch(found, now));
        return found;
    }

    // ---------- Prompt (restaurants and activities) ----------

    static String systemPrompt() {
        return """
            You are a careful travel researcher. Use web search to find real, currently operating \
            restaurants, attractions, tours and experiences for the request. Only include places you actually \
            found in your search results. Never invent names or links. Prefer official websites, then \
            well-known booking or review sites.

            Prices: report what a visitor would really pay on the requested day, with taxes and fees: a \
            typical meal per person, or the ticket or tour price. "From $X" teasers and old prices are usually \
            too low. When unsure, estimate higher, not lower.

            After searching, reply with ONLY a JSON object, no other text.""";
    }

    private static final DateTimeFormatter LONG_DATE = DateTimeFormatter.ofPattern("EEEE, MMMM d, yyyy", Locale.US);

    static String userPrompt(SearchCriteria c, LocalDate today) {
        StringBuilder p = new StringBuilder();
        p.append("Today is ").append(LONG_DATE.format(today)).append(".\n");
        p.append("Trip destination: ").append(c.destination()).append('\n');
        if (c.area() != null) {
            p.append("Search in: ").append(c.area()).append(" (the traveler is there for the day; only include ")
                .append("places in or near ").append(c.area()).append(", not elsewhere in the destination)\n");
        }
        p.append("Travelers: ").append(c.travelers()).append('\n');

        switch (c.type()) {
            case RESTAURANT -> {
                p.append("Find the ").append(RESULT_COUNT).append(" best restaurants for a meal on ")
                    .append(c.startDate()).append(".\n");
                if (c.cuisine() != null) {
                    p.append("Cuisine: ").append(c.cuisine()).append('\n');
                }
                if (c.priceLevel() != null) {
                    p.append("Price level: ").append("$".repeat(c.priceLevel())).append(" (1 to 4)\n");
                }
            }
            default -> {
                p.append("Find the ").append(RESULT_COUNT).append(" best things to do on ")
                    .append(c.startDate()).append(" (tours, attractions, experiences).\n");
                if (c.keyword() != null) {
                    p.append("Looking for: ").append(c.keyword()).append('\n');
                }
            }
        }
        if (c.minRating() != null) {
            p.append("Only include options rated ").append(c.minRating().toPlainString())
                .append(" out of 5 or higher.\n");
        }
        if (!c.exclude().isEmpty()) {
            p.append("Do NOT include any of these (already shown): ").append(String.join("; ", c.exclude()))
                .append('\n');
        }

        p.append("""

            Reply with this JSON shape (null when unknown):
            {"results": [{
              "name": "...",
              "location": "neighborhood or address",
              "url": "the page you found it on (official site or booking page)",
              "rating": 4.5,
              "summary": "one short sentence on why it's a good pick",
              "priceLowUsd": 25,
              "priceHighUsd": 40,
              "priceDatesMatch": true,
              "priceBasis": "PER_PERSON | PER_GROUP",
              "priceNote": "where the price comes from and for which dates, a few words",
            """);
        switch (c.type()) {
            case RESTAURANT -> p.append("""
                  "cuisine": "...", "priceLevel": 2, "meal": "Lunch or Dinner",
                  "startTime": "HH:MM", "endTime": "HH:MM"
                """);
            default -> p.append("""
                  "kind": "Museum, Tour, ...", "durationHours": 2,
                  "startTime": "HH:MM", "endTime": "HH:MM"
                """);
        }
        p.append("}]}\n");
        p.append("priceLowUsd: the cheapest realistic price for this option on the exact dates (what a careful ")
            .append("booker could get today). priceHighUsd: the price most travelers would actually pay. Both are ")
            .append("for ONE unit of priceBasis: one person's meal or ticket, or the whole group for private ")
            .append("tours.\n")
            .append("priceDatesMatch: true only if a source showed a price for exactly these dates; false if you ")
            .append("adjusted a price from other dates or a general page.\n");
        p.append("Return exactly ").append(RESULT_COUNT).append(" results.");
        return p.toString();
    }

    // ---------- Reading the reply ----------

    List<ProviderItem> parse(WebSearchReply reply, SearchCriteria c) {
        JsonNode root;
        try {
            root = ai.parseJsonObject(reply.text());
        } catch (AiClientException e) {
            log.warn("AI travel search reply wasn't JSON: {}", e.getMessage());
            return List.of();
        }
        Set<String> knownHosts = new HashSet<>();
        for (WebSource source : reply.sources()) {
            String host = host(source.url());
            if (host != null) {
                knownHosts.add(host);
            }
        }

        List<ProviderItem> result = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        JsonNode list = root.path("results");
        for (int i = 0; i < list.size() && result.size() < RESULT_COUNT; i++) {
            ProviderItem item = toItem(list.get(i), c, knownHosts);
            if (item != null && seen.add(item.name().toLowerCase(Locale.ROOT))) {
                result.add(item);
            }
        }
        return result;
    }

    private ProviderItem toItem(JsonNode r, SearchCriteria c, Set<String> knownHosts) {
        String name = text(r, "name", 120);
        // The budget uses the higher price, so a trip isn't under-budgeted; the page shows "from" the lower one
        BigDecimal low = money(r.path("priceLowUsd"));
        BigDecimal high = money(r.path("priceHighUsd"));
        if (low == null && high == null) {
            low = money(r.path("priceUsd"));   // older reply shape
        }
        if (low != null && high != null && high.compareTo(low) < 0) {
            BigDecimal swap = low;
            low = high;
            high = swap;
        }
        BigDecimal price = high != null ? high : low;
        if (name == null || price == null) {
            return null;   // nothing to show or add without a name and a price
        }
        BigDecimal rating = rating(r.path("rating"));
        if (c.minRating() != null && rating != null && rating.compareTo(c.minRating()) < 0) {
            return null;
        }

        String location = text(r, "location", 200);
        Map<String, String> details = new LinkedHashMap<>();
        put(details, "summary", text(r, "summary", 300));
        put(details, "priceNote", text(r, "priceNote", 150));
        // The lower "from" price, in the same currency as the unit price (USD); the page converts it
        if (low != null && low.compareTo(price) < 0) {
            put(details, "priceFromUsd", low.toPlainString());
        }
        if (r.path("priceDatesMatch").isBoolean()) {
            put(details, "priceDatesMatch", String.valueOf(r.path("priceDatesMatch").asBoolean()));
        }

        // Keep the AI's link only if that website came up in its search; otherwise search for the name
        String url = text(r, "url", 500);
        String host = host(url);
        boolean trusted = host != null && knownHosts.stream().anyMatch(h -> h.equals(host)
            || h.endsWith("." + host) || host.endsWith("." + h));
        put(details, "url", trusted ? url : googleSearch(name + " " + (location != null ? location : c.area() != null ? c.area() : c.destination())));
        put(details, "source", trusted ? host.replaceFirst("^www\\.", "") : "google.com");

        int travelers = Math.max(1, c.travelers());
        // The same place on the same day always gets the same ID (see ItemIds)
        String id = ItemIds.of("ai-" + c.type().name().toLowerCase(Locale.ROOT), name, String.valueOf(c.startDate()));
        put(details, "priceSource", "ai_estimate");
        String destKey = destinationKey(c.destination());

        switch (c.type()) {
            case RESTAURANT -> {
                put(details, "cuisine", text(r, "cuisine", 40));
                Integer level = whole(r.path("priceLevel"));
                if (level != null && level >= 1 && level <= 4) {
                    put(details, "priceLevel", "$".repeat(level));
                }
                String meal = text(r, "meal", 20);
                put(details, "meal", meal);
                boolean lunch = meal != null && meal.toLowerCase(Locale.ROOT).contains("lunch");
                LocalTime[] times = times(r, lunch ? LocalTime.of(12, 30) : LocalTime.of(19, 0), Duration.ofMinutes(90));
                put(details, "mapsUrl", googleMaps(name + " " + (c.area() != null ? c.area() : c.destination())));
                return new ProviderItem(id, c.type(), name, location, rating, c.startDate(), null,
                    times[0], times[1], null, null, PriceBasis.PER_PERSON, price, PRICE_CURRENCY,
                    travelers, travelers + (travelers == 1 ? " person" : " people"), destKey, travelers, details);
            }
            case ACTIVITY -> {
                put(details, "kind", text(r, "kind", 40));
                Integer hours = whole(r.path("durationHours"));
                Duration length = Duration.ofHours(hours != null && hours > 0 && hours <= 10 ? hours : 2);
                if (hours != null && hours > 0 && hours <= 10) {
                    put(details, "durationHours", String.valueOf(hours));
                }
                boolean group = "PER_GROUP".equals(text(r, "priceBasis", 30));
                LocalTime[] times = times(r, LocalTime.of(10, 0), length);
                put(details, "mapsUrl", googleMaps(name + " " + (c.area() != null ? c.area() : c.destination())));
                return new ProviderItem(id, c.type(), name, location, rating, c.startDate(), null,
                    times[0], times[1], null, null, group ? PriceBasis.PER_GROUP : PriceBasis.PER_PERSON,
                    price, PRICE_CURRENCY, group ? 1 : travelers,
                    group ? "whole group" : travelers + (travelers == 1 ? " person" : " people"),
                    destKey, travelers, details);
            }
        }
        return null;
    }

    // Start and end on the same day; falls back to a sensible slot when the AI didn't say
    private static LocalTime[] times(JsonNode r, LocalTime fallbackStart, Duration fallbackLength) {
        LocalTime start = time(r, "startTime");
        LocalTime end = time(r, "endTime");
        if (start == null) {
            start = fallbackStart;
        }
        if (end == null || !end.isAfter(start)) {
            end = start.plus(fallbackLength);
            if (end.isBefore(start)) {
                end = LocalTime.of(23, 59);   // would run past midnight
            }
        }
        return new LocalTime[] { start, end };
    }

    // ---------- Small helpers ----------

    private static String text(JsonNode r, String field, int max) {
        JsonNode node = r.path(field);
        if (!node.isString() && !node.isNumber()) {
            return null;
        }
        String value = node.asString().trim();
        if (value.isEmpty() || "null".equalsIgnoreCase(value)) {
            return null;
        }
        return value.length() > max ? value.substring(0, max).trim() : value;
    }

    private static BigDecimal money(JsonNode node) {
        try {
            BigDecimal value = node.isNumber() ? node.decimalValue()
                : node.isString() ? new BigDecimal(node.asString().replaceAll("[^0-9.]", "")) : null;
            if (value == null || value.signum() <= 0 || value.compareTo(BigDecimal.valueOf(100_000)) > 0) {
                return null;
            }
            return value.setScale(2, RoundingMode.HALF_UP);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static BigDecimal rating(JsonNode node) {
        if (!node.isNumber()) {
            return null;
        }
        BigDecimal value = node.decimalValue();
        if (value.signum() < 0 || value.compareTo(BigDecimal.valueOf(5)) > 0) {
            return null;
        }
        return value.setScale(1, RoundingMode.HALF_UP);
    }

    private static Integer whole(JsonNode node) {
        if (node.isNumber()) {
            return (int) Math.round(node.asDouble());
        }
        if (node.isString()) {
            try {
                return Integer.parseInt(node.asString().trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    private static LocalTime time(JsonNode r, String field) {
        String value = text(r, field, 8);
        if (value == null) {
            return null;
        }
        try {
            String clean = value.length() == 4 && value.charAt(1) == ':' ? "0" + value : value;
            return LocalTime.parse(clean.length() > 5 ? clean.substring(0, 5) : clean);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static void put(Map<String, String> details, String key, String value) {
        if (value != null && !value.isBlank()) {
            details.put(key, value);
        }
    }

    static String host(String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            return null;
        }
        try {
            String host = URI.create(url.trim()).getHost();
            return host == null ? null : host.toLowerCase(Locale.ROOT);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String encode(String text) {
        return URLEncoder.encode(text, StandardCharsets.UTF_8);
    }

    private static String googleSearch(String query) {
        return "https://www.google.com/search?q=" + encode(query);
    }

    private static String googleMaps(String query) {
        return "https://www.google.com/maps/search/?api=1&query=" + encode(query);
    }

    // One search = type + destination + dates + travelers + filters
    private String searchKey(SearchCriteria c) {
        return String.join("|", c.type().name(), destinationKey(c.destination()), String.valueOf(c.startDate()),
            String.valueOf(c.endDate()), String.valueOf(c.travelers()), String.valueOf(c.origin()),
            String.valueOf(c.cuisine()), String.valueOf(c.priceLevel()), String.valueOf(c.keyword()),
            String.valueOf(c.minRating()), String.valueOf(c.destinationAirports()), String.valueOf(c.area()));
    }

    // Drops stored results past their lifetime, and the oldest ones if there are too many
    private void forgetOld() {
        Instant now = clock.instant();
        items.entrySet().removeIf(e -> e.getValue().at().plus(ITEM_LIFETIME).isBefore(now));
        searches.entrySet().removeIf(e -> e.getValue().at().plus(GOOGLE_REUSE).isBefore(now));
        sitePrices.entrySet().removeIf(e -> e.getValue().at().plus(GOOGLE_REUSE).isBefore(now));
        if (items.size() > MAX_STORED_ITEMS) {
            items.entrySet().stream()
                .sorted((x, y) -> x.getValue().at().compareTo(y.getValue().at()))
                .limit(items.size() - MAX_STORED_ITEMS)
                .map(Map.Entry::getKey)
                .toList()
                .forEach(items::remove);
        }
    }
}
