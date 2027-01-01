package com.example.starter.base.security;

import jakarta.annotation.PostConstruct;
import jakarta.enterprise.context.ApplicationScoped;
import org.eclipse.microprofile.config.inject.ConfigProperty;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

@ApplicationScoped
public class AdminSessionService {

    public static final String SESSION_COOKIE_NAME = "vp_admin_session";
    private static final int MAX_FAILED_ATTEMPTS = 5;
    private static final long RATE_LIMIT_WINDOW_SECONDS = 300; // 5 minutes

    @ConfigProperty(name = "admin.password")
    Optional<String> adminPasswordOpt;

    @ConfigProperty(name = "admin.session-secret")
    Optional<String> sessionSecretOpt;

    @ConfigProperty(name = "admin.session-ttl-hours", defaultValue = "24")
    long sessionTtlHours;

    @ConfigProperty(name = "quarkus.profile", defaultValue = "prod")
    String profile;

    private String adminPassword;
    private byte[] signingKey;
    private final ConcurrentHashMap<String, AttemptWindow> failedAttempts = new ConcurrentHashMap<>();

    @PostConstruct
    void init() {
        this.adminPassword = adminPasswordOpt.orElse("");
        if ("prod".equalsIgnoreCase(profile) && adminPassword.isBlank()) {
            throw new IllegalStateException("ADMIN_PASSWORD must be configured in production profile.");
        }
        String sessionSecret = sessionSecretOpt.orElse("");
        String keyMaterial = !sessionSecret.isBlank()
                ? sessionSecret
                : "vp-admin-session:" + adminPassword;
        this.signingKey = sha256(keyMaterial.getBytes(StandardCharsets.UTF_8));
    }

    public boolean isDevMode() {
        return "dev".equalsIgnoreCase(profile);
    }

    public int getSessionMaxAgeSeconds() {
        return (int) (sessionTtlHours * 3600L);
    }

    public boolean verifyPassword(String candidate) {
        if (candidate == null || adminPassword == null || adminPassword.isBlank()) {
            return false;
        }
        byte[] expectedHash = sha256(adminPassword.getBytes(StandardCharsets.UTF_8));
        byte[] candidateHash = sha256(candidate.getBytes(StandardCharsets.UTF_8));
        return MessageDigest.isEqual(expectedHash, candidateHash);
    }

    public String createSessionToken() {
        long expiresAt = Instant.now().getEpochSecond() + (sessionTtlHours * 3600L);
        String payload = String.valueOf(expiresAt);
        byte[] mac = hmacSha256(payload.getBytes(StandardCharsets.UTF_8));
        String signature = Base64.getUrlEncoder().withoutPadding().encodeToString(mac);
        return payload + "." + signature;
    }

    public boolean isValidSessionToken(String token) {
        if (token == null || token.isBlank()) {
            return false;
        }
        int dot = token.indexOf('.');
        if (dot <= 0 || dot == token.length() - 1) {
            return false;
        }
        String payload = token.substring(0, dot);
        String sigPart = token.substring(dot + 1);
        long expiresAt;
        try {
            expiresAt = Long.parseLong(payload);
        } catch (NumberFormatException e) {
            return false;
        }
        if (Instant.now().getEpochSecond() >= expiresAt) {
            return false;
        }
        byte[] providedSig;
        try {
            providedSig = Base64.getUrlDecoder().decode(sigPart);
        } catch (IllegalArgumentException e) {
            return false;
        }
        byte[] expectedSig = hmacSha256(payload.getBytes(StandardCharsets.UTF_8));
        return MessageDigest.isEqual(expectedSig, providedSig);
    }

    public boolean isRateLimited(String clientIp) {
        if (clientIp == null || clientIp.isBlank()) {
            return false;
        }
        AttemptWindow window = failedAttempts.get(clientIp);
        if (window == null) {
            return false;
        }
        long now = Instant.now().getEpochSecond();
        if (now - window.windowStartEpochSec > RATE_LIMIT_WINDOW_SECONDS) {
            failedAttempts.remove(clientIp);
            return false;
        }
        return window.count >= MAX_FAILED_ATTEMPTS;
    }

    public void recordFailedAttempt(String clientIp) {
        if (clientIp == null || clientIp.isBlank()) {
            return;
        }
        long now = Instant.now().getEpochSecond();
        failedAttempts.compute(clientIp, (k, existing) -> {
            if (existing == null || now - existing.windowStartEpochSec > RATE_LIMIT_WINDOW_SECONDS) {
                return new AttemptWindow(now, 1);
            }
            return new AttemptWindow(existing.windowStartEpochSec, existing.count + 1);
        });
    }

    public void clearAttempts(String clientIp) {
        if (clientIp != null && !clientIp.isBlank()) {
            failedAttempts.remove(clientIp);
        }
    }

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256", e);
        }
    }

    private static byte[] sha256(byte[] input) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(input);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private record AttemptWindow(long windowStartEpochSec, int count) {
    }
}
