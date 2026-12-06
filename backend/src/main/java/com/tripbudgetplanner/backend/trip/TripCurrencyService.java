package com.tripbudgetplanner.backend.trip;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Map;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tripbudgetplanner.backend.budget.TripBudget;
import com.tripbudgetplanner.backend.budget.TripBudgetRepository;
import com.tripbudgetplanner.backend.currency.CurrencyService;
import com.tripbudgetplanner.backend.currency.ExchangeRates;
import com.tripbudgetplanner.backend.currency.SupportedCurrency;
import com.tripbudgetplanner.backend.expense.Expense;
import com.tripbudgetplanner.backend.expense.ExpenseRepository;
import com.tripbudgetplanner.backend.itinerary.ItineraryActivity;
import com.tripbudgetplanner.backend.itinerary.ItineraryActivityRepository;
import com.tripbudgetplanner.backend.savings.SavingsContribution;
import com.tripbudgetplanner.backend.savings.SavingsContributionRepository;
import com.tripbudgetplanner.backend.savings.SavingsGoal;
import com.tripbudgetplanner.backend.savings.SavingsGoalRepository;
import com.tripbudgetplanner.backend.savings.SavingsMemberTarget;
import com.tripbudgetplanner.backend.savings.SavingsMemberTargetRepository;
import com.tripbudgetplanner.backend.trip.dto.CurrencyChangeResponse;

// Switches a trip to another currency and converts every amount recorded for it:
// the budget (total and categories), expenses, the savings goal, contributions and
// personal jar targets, and itinerary cost estimates. One set of exchange rates is used
// for everything, so the amounts stay consistent with each other.
// Owner only. Unlike changing the currency in Edit Trip details (which is refused once
// money is recorded), this converts the amounts instead.
@Service
public class TripCurrencyService {

    private final TripRepository trips;
    private final TripAccessService tripAccess;
    private final CurrencyService currencyService;
    private final TripBudgetRepository budgets;
    private final ExpenseRepository expenses;
    private final SavingsGoalRepository goals;
    private final SavingsContributionRepository contributions;
    private final SavingsMemberTargetRepository memberTargets;
    private final ItineraryActivityRepository activities;

    public TripCurrencyService(TripRepository trips, TripAccessService tripAccess, CurrencyService currencyService,
                               TripBudgetRepository budgets, ExpenseRepository expenses, SavingsGoalRepository goals,
                               SavingsContributionRepository contributions,
                               SavingsMemberTargetRepository memberTargets, ItineraryActivityRepository activities) {
        this.trips = trips;
        this.tripAccess = tripAccess;
        this.currencyService = currencyService;
        this.budgets = budgets;
        this.expenses = expenses;
        this.goals = goals;
        this.contributions = contributions;
        this.memberTargets = memberTargets;
        this.activities = activities;
    }

