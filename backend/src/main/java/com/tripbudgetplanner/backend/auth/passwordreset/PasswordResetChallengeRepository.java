package com.tripbudgetplanner.backend.auth.passwordreset;

import org.springframework.data.jpa.repository.JpaRepository;

public interface PasswordResetChallengeRepository
        extends JpaRepository<PasswordResetChallenge, Long> {}
