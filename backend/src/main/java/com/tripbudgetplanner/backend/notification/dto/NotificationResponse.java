package com.tripbudgetplanner.backend.notification.dto;

import java.time.LocalDateTime;

// Information sent to the frontend for each notification
public record NotificationResponse(
    Long id,
    String type,
    String message,
    boolean isRead,
    LocalDateTime createdAt,
    // TRIP_REMINDER, TRIP_INVITE or MEMBER_JOINED (type without its per-person suffix)
    String kind,
    Long tripId
) {}
