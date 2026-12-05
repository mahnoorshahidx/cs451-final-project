package com.tripbudgetplanner.backend.search;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import org.springframework.web.server.ResponseStatusException;

import com.tripbudgetplanner.backend.ai.AiClientException;
import com.tripbudgetplanner.backend.ai.AnthropicClient;
import com.tripbudgetplanner.backend.ai.AnthropicClient.WebSearchReply;
import com.tripbudgetplanner.backend.ai.AnthropicClient.WebSource;

import tools.jackson.databind.ObjectMapper;

// No real API calls: completeWithWebSearch is stubbed, parseJsonObject runs for real, and Google
// (flights and hotels) is a mock.
class AiTravelSearchProviderTest {

    private static final LocalDate START = LocalDate.of(2027, 6, 1);
    private static final LocalDate END = LocalDate.of(2027, 6, 5);

    private AnthropicClient ai;
    private GoogleTravelSearch google;
    private AiTravelSearchProvider provider;

    @BeforeEach
    void setUp() {
        ai = spy(new AnthropicClient(new ObjectMapper(), "test-key", "test-model", "https://example.invalid", 5, 512));
        google = mock(GoogleTravelSearch.class);
        provider = new AiTravelSearchProvider(ai, google, 3, Duration.ofSeconds(5), Clock.systemUTC());
    }

    private SearchCriteria restaurants() {
        return new SearchCriteria(TripItemType.RESTAURANT, "Kyoto, Japan", START, null, 3, null, null, null, null,
            null);
    }

    private void reply(String json, String... sourceUrls) {
        List<WebSource> sources = java.util.Arrays.stream(sourceUrls).map(u -> new WebSource(u, "page")).toList();
        doReturn(new WebSearchReply(json, sources))
            .when(ai).completeWithWebSearch(anyString(), anyString(), anyInt(), any(), anyInt());
    }

    @Test
    void restaurantResultsKeepTheFoundLinkAndArePricedPerPerson() {
        reply("""
            {"results": [{"name": "Gion Karyo", "location": "Gion", "url": "https://www.gion-karyo.com/en/",
              "rating": 4.6, "summary": "Seasonal kaiseki in a townhouse.", "priceLowUsd": 60, "priceHighUsd": 85,
              "priceBasis": "PER_PERSON", "priceNote": "Official dinner menu", "cuisine": "Kaiseki", "priceLevel": 3,
              "meal": "Dinner", "startTime": "18:30", "endTime": "20:30"}]}
            """, "https://www.gion-karyo.com/en/menu");

        List<ProviderItem> items = provider.search(restaurants());

        assertEquals(1, items.size());
        ProviderItem item = items.get(0);
        assertEquals("Gion Karyo", item.name());
        assertEquals(PriceBasis.PER_PERSON, item.priceBasis());
        // The budget uses the usual (higher) price; the lower one is kept as "from"
        assertEquals(new BigDecimal("85.00"), item.unitPrice());
        assertEquals("60.00", item.details().get("priceFromUsd"));
        assertEquals("ai_estimate", item.details().get("priceSource"));
        assertEquals(3, item.quantity());
        assertEquals(LocalTime.of(18, 30), item.startTime());
        assertEquals("https://www.gion-karyo.com/en/", item.details().get("url"));
        assertEquals("gion-karyo.com", item.details().get("source"));
        assertEquals(provider.destinationKey("Kyoto, Japan"), item.destinationKey());
        // Kept so it can be added later with the same price
        assertSame(item, provider.findItem(item.itemId()).orElseThrow());
    }

    @Test
    void aLinkFromAWebsiteTheAiNeverSearchedIsReplacedWithAGoogleSearch() {
        reply("""
            {"results": [{"name": "Made Up Cafe", "url": "https://made-up-cafe.example/menu", "priceUsd": 20}]}
            """, "https://www.tripadvisor.com/Restaurant_Review-real.html");

        ProviderItem item = provider.search(restaurants()).get(0);

        assertTrue(item.details().get("url").startsWith("https://www.google.com/search?q="));
        assertEquals("google.com", item.details().get("source"));
    }

    @Test
    void resultsWithoutAPriceOrNameAreDroppedAndDuplicatesKeptOnce() {
        reply("""
            {"results": [
              {"name": "No Price", "priceUsd": null},
              {"name": null, "priceUsd": 30},
              {"name": "Twice", "priceUsd": 25},
              {"name": "twice", "priceUsd": 26}
            ]}
            """);

        List<ProviderItem> items = provider.search(restaurants());

        assertEquals(1, items.size());
        assertEquals("Twice", items.get(0).name());
    }

