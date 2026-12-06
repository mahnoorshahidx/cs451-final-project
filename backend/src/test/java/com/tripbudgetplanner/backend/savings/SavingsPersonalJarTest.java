package com.tripbudgetplanner.backend.savings;

import static com.tripbudgetplanner.backend.member.SharedTripFixture.*;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import com.tripbudgetplanner.backend.bank.BankAccountRepository;
import com.tripbudgetplanner.backend.budget.TripBudgetRepository;
import com.tripbudgetplanner.backend.expense.ExpenseRepository;
import com.tripbudgetplanner.backend.member.SharedTripFixture;
import com.tripbudgetplanner.backend.member.TripInvitationRepository;
import com.tripbudgetplanner.backend.savings.dto.ContributionRequest;
import com.tripbudgetplanner.backend.savings.dto.MyJarRequest;
import com.tripbudgetplanner.backend.savings.dto.SavingsResponse;
import com.tripbudgetplanner.backend.trip.TripService;
import com.tripbudgetplanner.backend.trip.exception.TripAccessDeniedException;
import com.tripbudgetplanner.backend.user.UserRepository;

// Personal savings jars: the trip goal is split by everyone going (whether or not they use the app).
// Each person who saves in the app (owner, editors) has their own jar; the group jar adds up all the
// money actually added, so travelers who aren't on the app leave their part empty. Money can also be
// added "for the group", which fills the group jar but not your own. Nobody sees anyone else's contributions.
// Trip 10: Olivia owns it, Eddie is an editor, Vera a viewer.
class SavingsPersonalJarTest {

    private static final Long GOAL_ID = 100L;
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-11-25T18:00:00Z"), ZoneId.of("America/Chicago"));

    private SharedTripFixture f;
    private SavingsMemberTargetRepository targets;
    private SavingsContributionRepository contributions;
    private SavingsService service;

    private final SavingsContribution byOwner = contribution(1L, "50.00", OWNER_ID);
    private final SavingsContribution byEditor = contribution(2L, "100.00", EDITOR_ID);
    private final SavingsContribution legacy = contribution(3L, "25.00", null);   // counts as the owner's

    @BeforeEach
    void setUp() {
        f = new SharedTripFixture();
        f.trip.setNumberOfTravelers(2);   // just Olivia and Eddie, unless a test says otherwise
        SavingsGoalRepository goals = mock(SavingsGoalRepository.class);
        contributions = mock(SavingsContributionRepository.class);
        TripBudgetRepository budgets = mock(TripBudgetRepository.class);
        targets = mock(SavingsMemberTargetRepository.class);

        TripService tripService = new TripService(f.tripRepository, mock(UserRepository.class), goals, contributions,
            budgets, mock(ExpenseRepository.class), f.access, f.memberRepository, mock(TripInvitationRepository.class));
        service = new SavingsService(goals, contributions, tripService, budgets, mock(BankAccountRepository.class),
            f.access, CLOCK);
        service.setMemberRepository(f.memberRepository);
        service.setMemberTargetRepository(targets);

        SavingsGoal goal = new SavingsGoal(TRIP_ID);
        ReflectionTestUtils.setField(goal, "id", GOAL_ID);
        goal.setTargetAmount(new BigDecimal("2000.00"));
        goal.setInitialSavedAmount(new BigDecimal("100.00"));
        goal.setTargetDate(LocalDate.of(2027, 5, 1));
        when(goals.findByTripId(TRIP_ID)).thenReturn(Optional.of(goal));
        when(contributions.sumByGoalId(GOAL_ID)).thenReturn(new BigDecimal("175.00"));
        when(contributions.findBySavingsGoalIdOrderByTransactionDateDescIdDesc(GOAL_ID))
            .thenReturn(List.of(byOwner, byEditor, legacy));
        when(f.memberRepository.findByTripIdOrderByJoinedAtAsc(TRIP_ID))
            .thenReturn(List.of(f.editorMember, f.viewerMember));
        when(targets.findByTripId(TRIP_ID)).thenReturn(List.of());
    }

