package com.tripbudgetplanner.backend.ai;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

// Thin wrapper around the Anthropic Messages API (https://docs.claude.com).
// Uses Java's built-in HttpClient, so no extra Maven dependency is needed.
//
// The API key comes from the ANTHROPIC_API_KEY environment variable (see application.properties).
// With no key set, isEnabled() is false and callers use the rule-based provider instead,
// so the app still runs for teammates who don't have a key.
@Component
public class AnthropicClient {

    private static final Logger log = LoggerFactory.getLogger(AnthropicClient.class);
    private static final String API_VERSION = "2023-06-01";

    private final ObjectMapper mapper;
    private final HttpClient http;
    private final String apiKey;
    private final String model;
    private final URI endpoint;
    private final Duration timeout;
    private final int maxTokens;

    public AnthropicClient(
        ObjectMapper mapper,
        @Value("${app.ai.api-key:}") String apiKey,
        @Value("${app.ai.model:claude-haiku-5-5}") String model,
        @Value("${app.ai.base-url:https://api.anthropic.com}") String baseUrl,
        @Value("${app.ai.timeout-seconds:20}") int timeoutSeconds,
        @Value("${app.ai.max-tokens:1024}") int maxTokens
    ) {
        this.mapper = mapper;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model;
        this.endpoint = URI.create(baseUrl.replaceAll("/+$", "") + "/v1/messages");
        this.timeout = Duration.ofSeconds(timeoutSeconds);
        this.maxTokens = maxTokens;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

        if (this.apiKey.isEmpty()) {
            log.info("ANTHROPIC_API_KEY is not set: AI recommendations are off, using rule-based recommendations.");
        } else {
            log.info("AI recommendations are on (model {}).", model);
        }
    }

    public boolean isEnabled() {
        return !apiKey.isEmpty();
    }

    // Sends one system + user message and returns the model's text reply.
    // Throws AiClientException on any network, HTTP or format problem.
    public String complete(String systemPrompt, String userPrompt) {
        return complete(systemPrompt, userPrompt, maxTokens, timeout);
    }

    // Same as above, with a custom length limit and timeout for longer replies (e.g. itineraries).
    public String complete(String systemPrompt, String userPrompt, int maxTokens, Duration timeout) {
        if (!isEnabled()) {
            throw new AiClientException("AI is not configured (no API key).");
        }

        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("max_tokens", maxTokens);
        body.put("system", systemPrompt);
        ArrayNode messages = body.putArray("messages");
        ObjectNode user = messages.addObject();
        user.put("role", "user");
        user.put("content", userPrompt);

        HttpRequest request;
        try {
            request = HttpRequest.newBuilder(endpoint)
                .timeout(timeout)
                .header("content-type", "application/json")
                .header("x-api-key", apiKey)
                .header("anthropic-version", API_VERSION)
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build();
        } catch (JacksonException e) {
            throw new AiClientException("Could not build the AI request.", e);
        }

        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new AiClientException("AI request failed: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AiClientException("AI request was interrupted.", e);
        }

        if (response.statusCode() != 200) {
            // Don't log the body in full: it can be long. The status code is enough to debug most problems
            // (401 = bad key, 429 = rate limited, 529 = overloaded).
            throw new AiClientException("AI request returned HTTP " + response.statusCode() + ".");
        }

        try {
            JsonNode root = mapper.readTree(response.body());
            if ("max_tokens".equals(root.path("stop_reason").asString())) {
                log.warn("AI reply hit the {}-token limit and was cut off.", maxTokens);
            }
            StringBuilder text = new StringBuilder();
            JsonNode content = root.path("content");
            for (int i = 0; i < content.size(); i++) {
                JsonNode block = content.get(i);
                if ("text".equals(block.path("type").asString())) {
                    text.append(block.path("text").asString());
                }
            }
            if (text.isEmpty()) {
                throw new AiClientException("AI response had no text.");
            }
            return text.toString();
        } catch (JacksonException e) {
            throw new AiClientException("Could not read the AI response.", e);
        }
    }

    // ---------- Web search (UC6 AI travel search) ----------

    // A page the model saw while searching
    public record WebSource(String url, String title) {}

    // The model's final text (after its last search) and every page it saw or cited
    public record WebSearchReply(String text, List<WebSource> sources) {}

