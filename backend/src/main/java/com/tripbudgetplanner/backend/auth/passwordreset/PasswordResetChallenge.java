package com.tripbudgetplanner.backend.auth.passwordreset;

import java.time.Instant;
import jakarta.persistence.*;

@Entity
@Table(name = "password_reset_challenges")
public class PasswordResetChallenge {
    @Id
    @Column(name = "user_id")
    Long userId;

    @Column(name = "code_hash", nullable = false, length = 100)
    String codeHash;

    @Column(name = "expires_at", nullable = false)
    Instant expiresAt;

    @Column(nullable = false)
    int attempts;

    @Column(name = "used_at")
    Instant usedAt;

    protected PasswordResetChallenge() {}
}
