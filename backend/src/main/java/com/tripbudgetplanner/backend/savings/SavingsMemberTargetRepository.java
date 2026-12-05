package com.tripbudgetplanner.backend.savings;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface SavingsMemberTargetRepository extends JpaRepository<SavingsMemberTarget, Long> {

    Optional<SavingsMemberTarget> findByTripIdAndUserId(Long tripId, Long userId);

    List<SavingsMemberTarget> findByTripId(Long tripId);

    // Used when a trip is deleted
    void deleteByTripId(Long tripId);
}
