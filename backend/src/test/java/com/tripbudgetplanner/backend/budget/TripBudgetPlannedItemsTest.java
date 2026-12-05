package com.tripbudgetplanner.backend.budget;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import java.math.BigDecimal;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.tripbudgetplanner.backend.budget.dto.BudgetChange;
import com.tripbudgetplanner.backend.currency.SupportedCurrency;
import com.tripbudgetplanner.backend.trip.TripAccessService;

// UC6: a planned search item makes its category AT LEAST the planned items' total,
// instead of being added on top of the trip's estimate
class TripBudgetPlannedItemsTest {

    private static final Long TRIP_ID = 4L;
    private static final Long USER_ID = 1L;

    private TripBudgetRepository repository;
    private TripBudgetService service;
    private TripBudget budget;

    @BeforeEach
    void setUp() {
        repository = mock(TripBudgetRepository.class);
        service = new TripBudgetService(repository, mock(TripAccessService.class));

        budget = new TripBudget(TRIP_ID);
        budget.setCurrency("USD");
        budget.setTotalAmount(new BigDecimal("3500"));
        budget.getAllocations().put("Flights", new BigDecimal("2200"));
        budget.getAllocations().put("Food", new BigDecimal("500"));
        when(repository.findByTripId(TRIP_ID)).thenReturn(Optional.of(budget));
    }

    private BudgetChange add(String category, String amount, String alreadyPlanned) {
        return service.addToCategory(TRIP_ID, category, new BigDecimal(amount), SupportedCurrency.USD, null, USER_ID,
            alreadyPlanned == null ? null : new BigDecimal(alreadyPlanned));
    }

    @Test
    void theFirstFlightReplacesTheEstimateWhenItCostsMore() {
        BudgetChange change = add("Flights", "3258", "0");

        assertEquals(0, new BigDecimal("3258").compareTo(budget.getAllocations().get("Flights")));
        assertEquals(0, new BigDecimal("1058").compareTo(change.amountAdded()));
        // Allocations are 3758 now, more than the 3500 total, so the total grows to match
        assertEquals(0, new BigDecimal("3758").compareTo(budget.getTotalAmount()));
    }

    @Test
    void aFlightTheEstimateAlreadyCoversChangesNothing() {
        BudgetChange change = add("Flights", "1500", "0");

        assertEquals(0, new BigDecimal("2200").compareTo(budget.getAllocations().get("Flights")));
        assertEquals(0, BigDecimal.ZERO.compareTo(change.amountAdded()));
        assertEquals(0, new BigDecimal("3500").compareTo(budget.getTotalAmount()));
    }

    @Test
    void moreItemsAreSummedWithTheOnesAlreadyPlanned() {
        // 1500 already planned (the estimate of 2200 covered it); another 1000 makes 2500
        BudgetChange change = add("Flights", "1000", "1500");

        assertEquals(0, new BigDecimal("2500").compareTo(budget.getAllocations().get("Flights")));
        assertEquals(0, new BigDecimal("300").compareTo(change.amountAdded()));
    }

    @Test
    void withoutThePlannedTotalTheAmountIsAddedOnTop() {
        BudgetChange change = add("Food", "40", null);

        assertEquals(0, new BigDecimal("540").compareTo(budget.getAllocations().get("Food")));
        assertEquals(0, new BigDecimal("40").compareTo(change.amountAdded()));
    }
}
