package com.tripbudgetplanner.backend.notification;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import com.tripbudgetplanner.backend.member.TripMember;
import com.tripbudgetplanner.backend.member.TripMemberRepository;
import com.tripbudgetplanner.backend.member.TripRole;
import com.tripbudgetplanner.backend.trip.Trip;
import com.tripbudgetplanner.backend.trip.TripRepository;
import com.tripbudgetplanner.backend.user.User;

// Trip reminders (any trip starting within 7 days, for everyone on the trip),
// invitation and "friend joined" notifications.
class NotificationServiceTest {

    // Today is 6 Dec 2026 in Chicago
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-06T15:00:00Z"), ZoneId.of("America/Chicago"));
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 6);

    private NotificationRepository notifications;
    private TripRepository trips;
    private TripMemberRepository members;
    private NotificationService service;
    private final List<Notification> saved = new ArrayList<>();

    private final User owner = user(1L, "Olivia");
    private final User friend = user(2L, "Eddie");

    @BeforeEach
    void setUp() {
        notifications = mock(NotificationRepository.class);
        trips = mock(TripRepository.class);
        members = mock(TripMemberRepository.class);
        service = new NotificationService(notifications, trips);
        service.setMemberRepository(members);
        service.setClock(CLOCK);
        when(notifications.save(any())).thenAnswer(call -> {
            saved.add(call.getArgument(0));
            return call.getArgument(0);
        });
    }

    @Test
    void aTripStartingIn3DaysGetsAReminderForTheOwnerAndEveryoneOnIt() {
        Trip trip = trip(10L, TODAY.plusDays(3));
        when(trips.findByStartDateBetween(TODAY, TODAY.plusDays(7))).thenReturn(List.of(trip));
        when(members.findByTripIdOrderByJoinedAtAsc(10L))
            .thenReturn(List.of(new TripMember(trip, friend, TripRole.EDITOR, Instant.now(), 1L)));

        service.generateTripReminders();

        assertEquals(2, saved.size());
        assertEquals(owner, saved.get(0).getUser());
        assertEquals("TRIP_REMINDER_7_DAYS", saved.get(0).getType());
        assertEquals("Your trip to Lisbon, Portugal starts in 3 days!", saved.get(0).getMessage());
        assertEquals(friend, saved.get(1).getUser());
        assertEquals("TRIP_REMINDER_7_DAYS#2", saved.get(1).getType());
    }

    @Test
    void tomorrowAndTodayReadNaturally() {
        Trip tomorrow = trip(10L, TODAY.plusDays(1));
        Trip today = trip(11L, TODAY);
        when(trips.findByStartDateBetween(TODAY, TODAY.plusDays(7))).thenReturn(List.of(tomorrow, today));

        service.generateTripReminders();

        assertEquals("Your trip to Lisbon, Portugal starts tomorrow!", saved.get(0).getMessage());
        assertEquals("Your trip to Lisbon, Portugal starts today. Have a great time!", saved.get(1).getMessage());
    }

    @Test
    void remindersAreSentOnceAndRespectTheSetting() {
        Trip trip = trip(10L, TODAY.plusDays(5));
        friend.setTripRemindersEnabled(false);
        when(trips.findByStartDateBetween(TODAY, TODAY.plusDays(7))).thenReturn(List.of(trip));
        when(members.findByTripIdOrderByJoinedAtAsc(10L))
            .thenReturn(List.of(new TripMember(trip, friend, TripRole.VIEWER, Instant.now(), 1L)));
        when(notifications.existsByTripIdAndType(10L, "TRIP_REMINDER_7_DAYS")).thenReturn(true);

        service.generateTripReminders();

        verify(notifications, never()).save(any());
    }

    @Test
    void invitedAndJoinedNotifications() {
        Trip trip = trip(10L, TODAY.plusDays(20));

        service.notifyInvited(friend, trip, 55L, "Olivia", "EDITOR");
        service.notifyJoined(trip, friend, "VIEWER");

        assertEquals(friend, saved.get(0).getUser());
        assertEquals("TRIP_INVITE#55", saved.get(0).getType());
        assertEquals("Olivia invited you to plan Lisbon trip as an editor. Open Shared Trips to accept.",
            saved.get(0).getMessage());
        assertEquals(owner, saved.get(1).getUser());
        assertEquals("MEMBER_JOINED#2", saved.get(1).getType());
        assertEquals("Eddie joined Lisbon trip as a viewer.", saved.get(1).getMessage());
    }

    @Test
    void theKindDropsThePerPersonPart() {
        assertEquals("TRIP_REMINDER", NotificationService.kindOf("TRIP_REMINDER_7_DAYS"));
        assertEquals("TRIP_REMINDER", NotificationService.kindOf("TRIP_REMINDER_7_DAYS#2"));
        assertEquals("TRIP_INVITE", NotificationService.kindOf("TRIP_INVITE#55"));
    }

    @Test
    void noMembersRepositoryStillRemindsTheOwner() {
        NotificationService plain = new NotificationService(notifications, trips);
        plain.setClock(CLOCK);
        when(trips.findByStartDateBetween(TODAY, TODAY.plusDays(7))).thenReturn(List.of(trip(10L, TODAY.plusDays(7))));

        plain.generateTripReminders();

        assertEquals(1, saved.size());
        assertEquals("TRIP_REMINDER_7_DAYS", saved.get(0).getType());
    }

    @Test
    void removedNotificationsAreHiddenAndNotSentAgain() {
        Trip trip = trip(10L, TODAY.plusDays(3));
        Notification reminder = new Notification();
        reminder.setUser(owner);
        reminder.setTrip(trip);
        reminder.setType("TRIP_REMINDER_7_DAYS");
        reminder.setMessage("Your trip to Lisbon, Portugal starts in 3 days!");
        when(notifications.findByIdAndUserId(7L, 1L)).thenReturn(java.util.Optional.of(reminder));
        when(notifications.findByUserIdOrderByCreatedAtDesc(1L)).thenReturn(List.of(reminder));

        service.dismiss(7L, 1L);

        assertEquals(true, reminder.isDismissed());
        assertEquals(0, service.getUserNotifications(1L).size());

        // The row still exists, so tomorrow's reminder run skips it
        when(notifications.existsByTripIdAndType(10L, "TRIP_REMINDER_7_DAYS")).thenReturn(true);
        when(trips.findByStartDateBetween(TODAY, TODAY.plusDays(7))).thenReturn(List.of(trip));
        service.generateTripReminders();
        verify(notifications, never()).save(org.mockito.ArgumentMatchers.argThat(n -> n != reminder));
    }

    @Test
    void youCantRemoveSomeoneElsesNotification() {
        when(notifications.findByIdAndUserId(7L, 2L)).thenReturn(java.util.Optional.empty());

        org.junit.jupiter.api.Assertions.assertThrows(IllegalArgumentException.class, () -> service.dismiss(7L, 2L));
    }

    @Test
    void clearingReadNotificationsHidesThem() {
        service.clearRead(1L);

        verify(notifications).dismissRead(1L);
    }

    // ---------- Helpers ----------

    private User user(Long id, String name) {
        User u = new User();
        ReflectionTestUtils.setField(u, "id", id);
        u.setName(name);
        return u;
    }

    private Trip trip(Long id, LocalDate start) {
        Trip t = new Trip();
        ReflectionTestUtils.setField(t, "id", id);
        t.setName("Lisbon trip");
        t.setDestination("Lisbon, Portugal");
        t.setStartDate(start);
        t.setUser(owner);
        return t;
    }
}
