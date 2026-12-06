package com.tripbudgetplanner.backend.notification;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

// Handles database operations for notifications
public interface NotificationRepository extends JpaRepository<Notification, Long> {

    // Gets a user's notifications, newest first
    List<Notification> findByUserIdOrderByCreatedAtDesc(Long userId);

    // Finds a notification only if it belongs to the user
    Optional<Notification> findByIdAndUserId(Long id, Long userId);

    // Checks whether a reminder already exists for a trip
    boolean existsByTripIdAndType(Long tripId, String type);

    // Marks all of a user's notifications as read
    @Modifying
    @Query("update Notification n set n.isRead = true where n.user.id = :userId and n.isRead = false")
    int markAllRead(@Param("userId") Long userId);

    // Removes (hides) all of a user's read notifications
    @Modifying
    @Query("update Notification n set n.dismissed = true where n.user.id = :userId and n.isRead = true")
    int dismissRead(@Param("userId") Long userId);

    // Deletes all of a trip's notifications (used when the trip is deleted, UC12)
    void deleteByTripId(Long tripId);
}
