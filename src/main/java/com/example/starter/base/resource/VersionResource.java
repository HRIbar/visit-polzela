package com.example.starter.base.resource;

import com.example.starter.base.entity.AppMetadataEntity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

import java.util.Map;

@Path("/api/version")
@Produces(MediaType.APPLICATION_JSON)
@ApplicationScoped
public class VersionResource {

    @GET
    public Response getVersion() {
        AppMetadataEntity meta = AppMetadataEntity.getDataVersion();
        Map<String, String> body = Map.of(
                "version", meta.value != null ? meta.value : "1",
                "updatedAt", meta.updatedAt != null ? meta.updatedAt.toString() : ""
        );
        return Response.ok(body)
                .header("Cache-Control", "no-store")
                .build();
    }
}
