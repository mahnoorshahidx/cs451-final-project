package com.tripbudgetplanner.backend.trip;

import java.util.Map;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.tripbudgetplanner.backend.trip.dto.CurrencyChangeResponse;

// PUT /api/trips/{id}/currency  { "currency": "GBP" }
// Switches the trip to another currency and converts everything recorded for it (owner only).
@RestController
@RequestMapping("/api/trips/{tripId}/currency")
public class TripCurrencyController {

    private final TripCurrencyService service;

    public TripCurrencyController(TripCurrencyService service) {
        this.service = service;
    }

    @PutMapping
    public CurrencyChangeResponse change(@PathVariable Long tripId, @RequestBody Map<String, String> body,
                                         @AuthenticationPrincipal Long userId) {
        String code = body == null ? null : body.get("currency");
        if (code == null || code.isBlank()) {
            throw new IllegalArgumentException("Choose a currency");
        }
        return service.changeCurrency(tripId, code, userId);
    }
}