    // Like complete(), but the model may search the web first (Anthropic's server-side web search
    // tool, billed per search). maxSearches caps how many searches it can run.
    // Long searches can pause ("pause_turn"); the conversation is then sent back to let it finish.
    public WebSearchReply completeWithWebSearch(String systemPrompt, String userPrompt, int maxTokens,
                                                Duration timeout, int maxSearches) {
        if (!isEnabled()) {
            throw new AiClientException("AI is not configured (no API key).");
        }

        ObjectNode body = mapper.createObjectNode();
        body.put("model", model);
        body.put("max_tokens", maxTokens);
        body.put("system", systemPrompt);
        ObjectNode tool = body.putArray("tools").addObject();
        tool.put("type", "web_search_20250305");
        tool.put("name", "web_search");
        tool.put("max_uses", maxSearches);
        ArrayNode messages = body.putArray("messages");
        ObjectNode user = messages.addObject();
        user.put("role", "user");
        user.put("content", userPrompt);

        Map<String, WebSource> sources = new LinkedHashMap<>();
        for (int round = 0; round < 3; round++) {
            JsonNode root = send(body, timeout);
            JsonNode content = root.path("content");

            // Text after the last search result is the answer; text before it is "Let me search..."
            List<String> texts = new ArrayList<>();
            for (int i = 0; i < content.size(); i++) {
                JsonNode block = content.get(i);
                String type = block.path("type").asString();
                if ("web_search_tool_result".equals(type)) {
                    texts.clear();
                    JsonNode results = block.path("content");
                    for (int j = 0; j < results.size(); j++) {
                        addSource(sources, results.get(j));
                    }
                } else if ("text".equals(type)) {
                    texts.add(block.path("text").asString());
                    JsonNode citations = block.path("citations");
                    for (int j = 0; j < citations.size(); j++) {
                        addSource(sources, citations.get(j));
                    }
                }
            }

            if ("pause_turn".equals(root.path("stop_reason").asString())) {
                // Send its work so far back so it can carry on where it stopped
                ObjectNode assistant = messages.addObject();
                assistant.put("role", "assistant");
                assistant.set("content", content);
                continue;
            }
            if ("max_tokens".equals(root.path("stop_reason").asString())) {
                log.warn("AI web search reply hit the {}-token limit and was cut off.", maxTokens);
            }
            String text = String.join("", texts);
            if (text.isBlank()) {
                throw new AiClientException("AI response had no text.");
            }
            return new WebSearchReply(text, new ArrayList<>(sources.values()));
        }
        throw new AiClientException("AI web search took too many steps.");
    }

    private static void addSource(Map<String, WebSource> sources, JsonNode node) {
        String url = node.path("url").asString();
        if (url != null && url.startsWith("http") && !sources.containsKey(url)) {
            sources.put(url, new WebSource(url, node.path("title").asString()));
        }
    }

    // Posts a request body and returns the parsed JSON reply
    private JsonNode send(ObjectNode body, Duration timeout) {
        HttpRequest request;
        try {
            request = HttpRequest.newBuilder(endpoint)
                .timeout(timeout)
                .header("content-type", "application/json")
                .header("x-api-key", apiKey)
                .header("anthropic-version", API_VERSION)
                .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(body)))
                .build();
        } catch (JacksonException e) {
            throw new AiClientException("Could not build the AI request.", e);
        }

        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new AiClientException("AI request failed: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AiClientException("AI request was interrupted.", e);
        }

        if (response.statusCode() != 200) {
            // 400 here usually means web search is turned off for the API organization (Claude Console)
            throw new AiClientException("AI request returned HTTP " + response.statusCode() + ".");
        }
        try {
            return mapper.readTree(response.body());
        } catch (JacksonException e) {
            throw new AiClientException("Could not read the AI response.", e);
        }
    }

    // Parses the model's reply as JSON, tolerating ```json fences or text around the object.
    public JsonNode parseJsonObject(String text) {
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start < 0 || end <= start) {
            throw new AiClientException("AI reply was not JSON.");
        }
        try {
            JsonNode node = mapper.readTree(text.substring(start, end + 1));
            if (!node.isObject()) {
                throw new AiClientException("AI reply was not a JSON object.");
            }
            return node;
        } catch (JacksonException e) {
            JsonNode repaired = repairCutOffList(text.substring(start));
            if (repaired != null) {
                log.warn("AI reply was cut off; kept the complete items before the cut.");
                return repaired;
            }
            throw new AiClientException("AI reply was not valid JSON.", e);
        }
    }

    // A reply cut off by the token limit looks like {"activities": [ {...}, {...}, {"da
    // Keeps everything up to the last complete item and closes the list and the object.
    // Returns null when no such cut point gives valid JSON.
    private JsonNode repairCutOffList(String text) {
        int tries = 0;
        for (int end = text.lastIndexOf('}'); end > 0 && tries < 200; end = text.lastIndexOf('}', end - 1), tries++) {
            try {
                JsonNode node = mapper.readTree(text.substring(0, end + 1) + "]}");
                if (node.isObject()) {
                    return node;
                }
            } catch (JacksonException ignored) {
                // Not a cut point between items; try the previous closing brace
            }
        }
        return null;
    }
}