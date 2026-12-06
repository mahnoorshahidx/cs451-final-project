package com.tripbudgetplanner.backend.trip;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

// Handles database operations for trips
public interface TripRepository extends JpaRepository<Trip, Long> {

    // Dashboard list, soonest trip first
    List<Trip> findByUserIdOrderByStartDateAsc(Long userId);

    // Only finds the trip if it belongs to this user (the ownership check)
    Optional<Trip> findByIdAndUserId(Long id, Long userId);

    // Finds trips starting on a specific date
    List<Trip> findByStartDate(LocalDate startDate);

    // Trips starting in a date range (trip reminders: any trip starting within the next 7 days)
    List<Trip> findByStartDateBetween(LocalDate from, LocalDate to);
}