    @Test
    void activitiesGetTimesEvenWhenTheAiLeavesThemOut() {
        reply("""
            {"results": [{"name": "Fushimi Inari hike", "priceUsd": 0.5},
                         {"name": "Private tea ceremony", "priceUsd": 300, "priceBasis": "PER_GROUP",
                          "startTime": "14:00", "durationHours": 2}]}
            """);
        SearchCriteria c = new SearchCriteria(TripItemType.ACTIVITY, "Kyoto", START, null, 3, null, null, null,
            "temples", null);

        List<ProviderItem> items = provider.search(c);

        assertEquals(LocalTime.of(10, 0), items.get(0).startTime());
        assertEquals(LocalTime.of(12, 0), items.get(0).endTime());
        assertEquals(3, items.get(0).quantity());
        ProviderItem tea = items.get(1);
        assertEquals(PriceBasis.PER_GROUP, tea.priceBasis());
        assertEquals(1, tea.quantity());
        assertEquals(LocalTime.of(14, 0), tea.startTime());
        assertEquals(LocalTime.of(16, 0), tea.endTime());
    }

    @Test
    void theSameSearchIsAnsweredFromMemoryButShowNewAsksAgain() {
        reply("""
            {"results": [{"name": "Place A", "priceUsd": 30}]}
            """);

        provider.search(restaurants());
        provider.search(restaurants());
        verify(ai, times(1)).completeWithWebSearch(anyString(), anyString(), anyInt(), any(), anyInt());

        provider.search(restaurants().withExclude(List.of("Place A")));
        verify(ai, times(1)).completeWithWebSearch(anyString(), contains("Place A"), anyInt(), any(), anyInt());
        verify(ai, times(2)).completeWithWebSearch(anyString(), anyString(), anyInt(), any(), anyInt());
    }

    @Test
    void minRatingFiltersOutLowerRatedResults() {
        reply("""
            {"results": [{"name": "Low", "rating": 3.2, "priceUsd": 20}, {"name": "High", "rating": 4.7, "priceUsd": 40}]}
            """);
        SearchCriteria c = new SearchCriteria(TripItemType.RESTAURANT, "Kyoto", START, null, 2, null, null, null,
            null, new BigDecimal("4"));

        List<ProviderItem> items = provider.search(c);

        assertEquals(1, items.size());
        assertEquals("High", items.get(0).name());
    }

    @Test
    void thePromptAsksForTheExactDayAndToday() {
        String prompt = AiTravelSearchProvider.userPrompt(restaurants(), LocalDate.of(2026, 12, 2));

        assertTrue(prompt.contains("Today is Wednesday, December 2, 2026"));
        assertTrue(prompt.contains("2027-06-01"));
    }

    @Test
    void aDayTripAreaIsSearchedInsteadOfTheWholeDestination() {
        String prompt = AiTravelSearchProvider.userPrompt(restaurants().withArea("Nara"), LocalDate.of(2026, 12, 2));

        assertTrue(prompt.contains("Search in: Nara"));
        assertTrue(prompt.contains("Trip destination: Kyoto, Japan"));
    }

    @Test
    void flightsAndHotelsComeFromGoogleNotTheAiAndAreKeptForAdding() {
        SearchCriteria flights = new SearchCriteria(TripItemType.FLIGHT, "Kyoto", START, END, 2, "ORD", null, null,
            null, null).withDestinationAirports("KIX");
        ProviderItem fare = new ProviderItem("ai-flight-1", TripItemType.FLIGHT, "EVA Air", "ORD → TPE → KIX", null,
            START, END, LocalTime.of(23, 30), null, null, null, PriceBasis.PER_PERSON_ROUND_TRIP,
            new BigDecimal("1629"), com.tripbudgetplanner.backend.currency.SupportedCurrency.USD, 2, "2 travelers",
            provider.destinationKey("Kyoto"), 2, java.util.Map.of("priceSource", "google_flights"));
        when(google.search(any(), anyString())).thenReturn(List.of(fare));

        assertEquals(List.of(fare), provider.search(flights));
        assertEquals(List.of(fare), provider.search(flights));   // second time from memory

        verify(google, times(1)).search(any(), anyString());
        verify(ai, never()).completeWithWebSearch(anyString(), anyString(), anyInt(), any(), anyInt());
        assertSame(fare, provider.findItem("ai-flight-1").orElseThrow());
    }

    @Test
    void aFailedAiCallIsA503AndUnknownIdsAreNotFound() {
        doThrow(new AiClientException("AI request returned HTTP 529."))
            .when(ai).completeWithWebSearch(anyString(), anyString(), anyInt(), any(), anyInt());

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> provider.search(restaurants()));
        assertEquals(503, e.getStatusCode().value());
        assertTrue(provider.findItem("ai-hotel-not-real").isEmpty());
    }

    @Test
    void withoutAnApiKeySearchExplainsHowToTurnItOn() {
        AnthropicClient noKey = new AnthropicClient(new ObjectMapper(), "", "m", "https://example.invalid", 5, 512);
        AiTravelSearchProvider off = new AiTravelSearchProvider(noKey, google, 3, Duration.ofSeconds(5),
            Clock.systemUTC());

        ResponseStatusException e = assertThrows(ResponseStatusException.class, () -> off.search(restaurants()));
        assertEquals(503, e.getStatusCode().value());
        assertTrue(e.getReason().contains("SEARCH_PROVIDER=mock"));
    }
}
