package com.example.starter.base.resource;

import io.vertx.ext.web.Router;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;

@ApplicationScoped
public class SpaRoutingFilter {

    public void init(@Observes Router router) {
        router.get("/*").handler(rc -> {
            String path = rc.normalizedPath();
            if (path == null
                    || path.equals("/")
                    || path.equals("/index.html")
                    || path.startsWith("/api/")
                    || path.equals("/api")
                    || path.startsWith("/images/")
                    || path.startsWith("/assets/")
                    || path.startsWith("/icons/")
                    || path.startsWith("/q/")
                    || hasFileExtension(path)) {
                rc.next();
                return;
            }
            rc.reroute("/index.html");
        });
    }

    private boolean hasFileExtension(String path) {
        int lastSlash = path.lastIndexOf('/');
        int lastDot = path.lastIndexOf('.');
        return lastDot > lastSlash;
    }
}
