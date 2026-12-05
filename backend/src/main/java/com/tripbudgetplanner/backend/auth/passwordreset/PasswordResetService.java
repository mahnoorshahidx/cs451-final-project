package com.tripbudgetplanner.backend.auth.passwordreset;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.Duration;
import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.tripbudgetplanner.backend.auth.twofactor.LoginChallengeRepository;
import com.tripbudgetplanner.backend.user.User;
import com.tripbudgetplanner.backend.user.UserRepository;

@Service
public class PasswordResetService {
    private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);
    private static final Duration VALID_FOR = Duration.ofMinutes(10);
    private static final int MAX_ATTEMPTS = 5;
    private final SecureRandom random = new SecureRandom();
    private final UserRepository users;
    private final PasswordResetChallengeRepository resets;
    private final LoginChallengeRepository loginChallenges;
    private final PasswordEncoder encoder;
    private final boolean consoleEnabled;

    public PasswordResetService(UserRepository users, PasswordResetChallengeRepository resets,
            LoginChallengeRepository loginChallenges, PasswordEncoder encoder,
            @Value("${app.auth.password-reset.console-enabled:false}") boolean consoleEnabled) {
        this.users = users;
        this.resets = resets;
        this.loginChallenges = loginChallenges;
        this.encoder = encoder;
        this.consoleEnabled = consoleEnabled;
    }

    // Unknown accounts get the same public response, but no reset code.
    @Transactional
    public void requestCode(String email) {
        requireDemoMode();
        User user = users.findByEmailForPasswordReset(normalize(email)).orElse(null);
        if (user == null)
            return;
        Instant now = Instant.now();
        PasswordResetChallenge reset = resets.findById(user.getId())
                .orElseGet(PasswordResetChallenge::new);
        // Prevent replacing an unused code before it expires.
        if (reset.usedAt == null &&
                reset.expiresAt != null &&
                now.isBefore(reset.expiresAt)) {
            return;
        }
        String code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        reset.userId = user.getId();
        reset.codeHash = encoder.encode(code);
        reset.expiresAt = now.plus(VALID_FOR);
        reset.attempts = 0;
        reset.usedAt = null;
        resets.save(reset);
        // Demo only: do not enable on a public server or use real accounts.
        log.warn("Password reset code for {}: {} (valid for 10 minutes)", user.getEmail(), code);
    }

    // Commit failed attempt counts even when returning an HTTP error.
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void resetPassword(String email, String code, String newPassword) {
        requireDemoMode();
        if (newPassword.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password exceeds BCrypt's 72-byte limit.");
        }
        User user = users.findByEmailForPasswordReset(normalize(email))
                .orElseThrow(PasswordResetService::invalidCode);
        PasswordResetChallenge reset = resets.findById(user.getId())
                .orElseThrow(PasswordResetService::invalidCode);
        Instant now = Instant.now();
        if (reset.usedAt != null || !now.isBefore(reset.expiresAt) || reset.attempts >= MAX_ATTEMPTS) {
            throw invalidCode();
        }
        if (!encoder.matches(code, reset.codeHash)) {
            reset.attempts++;
            resets.save(reset);
            throw invalidCode();
        }
        user.setPasswordHash(encoder.encode(newPassword));
        users.save(user);
        reset.usedAt = now;
        resets.save(reset);
        // Close login codes created before this password reset.
        for (var challenge : loginChallenges.findByUserIdAndClosedAtIsNull(user.getId())) {
            challenge.setClosedAt(now);
            loginChallenges.save(challenge);
        }
    }

    private void requireDemoMode() {
        if (!consoleEnabled) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Console password recovery is disabled.");
        }
    }

    private static String normalize(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    private static ResponseStatusException invalidCode() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Invalid or expired reset code. Request a new code after the 10-minute window.");
    }
}
