package com.tripbudgetplanner.backend.search;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Locale;

// Item IDs for live search results that stay the same across searches: the same flight
// (same flights, same dates), hotel (same property, same dates) or place (same name, same day)
// always gets the same ID. So an item already on the itinerary shows "In your itinerary" in a
// new search, and adding it twice is refused (409), even after a backend restart.
final class ItemIds {

    private ItemIds() {
    }

    // "ai-flight-" + 32 hex characters, from the parts that identify the item
    static String of(String prefix, String... parts) {
        String key = String.join("|", parts).toLowerCase(Locale.ROOT).trim();
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            return prefix + "-" + HexFormat.of().formatHex(hash).substring(0, 32);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
