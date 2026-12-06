package com.tripbudgetplanner.backend.trip;

import static com.tripbudgetplanner.backend.member.SharedTripFixture.*;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import com.tripbudgetplanner.backend.budget.TripBudget;
import com.tripbudgetplanner.backend.budget.TripBudgetRepository;
import com.tripbudgetplanner.backend.currency.CurrencyService;
import com.tripbudgetplanner.backend.currency.ExchangeRates;
import com.tripbudgetplanner.backend.currency.SupportedCurrency;
import com.tripbudgetplanner.backend.currency.dto.ConversionResponse;
import com.tripbudgetplanner.backend.expense.Expense;
import com.tripbudgetplanner.backend.expense.ExpenseRepository;
import com.tripbudgetplanner.backend.itinerary.ItineraryActivity;
import com.tripbudgetplanner.backend.itinerary.ItineraryActivityRepository;
import com.tripbudgetplanner.backend.member.SharedTripFixture;
import com.tripbudgetplanner.backend.savings.SavingsContribution;
import com.tripbudgetplanner.backend.savings.SavingsContributionRepository;
import com.tripbudgetplanner.backend.savings.SavingsGoal;
import com.tripbudgetplanner.backend.savings.SavingsGoalRepository;
import com.tripbudgetplanner.backend.savings.SavingsMemberTarget;
import com.tripbudgetplanner.backend.savings.SavingsMemberTargetRepository;
import com.tripbudgetplanner.backend.trip.dto.CurrencyChangeResponse;
import com.tripbudgetplanner.backend.trip.exception.TripAccessDeniedException;

// Switching a trip from USD to GBP converts every amount recorded for it.
// Demo rates: 1 USD = 0.80 GBP = 150 JPY.
class TripCurrencyServiceTest {

    private SharedTripFixture f;
    private CurrencyService currency;
    private TripBudgetRepository budgets;
    private ExpenseRepository expenses;
    private SavingsGoalRepository goals;
    private SavingsContributionRepository contributions;
    private SavingsMemberTargetRepository targets;
    private ItineraryActivityRepository activities;
    private TripCurrencyService service;

    private TripBudget budget;
    private Expense expense;
    private SavingsGoal goal;
    private SavingsContribution contribution;
    private SavingsMemberTarget jar;
    private ItineraryActivity activity;

    @BeforeEach
    void setUp() {
        f = new SharedTripFixture();
        currency = mock(CurrencyService.class);
        budgets = mock(TripBudgetRepository.class);
        expenses = mock(ExpenseRepository.class);
        goals = mock(SavingsGoalRepository.class);
        contributions = mock(SavingsContributionRepository.class);
        targets = mock(SavingsMemberTargetRepository.class);
        activities = mock(ItineraryActivityRepository.class);
        service = new TripCurrencyService(f.tripRepository, f.access, currency, budgets, expenses, goals,
            contributions, targets, activities);

        Map<SupportedCurrency, BigDecimal> usd = new EnumMap<>(SupportedCurrency.class);
        for (SupportedCurrency c : SupportedCurrency.values()) {
            usd.put(c, BigDecimal.ONE);
        }
        usd.put(SupportedCurrency.GBP, new BigDecimal("0.80"));
        usd.put(SupportedCurrency.JPY, new BigDecimal("150"));
        ExchangeRates rates = new ExchangeRates(usd, null, ExchangeRates.FALLBACK);
        when(currency.currentRates()).thenReturn(rates);
        when(currency.convert(any(BigDecimal.class), any(SupportedCurrency.class), any(SupportedCurrency.class),
                any(ExchangeRates.class))).thenAnswer(call -> {
            BigDecimal amount = call.getArgument(0);
            SupportedCurrency from = call.getArgument(1);
            SupportedCurrency to = call.getArgument(2);
            ExchangeRates r = call.getArgument(3);
            BigDecimal converted = amount.multiply(r.rateFor(to)).divide(r.rateFor(from), to.getDecimalPlaces(),
                RoundingMode.HALF_UP);
            return new ConversionResponse(from.name(), to.name(), amount, BigDecimal.ONE, converted, null, r.source(), null);
        });

        budget = new TripBudget(TRIP_ID);
        budget.setCurrency("USD");
        budget.setTotalAmount(new BigDecimal("1000.00"));
        budget.getAllocations().put("Flights", new BigDecimal("600.00"));
        budget.getAllocations().put("Food", new BigDecimal("0.00"));
        when(budgets.findByTripId(TRIP_ID)).thenReturn(Optional.of(budget));

        expense = new Expense(f.trip);
        expense.setAmount(new BigDecimal("50.00"));
        when(expenses.findByTripIdOrderByExpenseDateDescIdDesc(TRIP_ID)).thenReturn(List.of(expense));

        goal = new SavingsGoal(TRIP_ID);
        ReflectionTestUtils.setField(goal, "id", 100L);
        goal.setTargetAmount(new BigDecimal("2000.00"));
        goal.setInitialSavedAmount(new BigDecimal("100.00"));
        goal.setTargetDate(LocalDate.of(2027, 5, 1));
        when(goals.findByTripId(TRIP_ID)).thenReturn(Optional.of(goal));

        contribution = new SavingsContribution(100L, null, new BigDecimal("25.00"), LocalDate.of(2026, 11, 1), null, OWNER_ID);
        when(contributions.findBySavingsGoalIdOrderByTransactionDateDescIdDesc(100L)).thenReturn(List.of(contribution));

        jar = new SavingsMemberTarget(TRIP_ID, EDITOR_ID);
        jar.setTargetAmount(new BigDecimal("1500.00"));
        when(targets.findByTripId(TRIP_ID)).thenReturn(List.of(jar));

        activity = new ItineraryActivity();
        activity.setEstimatedCost(new BigDecimal("40.00"), "USD");
        activity.setBudgetAmountAdded(new BigDecimal("40.00"), "USD");
        when(activities.findByTripId(TRIP_ID)).thenReturn(List.of(activity));
    }