    @Test
    void theOwnersJarIsAnEqualShareWithTheirOwnMoney() {
        SavingsResponse r = service.getSavings(TRIP_ID, OWNER_ID).orElseThrow();

        // Owner and editor save; the viewer doesn't count
        assertEquals(2, r.tripJar().people());
        assertTrue(r.tripJar().shared());
        assertMoney("1000.00", r.myJar().target());
        assertFalse(r.myJar().customTarget());
        // 50 + 25 (legacy) + 100 saved before the goal
        assertMoney("175.00", r.myJar().saved());
        assertEquals(17, r.myJar().percentFunded());
        assertEquals(List.of(1L, 3L), ids(r));
    }

    @Test
    void theTripJarAddsEveryonesSavingsTogether() {
        SavingsResponse r = service.getSavings(TRIP_ID, EDITOR_ID).orElseThrow();

        assertMoney("2000.00", r.tripJar().target());
        assertMoney("275.00", r.tripJar().saved());   // 100 initial + 175 contributed
        assertEquals(13, r.tripJar().percentFunded());
    }

    @Test
    void anEditorSeesOnlyTheirOwnContributionsAndJar() {
        SavingsResponse r = service.getSavings(TRIP_ID, EDITOR_ID).orElseThrow();

        assertMoney("100.00", r.myJar().saved());
        assertMoney("900.00", r.myJar().remaining());
        assertEquals(List.of(2L), ids(r));
    }

    @Test
    void aViewerSeesOnlyTheTripTotal() {
        SavingsResponse r = service.getSavings(TRIP_ID, VIEWER_ID).orElseThrow();

        assertNull(r.myJar());
        assertTrue(r.contributions().isEmpty());
        assertMoney("275.00", r.tripJar().saved());
    }

    @Test
    void raisingYourOwnTargetRaisesTheTripJarButNotOthersJars() {
        SavingsMemberTarget eddie = new SavingsMemberTarget(TRIP_ID, EDITOR_ID);
        eddie.setTargetAmount(new BigDecimal("1500.00"));
        when(targets.findByTripId(TRIP_ID)).thenReturn(List.of(eddie));

        SavingsResponse forEddie = service.getSavings(TRIP_ID, EDITOR_ID).orElseThrow();
        SavingsResponse forOlivia = service.getSavings(TRIP_ID, OWNER_ID).orElseThrow();

        assertMoney("1500.00", forEddie.myJar().target());
        assertTrue(forEddie.myJar().customTarget());
        assertMoney("2500.00", forEddie.tripJar().target());
        assertMoney("1000.00", forOlivia.myJar().target());
        // The trip's own goal (and so the trip budget) is unchanged
        assertMoney("2000.00", forOlivia.targetAmount());
    }

    @Test
    void savingYourJarStoresYourTargetAndEmptyGoesBackToTheShare() {
        when(targets.findByTripIdAndUserId(TRIP_ID, EDITOR_ID)).thenReturn(Optional.empty());

        service.saveMyJar(TRIP_ID, new MyJarRequest(new BigDecimal("1200.00"), new BigDecimal("150.00")), EDITOR_ID);

        verify(targets).save(any(SavingsMemberTarget.class));

        SavingsMemberTarget existing = new SavingsMemberTarget(TRIP_ID, EDITOR_ID);
        existing.setTargetAmount(new BigDecimal("1200.00"));
        when(targets.findByTripIdAndUserId(TRIP_ID, EDITOR_ID)).thenReturn(Optional.of(existing));

        service.saveMyJar(TRIP_ID, new MyJarRequest(null, null), EDITOR_ID);

        verify(targets).delete(existing);
    }

    @Test
    void viewersCantSetAJar() {
        assertThrows(TripAccessDeniedException.class,
            () -> service.saveMyJar(TRIP_ID, new MyJarRequest(new BigDecimal("500.00"), null), VIEWER_ID));
        verify(targets, never()).save(any());
    }

    @Test
    void historyOnASharedTripListsOnlyYourOwn() {
        assertEquals(List.of(2L), service.contributionHistory(TRIP_ID, null, null, null, EDITOR_ID)
            .contributions().stream().map(SavingsResponse.Contribution::id).toList());
    }

