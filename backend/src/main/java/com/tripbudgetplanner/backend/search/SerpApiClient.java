package com.tripbudgetplanner.backend.search;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

// Calls SerpApi (https://serpapi.com), which returns Google Flights and Google Hotels results as JSON.
// The key comes from the SERPAPI_KEY environment variable. Without it, isEnabled() is false.
// Free plan: 250 searches a month. SerpApi doesn't count a repeat of the same search within an hour.
@Component
public class SerpApiClient {

    private static final Logger log = LoggerFactory.getLogger(SerpApiClient.class);

    private final ObjectMapper mapper;
    private final HttpClient http;
    private final String apiKey;
    private final String baseUrl;
    private final Duration timeout;

    public SerpApiClient(ObjectMapper mapper,
                         @Value("${app.search.serpapi.key:}") String apiKey,
                         @Value("${app.search.serpapi.base-url:https://serpapi.com}") String baseUrl,
                         @Value("${app.search.serpapi.timeout-seconds:40}") int timeoutSeconds) {
        this.mapper = mapper;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.timeout = Duration.ofSeconds(timeoutSeconds);
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        if (this.apiKey.isEmpty()) {
            log.info("SERPAPI_KEY is not set: flight and hotel search (Google Flights / Google Hotels) is off.");
        }
    }

    public boolean isEnabled() {
        return !apiKey.isEmpty();
    }

    // GET /search.json with the given parameters (engine, ...). Returns the JSON reply.
    // Throws SerpApiException on network problems, HTTP errors or an "error" in the reply.
    public JsonNode search(Map<String, String> params) {
        if (!isEnabled()) {
            throw new SerpApiException("SERPAPI_KEY is not set.");
        }
        Map<String, String> all = new LinkedHashMap<>(params);
        all.put("api_key", apiKey);
        String query = all.entrySet().stream()
            .filter(e -> e.getValue() != null)
            .map(e -> encode(e.getKey()) + "=" + encode(e.getValue()))
            .collect(Collectors.joining("&"));

        HttpRequest request = HttpRequest.newBuilder(URI.create(baseUrl + "/search.json?" + query))
            .timeout(timeout)
            .GET()
            .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new SerpApiException("Google results request failed: " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new SerpApiException("Google results request was interrupted.");
        }

        JsonNode root;
        try {
            root = mapper.readTree(response.body());
        } catch (JacksonException e) {
            throw new SerpApiException("Could not read the Google results (HTTP " + response.statusCode() + ").");
        }
        String error = root.path("error").asString();
        if (error != null && !error.isBlank()) {
            // "Google hasn't returned any results for this query." is not a failure: just no results
            if (error.toLowerCase().contains("hasn't returned any results")) {
                return root;
            }
            throw new SerpApiException(error);
        }
        if (response.statusCode() != 200) {
            // 401 = bad key, 429 = out of searches for the month
            throw new SerpApiException("Google results request returned HTTP " + response.statusCode() + ".");
        }
        return root;
    }

    private static String encode(String text) {
        return URLEncoder.encode(text, StandardCharsets.UTF_8);
    }

    public static class SerpApiException extends RuntimeException {
        public SerpApiException(String message) {
            super(message);
        }
    }
}
