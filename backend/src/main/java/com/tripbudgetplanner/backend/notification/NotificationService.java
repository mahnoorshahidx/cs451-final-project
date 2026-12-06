package com.tripbudgetplanner.backend.notification;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tripbudgetplanner.backend.notification.dto.NotificationResponse;
import com.tripbudgetplanner.backend.trip.Trip;
import com.tripbudgetplanner.backend.member.TripMember;
import com.tripbudgetplanner.backend.member.TripMemberRepository;
import com.tripbudgetplanner.backend.trip.TripRepository;
import com.tripbudgetplanner.backend.user.User;

// Handles trip reminders and notifications
@Service
public class NotificationService {

    private final NotificationRepository notificationRepository;
    private final TripRepository tripRepository;

    public NotificationService(
            NotificationRepository notificationRepository,
            TripRepository tripRepository) {
        this.notificationRepository = notificationRepository;
        this.tripRepository = tripRepository;
    }

    // Notification types. The table allows one notification per (trip, type), so types that
    // can go to several people end in "#<id>" to keep each person's notification separate.
    // The owner's trip reminder keeps the original type so reminders already sent aren't repeated.
    static final String TRIP_REMINDER = "TRIP_REMINDER_7_DAYS";
    static final String TRIP_INVITE = "TRIP_INVITE";
    static final String MEMBER_JOINED = "MEMBER_JOINED";

    // Optional so code and tests that build this service by hand still work
    private TripMemberRepository memberRepository;
    private Clock clock = Clock.system(ZoneId.of("America/Chicago"));

    @Autowired(required = false)
    public void setMemberRepository(TripMemberRepository memberRepository) {
        this.memberRepository = memberRepository;
    }

    void setClock(Clock clock) {
        this.clock = clock;
    }

    // A reminder for every trip starting within the next 7 days (today included), so a trip
    // created less than a week ahead, or a day the server wasn't running, still gets one.
    // It goes to the owner and to everyone the trip is shared with (if they have reminders on).
    @Transactional
    public void generateTripReminders() {
        LocalDate today = LocalDate.now(clock);

        for (Trip trip : tripRepository.findByStartDateBetween(today, today.plusDays(7))) {
            String message = reminderMessage(trip, ChronoUnit.DAYS.between(today, trip.getStartDate()));

            remind(trip.getUser(), trip, TRIP_REMINDER, message);

            if (memberRepository != null) {
                for (TripMember member : memberRepository.findByTripIdOrderByJoinedAtAsc(trip.getId())) {
                    User user = member.getUser();
                    if (user != null) {
                        remind(user, trip, TRIP_REMINDER + "#" + user.getId(), message);
                    }
                }
            }
        }
    }

    private static String reminderMessage(Trip trip, long daysAway) {
        String where = trip.getDestination() == null || trip.getDestination().isBlank()
            ? trip.getName()
            : trip.getDestination();
        if (daysAway <= 0) {
            return "Your trip to " + where + " starts today. Have a great time!";
        }
        if (daysAway == 1) {
            return "Your trip to " + where + " starts tomorrow!";
        }
        return "Your trip to " + where + " starts in " + daysAway + " days!";
    }

    private void remind(User user, Trip trip, String type, String message) {
        // Skip people who turned trip reminders off
        if (user == null || !user.isTripRemindersEnabled()) {
            return;
        }
        save(user, trip, type, message);
    }

    // Someone invited this (existing) user to a trip by email
    @Transactional
    public void notifyInvited(User recipient, Trip trip, Long invitationId, String inviterName, String role) {
        if (recipient == null || trip == null) {
            return;
        }
        String who = inviterName == null || inviterName.isBlank() ? "Someone" : inviterName;
        save(recipient, trip, TRIP_INVITE + "#" + invitationId,
            who + " invited you to plan " + trip.getName() + " as " + roleWithArticle(role)
                + ". Open Shared Trips to accept.");
    }

    // Tell the trip owner that someone accepted their invitation
    @Transactional
    public void notifyJoined(Trip trip, User joiner, String role) {
        if (trip == null || joiner == null || trip.getUser() == null) {
            return;
        }
        String who = joiner.getName() == null || joiner.getName().isBlank() ? "Someone" : joiner.getName();
        save(trip.getUser(), trip, MEMBER_JOINED + "#" + joiner.getId(),
            who + " joined " + trip.getName() + " as " + roleWithArticle(role) + ".");
    }

    private static String roleWithArticle(String role) {
        return "EDITOR".equalsIgnoreCase(role) ? "an editor" : "a viewer";
    }

    // Saves once per (trip, type); a repeat is skipped
    private void save(User user, Trip trip, String type, String message) {
        if (notificationRepository.existsByTripIdAndType(trip.getId(), type)) {
            return;
        }
        Notification notification = new Notification();
        notification.setUser(user);
        notification.setTrip(trip);
        notification.setType(type);
        notification.setMessage(message);
        notificationRepository.save(notification);
    }

    // Gets the user's notifications
    @Transactional(readOnly = true)
    public List<NotificationResponse> getUserNotifications(Long userId) {
        return notificationRepository
                .findByUserIdOrderByCreatedAtDesc(userId)
                .stream()
                .filter(n -> !n.isDismissed())
                .map(this::toResponse)
                .toList();
    }

    // Removes one of the user's notifications from their list
    @Transactional
    public void dismiss(Long notificationId, Long userId) {
        Notification notification = notificationRepository
                .findByIdAndUserId(notificationId, userId)
                .orElseThrow(() -> new IllegalArgumentException("Notification not found"));
        notification.dismiss();
        notificationRepository.save(notification);
    }

    // Removes every notification the user has already read
    @Transactional
    public void clearRead(Long userId) {
        notificationRepository.dismissRead(userId);
    }

    // Marks every unread notification as read
    @Transactional
    public void markAllAsRead(Long userId) {
        notificationRepository.markAllRead(userId);
    }

    // Marks a notification as read
    @Transactional
    public void markAsRead(Long notificationId, Long userId) {

        Notification notification = notificationRepository
                .findByIdAndUserId(notificationId, userId)
                .orElseThrow(() ->
                    new IllegalArgumentException("Notification not found")
                );

        notification.setRead(true);
        notificationRepository.save(notification);
    }

    // Converts a notification into a frontend response
    private NotificationResponse toResponse(Notification notification) {
        return new NotificationResponse(
            notification.getId(),
            notification.getType(),
            notification.getMessage(),
            notification.isRead(),
            notification.getCreatedAt(),
            kindOf(notification.getType()),
            notification.getTrip() == null ? null : notification.getTrip().getId()
        );
    }

    // "TRIP_REMINDER_7_DAYS#12" -> "TRIP_REMINDER"
    static String kindOf(String type) {
        if (type == null) {
            return null;
        }
        String base = type.contains("#") ? type.substring(0, type.indexOf('#')) : type;
        return base.equals(TRIP_REMINDER) ? "TRIP_REMINDER" : base;
    }
}
