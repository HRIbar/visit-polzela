package com.example.starter.base.resource;

import com.example.starter.base.security.AdminSessionService;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.*;

import java.util.Map;

@Path("/api/admin/auth")
@Produces(MediaType.APPLICATION_JSON)
@ApplicationScoped
public class AdminAuthResource {

    @Inject
    AdminSessionService sessionService;

    @Context
    RoutingContext routingContext;

    public static class LoginRequest {
        public String password;
    }

    @POST
    @Path("/login")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response login(LoginRequest request,
                          @HeaderParam("X-Forwarded-For") String forwardedFor,
                          @HeaderParam("X-Forwarded-Proto") String forwardedProto) {
        String clientIp = extractClientIp(forwardedFor);

        if (sessionService.isRateLimited(clientIp)) {
            return Response.status(429)
                    .entity(Map.of("error", "Too many failed login attempts. Please try again in 5 minutes."))
                    .build();
        }

        String candidate = request != null ? request.password : null;
        if (!sessionService.verifyPassword(candidate)) {
            sessionService.recordFailedAttempt(clientIp);
            return Response.status(Response.Status.UNAUTHORIZED)
                    .entity(Map.of("error", "Invalid password"))
                    .build();
        }

        sessionService.clearAttempts(clientIp);
        String token = sessionService.createSessionToken();
        boolean secure = isSecureRequest(forwardedProto);

        NewCookie cookie = new NewCookie.Builder(AdminSessionService.SESSION_COOKIE_NAME)
                .value(token)
                .path("/api/admin")
                .maxAge(sessionService.getSessionMaxAgeSeconds())
                .httpOnly(true)
                .secure(secure)
                .sameSite(NewCookie.SameSite.STRICT)
                .build();

        return Response.ok(Map.of("authenticated", true))
                .cookie(cookie)
                .build();
    }

    @POST
    @Path("/logout")
    public Response logout(@HeaderParam("X-Forwarded-Proto") String forwardedProto) {
        boolean secure = isSecureRequest(forwardedProto);
        NewCookie cleared = new NewCookie.Builder(AdminSessionService.SESSION_COOKIE_NAME)
                .value("")
                .path("/api/admin")
                .maxAge(0)
                .httpOnly(true)
                .secure(secure)
                .sameSite(NewCookie.SameSite.STRICT)
                .build();

        return Response.ok(Map.of("authenticated", false))
                .cookie(cleared)
                .build();
    }

    @GET
    @Path("/me")
    public Response me(@CookieParam(AdminSessionService.SESSION_COOKIE_NAME) String token) {
        if (sessionService.isValidSessionToken(token)) {
            return Response.ok(Map.of("authenticated", true)).build();
        }
        return Response.status(Response.Status.UNAUTHORIZED)
                .entity(Map.of("authenticated", false))
                .build();
    }

    private boolean isSecureRequest(String forwardedProto) {
        if ("https".equalsIgnoreCase(forwardedProto)) {
            return true;
        }
        if (routingContext != null && routingContext.request() != null && routingContext.request().isSSL()) {
            return true;
        }
        return !sessionService.isDevMode();
    }

    private String extractClientIp(String forwardedFor) {
        if (forwardedFor != null && !forwardedFor.isBlank()) {
            int comma = forwardedFor.indexOf(',');
            return (comma > 0 ? forwardedFor.substring(0, comma) : forwardedFor).trim();
        }
        if (routingContext != null && routingContext.request() != null && routingContext.request().remoteAddress() != null) {
            return routingContext.request().remoteAddress().host();
        }
        return "unknown";
    }
}