    @Transactional
    public CurrencyChangeResponse changeCurrency(Long tripId, String code, Long userId) {
        SupportedCurrency to = SupportedCurrency.fromCode(code);   // 400 if unsupported
        Trip trip = tripAccess.ownedTrip(tripId, userId);           // 403/404 for others

        // Wait for any budget or itinerary change in progress on this trip
        budgets.lockTrip(tripId);

        SupportedCurrency from = SupportedCurrency.fromCode(trip.getCurrency());
        TripBudget budget = budgets.findByTripId(tripId).orElse(null);
        SupportedCurrency budgetFrom = budget == null || budget.getCurrency() == null
            ? from
            : supportedOrFail(budget.getCurrency());

        boolean nothingToDo = from == to && budgetFrom == to;
        ExchangeRates rates = nothingToDo ? null : currencyService.currentRates();
        String notice = null;

        if (!nothingToDo) {
            // Budget: from its own currency
            if (budget != null && budgetFrom != to) {
                budget.setTotalAmount(convert(budget.getTotalAmount(), budgetFrom, to, rates));
                Map<String, BigDecimal> allocations = budget.getAllocations();
                for (String category : new ArrayList<>(allocations.keySet())) {
                    allocations.put(category, convert(allocations.get(category), budgetFrom, to, rates));
                }
                budget.setCurrency(to.name());
                budgets.save(budget);
            }

            if (from != to) {
                // Expenses are in the trip's currency
                for (Expense expense : expenses.findByTripIdOrderByExpenseDateDescIdDesc(tripId)) {
                    expense.setAmount(convert(expense.getAmount(), from, to, rates));
                    expenses.save(expense);
                }

                // Savings goal, its contributions and personal jars
                SavingsGoal goal = goals.findByTripId(tripId).orElse(null);
                if (goal != null) {
                    goal.setTargetAmount(convert(goal.getTargetAmount(), from, to, rates));
                    goal.setInitialSavedAmount(convert(goal.getInitialSavedAmount(), from, to, rates));
                    goal.setPlannedMonthlyContribution(convert(goal.getPlannedMonthlyContribution(), from, to, rates));
                    goals.save(goal);
                    for (SavingsContribution c : contributions.findBySavingsGoalIdOrderByTransactionDateDescIdDesc(goal.getId())) {
                        c.setAmount(convert(c.getAmount(), from, to, rates));
                        contributions.save(c);
                    }
                }
                for (SavingsMemberTarget t : memberTargets.findByTripId(tripId)) {
                    t.setTargetAmount(convert(t.getTargetAmount(), from, to, rates));
                    t.setPlannedMonthlyContribution(convert(t.getPlannedMonthlyContribution(), from, to, rates));
                    memberTargets.save(t);
                }
            }

            // Itinerary: each cost is stored with its own currency
            for (ItineraryActivity a : activities.findByTripId(tripId)) {
                boolean changed = false;
                SupportedCurrency costFrom = currencyOr(a.getCostCurrency(), from);
                if (a.getEstimatedCost() != null && costFrom != null && costFrom != to) {
                    a.setEstimatedCost(convert(a.getEstimatedCost(), costFrom, to, rates), to.name());
                    changed = true;
                }
                SupportedCurrency addedFrom = currencyOr(a.getBudgetAmountCurrency(), budgetFrom);
                if (a.getBudgetAmountAdded() != null && addedFrom != null && addedFrom != to) {
                    a.setBudgetAmountAdded(convert(a.getBudgetAmountAdded(), addedFrom, to, rates), to.name());
                    changed = true;
                }
                if (changed) {
                    activities.save(a);
                }
            }

            trip.setCurrency(to.name());
            trips.save(trip);
            notice = rates.isLive() ? null
                : "Live exchange rates were unavailable, so fixed demo rates were used. Amounts are estimates.";
        }

        return new CurrencyChangeResponse(trip.getId(), from.name(), to.name(),
            rates == null ? null : rates.rateDate(), rates == null ? "none" : rates.source(), notice);
    }

    // Converts one amount; nulls stay null and zero stays zero
    private BigDecimal convert(BigDecimal amount, SupportedCurrency from, SupportedCurrency to, ExchangeRates rates) {
        if (amount == null) {
            return null;
        }
        if (amount.signum() <= 0 || from == to) {
            return amount.setScale(to.getDecimalPlaces(), RoundingMode.HALF_UP);
        }
        return currencyService.convert(amount.setScale(2, RoundingMode.HALF_UP), from, to, rates).convertedAmount();
    }

    private static SupportedCurrency currencyOr(String code, SupportedCurrency fallback) {
        if (code == null || code.isBlank()) {
            return fallback;
        }
        return SupportedCurrency.isSupported(code) ? SupportedCurrency.fromCode(code) : null;
    }

    private static SupportedCurrency supportedOrFail(String code) {
        if (!SupportedCurrency.isSupported(code)) {
            throw new IllegalArgumentException("This trip's budget is in " + code
                + ", which can't be converted automatically.");
        }
        return SupportedCurrency.fromCode(code);
    }
}
