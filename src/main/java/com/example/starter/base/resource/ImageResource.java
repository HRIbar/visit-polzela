package com.example.starter.base.resource;

import com.example.starter.base.entity.POIImageBlobEntity;
import com.example.starter.base.entity.POIImageEntity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.Response;

@Path("/api/images")
@ApplicationScoped
public class ImageResource {

    @GET
    @Path("/{id}")
    public Response getImage(@PathParam("id") Long id,
                             @HeaderParam("If-None-Match") String ifNoneMatch) {
        POIImageEntity image = POIImageEntity.findById(id);
        if (image == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }

        POIImageBlobEntity blob = POIImageBlobEntity.findById(id);
        if (blob == null || blob.data == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }

        String quotedEtag = image.etag != null ? "\"" + image.etag + "\"" : null;
        if (quotedEtag != null && ifNoneMatch != null && quotedEtag.equals(ifNoneMatch.trim())) {
            return Response.notModified()
                    .header("ETag", quotedEtag)
                    .header("Cache-Control", "public, max-age=31536000, immutable")
                    .build();
        }

        String contentType = (image.contentType != null && !image.contentType.isBlank())
                ? image.contentType
                : "application/octet-stream";

        Response.ResponseBuilder builder = Response.ok(blob.data, contentType)
                .header("Cache-Control", "public, max-age=31536000, immutable")
                .header("X-Content-Type-Options", "nosniff");

        if (quotedEtag != null) {
            builder.header("ETag", quotedEtag);
        }

        return builder.build();
    }
}
