package com.example.starter.base.resource;

import com.example.starter.base.dto.AdminPOIDto;
import com.example.starter.base.dto.AdminPOIWriteRequest;
import com.example.starter.base.dto.ReorderRequest;
import com.example.starter.base.security.AdminProtected;
import com.example.starter.base.services.AdminPOIService;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.jboss.resteasy.reactive.RestForm;
import org.jboss.resteasy.reactive.multipart.FileUpload;

import java.util.List;
import java.util.Map;

@Path("/api/admin/pois")
@AdminProtected
@Produces(MediaType.APPLICATION_JSON)
@ApplicationScoped
public class AdminPOIResource {

    @Inject
    AdminPOIService adminPOIService;

    @GET
    public List<AdminPOIDto> listAll() {
        return adminPOIService.listAllPOIs();
    }

    @GET
    @Path("/{key}")
    public Response getOne(@PathParam("key") String key) {
        AdminPOIDto dto = adminPOIService.getPOI(key);
        if (dto == null) {
            return Response.status(Response.Status.NOT_FOUND)
                    .entity(Map.of("error", "POI not found: " + key))
                    .build();
        }
        return Response.ok(dto).build();
    }

    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    public Response create(AdminPOIWriteRequest request) {
        AdminPOIDto created = adminPOIService.createPOI(request);
        return Response.status(Response.Status.CREATED).entity(created).build();
    }

    @PUT
    @Path("/reorder")
    @Consumes(MediaType.APPLICATION_JSON)
    public Response reorderPOIs(ReorderRequest request) {
        adminPOIService.reorderPOIs(request != null ? request.orderedKeys : null);
        return Response.ok(Map.of("status", "ok")).build();
    }

    @PUT
    @Path("/{key}")
    @Consumes(MediaType.APPLICATION_JSON)
    public AdminPOIDto update(@PathParam("key") String key, AdminPOIWriteRequest request) {
        return adminPOIService.updatePOI(key, request);
    }

    @DELETE
    @Path("/{key}")
    public Response delete(@PathParam("key") String key) {
        adminPOIService.deletePOI(key);
        return Response.noContent().build();
    }

    @POST
    @Path("/{key}/images")
    @Consumes(MediaType.MULTIPART_FORM_DATA)
    public Response uploadImages(@PathParam("key") String key,
                                 @RestForm("files") List<FileUpload> files,
                                 @QueryParam("asCover") @DefaultValue("false") boolean asCover) {
        List<AdminPOIDto.ImageDto> created = adminPOIService.uploadImages(key, files, asCover);
        return Response.status(Response.Status.CREATED).entity(created).build();
    }

    @PUT
    @Path("/{key}/images/reorder")
    @Consumes(MediaType.APPLICATION_JSON)
    public List<AdminPOIDto.ImageDto> reorderImages(@PathParam("key") String key, ReorderRequest request) {
        return adminPOIService.reorderImages(key, request != null ? request.orderedImageIds : null);
    }

    @DELETE
    @Path("/{key}/images/{imageId}")
    public List<AdminPOIDto.ImageDto> deleteImage(@PathParam("key") String key,
                                                  @PathParam("imageId") Long imageId) {
        return adminPOIService.deleteImage(key, imageId);
    }
}