    @Test
    void everythingIsConvertedToTheNewCurrency() {
        CurrencyChangeResponse r = service.changeCurrency(TRIP_ID, "gbp", OWNER_ID);

        assertEquals("USD", r.from());
        assertEquals("GBP", r.to());
        assertEquals("GBP", f.trip.getCurrency());
        assertEquals("GBP", budget.getCurrency());
        assertMoney("800.00", budget.getTotalAmount());
        assertMoney("480.00", budget.getAllocations().get("Flights"));
        assertMoney("0.00", budget.getAllocations().get("Food"));
        assertMoney("40.00", expense.getAmount());
        assertMoney("1600.00", goal.getTargetAmount());
        assertMoney("80.00", goal.getInitialSavedAmount());
        assertNull(goal.getPlannedMonthlyContribution());
        assertMoney("20.00", contribution.getAmount());
        assertMoney("1200.00", jar.getTargetAmount());
        assertMoney("32.00", activity.getEstimatedCost());
        assertEquals("GBP", activity.getCostCurrency());
        assertMoney("32.00", activity.getBudgetAmountAdded());
        assertEquals("GBP", activity.getBudgetAmountCurrency());
    }

    @Test
    void currenciesWithoutCentsAreRoundedToWholeUnits() {
        service.changeCurrency(TRIP_ID, "JPY", OWNER_ID);

        assertEquals(0, new BigDecimal("150000").compareTo(budget.getTotalAmount()));
        assertEquals(0, budget.getTotalAmount().scale());
    }

    @Test
    void theSameCurrencyChangesNothing() {
        CurrencyChangeResponse r = service.changeCurrency(TRIP_ID, "USD", OWNER_ID);

        assertEquals("none", r.source());
        verify(currency, never()).currentRates();
        assertMoney("1000.00", budget.getTotalAmount());
    }

    @Test
    void onlyTheOwnerCanSwitch() {
        assertThrows(TripAccessDeniedException.class, () -> service.changeCurrency(TRIP_ID, "GBP", EDITOR_ID));
        assertEquals("USD", f.trip.getCurrency());
    }

    @Test
    void anUnsupportedCodeIsRefused() {
        assertThrows(RuntimeException.class, () -> service.changeCurrency(TRIP_ID, "XYZ", OWNER_ID));
    }

    private static void assertMoney(String expected, BigDecimal actual) {
        assertEquals(0, new BigDecimal(expected).compareTo(actual), "expected " + expected + " but was " + actual);
    }
}
