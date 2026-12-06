package com.tripbudgetplanner.backend.notification;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.tripbudgetplanner.backend.notification.dto.NotificationResponse;

// Handles notification API requests
@RestController
@RequestMapping("/api/notifications")
public class NotificationController {

    private final NotificationService notificationService;

    public NotificationController(NotificationService notificationService) {
        this.notificationService = notificationService;
    }

    // Gets notifications for the logged-in user
    @GetMapping
    public List<NotificationResponse> getNotifications(
            @AuthenticationPrincipal Long userId) {

        return notificationService.getUserNotifications(userId);
    }

    // Removes all of the logged-in user's read notifications
    @DeleteMapping("/read")
    public ResponseEntity<Void> clearRead(@AuthenticationPrincipal Long userId) {
        notificationService.clearRead(userId);
        return ResponseEntity.noContent().build();
    }

    // Removes one notification
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> dismiss(@PathVariable Long id, @AuthenticationPrincipal Long userId) {
        notificationService.dismiss(id, userId);
        return ResponseEntity.noContent().build();
    }

    // Marks all of the logged-in user's notifications as read
    @PatchMapping("/read-all")
    public ResponseEntity<Void> markAllAsRead(@AuthenticationPrincipal Long userId) {
        notificationService.markAllAsRead(userId);
        return ResponseEntity.noContent().build();
    }

    // Marks a notification as read
    @PatchMapping("/{id}/read")
    public ResponseEntity<Void> markAsRead(
            @PathVariable Long id,
            @AuthenticationPrincipal Long userId) {

        notificationService.markAsRead(id, userId);

        return ResponseEntity.noContent().build();
    }
}
