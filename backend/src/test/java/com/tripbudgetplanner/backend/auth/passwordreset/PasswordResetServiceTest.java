package com.tripbudgetplanner.backend.auth.passwordreset;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.server.ResponseStatusException;
import com.tripbudgetplanner.backend.auth.twofactor.LoginChallengeRepository;
import com.tripbudgetplanner.backend.user.User;
import com.tripbudgetplanner.backend.user.UserRepository;

class PasswordResetServiceTest {
    private final UserRepository users = mock(UserRepository.class);
    private final PasswordResetChallengeRepository resets = mock(PasswordResetChallengeRepository.class);
    private final LoginChallengeRepository logins = mock(LoginChallengeRepository.class);
    private final BCryptPasswordEncoder encoder = spy(new BCryptPasswordEncoder(4));
    private final User user = mock(User.class);
    private PasswordResetService service;
    private PasswordResetChallenge saved;
    private static final String EMAIL = "testuser@example.com";

    @BeforeEach
    void setUp() {
        when(users.findByEmailForPasswordReset(EMAIL)).thenReturn(Optional.of(user));
        when(user.getId()).thenReturn(7L);
        when(user.getEmail()).thenReturn(EMAIL);
        when(resets.findById(7L)).thenAnswer(i -> Optional.ofNullable(saved));
        when(resets.save(any(PasswordResetChallenge.class))).thenAnswer(i -> {
            saved = i.getArgument(0);
            return saved;
        });
        when(logins.findByUserIdAndClosedAtIsNull(7L)).thenReturn(List.of());
        service = new PasswordResetService(users, resets, logins, encoder, true);
    }

    private String issueCode() {
        service.requestCode(EMAIL);
        ArgumentCaptor<CharSequence> input = ArgumentCaptor.forClass(CharSequence.class);
        verify(encoder).encode(input.capture());
        return input.getValue().toString();
    }

    @Test
    void storesHashAndAllowsOneResetOnly() {
        String code = issueCode();
        assertTrue(code.matches("[0-9]{6}"));
        assertNotEquals(code, saved.codeHash);
        assertTrue(encoder.matches(code, saved.codeHash));
        service.resetPassword(EMAIL, code, "NewPass123");
        ArgumentCaptor<String> hash = ArgumentCaptor.forClass(String.class);
        verify(user).setPasswordHash(hash.capture());
        assertTrue(encoder.matches("NewPass123", hash.getValue()));
        assertNotNull(saved.usedAt);
        assertThrows(ResponseStatusException.class,
                () -> service.resetPassword(EMAIL, code, "OtherPass123"));
        verify(user, times(1)).setPasswordHash(any());
    }

    @Test
    void fiveWrongCodesLockChallengeAndRequestDoesNotRestartCounter() {
        String code = issueCode();
        String wrong = code.equals("000000") ? "111111" : "000000";
        for (int i = 0; i < 5; i++) {
            assertThrows(ResponseStatusException.class,
                    () -> service.resetPassword(EMAIL, wrong, "NewPass123"));
        }
        assertEquals(5, saved.attempts);
        String hash = saved.codeHash;
        service.requestCode(EMAIL);
        assertEquals(hash, saved.codeHash);
        assertEquals(5, saved.attempts);
        assertThrows(ResponseStatusException.class,
                () -> service.resetPassword(EMAIL, code, "NewPass123"));
        verify(user, never()).setPasswordHash(any());
    }

    @Test
    void expiredCodeIsRejected() {
        String code = issueCode();
        saved.expiresAt = Instant.now().minusSeconds(1);
        assertThrows(ResponseStatusException.class,
                () -> service.resetPassword(EMAIL, code, "NewPass123"));
        verify(user, never()).setPasswordHash(any());
    }

    @Test
    void unknownAccountDoesNotCreateAReset() {
        service.requestCode("missing@example.com");
        verifyNoInteractions(resets, encoder);
    }

    @Test
    void disabledDemoCannotIssueCodes() {
        var disabled = new PasswordResetService(users, resets, logins, encoder, false);
        assertThrows(ResponseStatusException.class, () -> disabled.requestCode(EMAIL));
        verifyNoInteractions(resets, encoder);
    }
}