    @Test
    void aSoloTripWorksLikeBefore() {
        f.trip.setNumberOfTravelers(1);
        when(f.memberRepository.findByTripIdOrderByJoinedAtAsc(TRIP_ID)).thenReturn(List.of(f.viewerMember));

        SavingsResponse r = service.getSavings(TRIP_ID, OWNER_ID).orElseThrow();

        assertFalse(r.tripJar().shared());
        assertMoney("2000.00", r.myJar().target());
        assertEquals(List.of(1L, 2L, 3L), ids(r));
    }

    @Test
    void friendsWhoArentOnTheAppStillGetAShareButLeaveTheGroupJarEmpty() {
        // Four people are going; only Olivia uses the app
        f.trip.setNumberOfTravelers(4);
        when(f.memberRepository.findByTripIdOrderByJoinedAtAsc(TRIP_ID)).thenReturn(List.of());

        SavingsResponse r = service.getSavings(TRIP_ID, OWNER_ID).orElseThrow();

        assertTrue(r.tripJar().shared());
        assertEquals(4, r.tripJar().people());
        assertMoney("500.00", r.myJar().target());          // 2000 / 4
        assertMoney("175.00", r.myJar().saved());           // her 50 + 25 (legacy) + 100 saved before the goal
        assertMoney("275.00", r.tripJar().saved());         // plus Eddie's 100 from before he left
        assertEquals(13, r.tripJar().percentFunded());
        assertEquals(List.of(1L, 2L, 3L), ids(r));          // nobody else saves in the app now, so she sees everything
    }

    @Test
    void moneyAddedForTheGroupFillsTheGroupJarButNotYourOwn() {
        byOwner.setForGroup(true);   // Olivia put her 50 in for everyone

        SavingsResponse r = service.getSavings(TRIP_ID, OWNER_ID).orElseThrow();

        assertMoney("125.00", r.myJar().saved());   // 25 + 100 initial, not the 50
        assertMoney("275.00", r.tripJar().saved());
        assertTrue(r.contributions().get(0).forGroup());
    }

    @Test
    void addingForTheGroupIsStored() {
        when(contributions.findBySavingsGoalIdOrderByTransactionDateDescIdDesc(GOAL_ID)).thenReturn(List.of());
        org.mockito.ArgumentCaptor<SavingsContribution> saved = org.mockito.ArgumentCaptor.forClass(SavingsContribution.class);

        service.addContribution(TRIP_ID, new ContributionRequest(new BigDecimal("60.00"), null, null, null, true), OWNER_ID);

        verify(contributions).save(saved.capture());
        assertTrue(saved.getValue().isForGroup());
    }

    @Test
    void aRemovedContributionIsListedButDoesntCount() {
        byOwner.markRemoved(LocalDate.of(2026, 11, 24));

        SavingsResponse r = service.getSavings(TRIP_ID, OWNER_ID).orElseThrow();

        assertMoney("125.00", r.myJar().saved());   // 25 + 100 initial, not the removed 50
        assertEquals(LocalDate.of(2026, 11, 24), r.contributions().get(0).removedOn());
        assertFalse(r.contributions().get(0).canDelete());
    }

    @Test
    void removingKeepsItAsARemoval() {
        when(contributions.findByIdAndSavingsGoalId(1L, GOAL_ID)).thenReturn(Optional.of(byOwner));

        service.deleteContribution(TRIP_ID, byOwner.getId(), OWNER_ID);

        assertTrue(byOwner.isRemoved());
        verify(contributions).save(byOwner);
        verify(contributions, never()).delete(any());
        assertThrows(IllegalArgumentException.class, () -> service.deleteContribution(TRIP_ID, byOwner.getId(), OWNER_ID));
    }

    // ---------- Helpers ----------

    private static List<Long> ids(SavingsResponse r) {
        return r.contributions().stream().map(SavingsResponse.Contribution::id).toList();
    }

    private static SavingsContribution contribution(Long id, String amount, Long createdBy) {
        SavingsContribution c = new SavingsContribution(GOAL_ID, null, new BigDecimal(amount),
            LocalDate.of(2026, 11, 1), "Saved", createdBy);
        ReflectionTestUtils.setField(c, "id", id);
        return c;
    }

    private static void assertMoney(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual), "expected " + expected + " but was " + actual);
    }
}
