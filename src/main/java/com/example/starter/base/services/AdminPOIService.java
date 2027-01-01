package com.example.starter.base.services;

import com.example.starter.base.dto.AdminPOIDto;
import com.example.starter.base.dto.AdminPOIWriteRequest;
import com.example.starter.base.entity.*;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.jboss.resteasy.reactive.multipart.FileUpload;

import java.io.IOException;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.regex.Pattern;

@ApplicationScoped
public class AdminPOIService {

    private static final Pattern KEY_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9-]{1,62}$");
    private static final List<String> SUPPORTED_LANGS = List.of("EN", "SL", "DE", "NL");
    private static final long MAX_IMAGE_BYTES = 5L * 1024L * 1024L; // 5 MB

    @Inject
    EntityManager em;

    public List<AdminPOIDto> listAllPOIs() {
        List<PointOfInterestEntity> pois = PointOfInterestEntity.findAllOrdered();

        @SuppressWarnings("unchecked")
        List<POITranslationEntity> allTranslations = em.createQuery(
                "SELECT t FROM POITranslationEntity t").getResultList();
        Map<String, Map<String, AdminPOIDto.TranslationDto>> translationsByPoi = new HashMap<>();
        for (POITranslationEntity t : allTranslations) {
            translationsByPoi
                    .computeIfAbsent(t.id.poiKey, k -> new LinkedHashMap<>())
                    .put(t.id.lang.toUpperCase(), new AdminPOIDto.TranslationDto(
                            t.displayName != null ? t.displayName : "",
                            t.description != null ? t.description : ""
                    ));
        }

        @SuppressWarnings("unchecked")
        List<POIImageEntity> allImages = em.createQuery(
                "SELECT i FROM POIImageEntity i ORDER BY i.sortOrder ASC, i.id ASC").getResultList();
        Map<String, List<AdminPOIDto.ImageDto>> imagesByPoi = new HashMap<>();
        for (POIImageEntity img : allImages) {
            imagesByPoi
                    .computeIfAbsent(img.poi.key, k -> new ArrayList<>())
                    .add(toImageDto(img));
        }

        List<AdminPOIDto> result = new ArrayList<>();
        for (PointOfInterestEntity poi : pois) {
            result.add(toAdminDto(
                    poi,
                    translationsByPoi.getOrDefault(poi.key, Collections.emptyMap()),
                    imagesByPoi.getOrDefault(poi.key, Collections.emptyList())
            ));
        }
        return result;
    }

    public AdminPOIDto getPOI(String key) {
        PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
        if (poi == null) {
            return null;
        }
        return buildAdminDto(poi);
    }

    @Transactional
    public AdminPOIDto createPOI(AdminPOIWriteRequest req) {
        if (req == null || req.key == null || !KEY_PATTERN.matcher(req.key.trim()).matches()) {
            throw jsonError(Response.Status.BAD_REQUEST,
                    "Invalid key. Use 2-63 lowercase letters, digits, or hyphens (e.g. 'thermal-spa-polzela').");
        }
        String key = req.key.trim();

        if (em.find(PointOfInterestEntity.class, key) != null) {
            throw jsonError(Response.Status.CONFLICT, "A POI with key '" + key + "' already exists.");
        }

        validateEnglishTitle(req);

        int displayOrder;
        if (req.displayOrder != null) {
            displayOrder = req.displayOrder;
        } else {
            Integer maxOrder = em.createQuery("SELECT MAX(p.displayOrder) FROM PointOfInterestEntity p", Integer.class)
                    .getSingleResult();
            displayOrder = (maxOrder == null) ? 0 : maxOrder + 1;
        }

        PointOfInterestEntity poi = new PointOfInterestEntity();
        poi.key = key;
        poi.shortDescription = trimOrEmpty(req.shortDescription);
        poi.displayOrder = displayOrder;
        poi.osmUrl = trimOrEmpty(req.osmUrl);
        poi.googleMapsUrl = trimOrEmpty(req.googleMapsUrl);
        poi.appleMapsUrl = trimOrEmpty(req.appleMapsUrl);
        poi.updatedAt = OffsetDateTime.now();
        em.persist(poi);

        upsertTranslations(poi, req.translations);
        AppMetadataEntity.incrementDataVersion();
        em.flush();

        return buildAdminDto(poi);
    }

    @Transactional
    public AdminPOIDto updatePOI(String key, AdminPOIWriteRequest req) {
        PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
        if (poi == null) {
            throw jsonError(Response.Status.NOT_FOUND, "POI not found: " + key);
        }
        if (req == null) {
            throw jsonError(Response.Status.BAD_REQUEST, "Request body is required.");
        }
        validateEnglishTitle(req);

        poi.shortDescription = trimOrEmpty(req.shortDescription);
        if (req.displayOrder != null) {
            poi.displayOrder = req.displayOrder;
        }
        poi.osmUrl = trimOrEmpty(req.osmUrl);
        poi.googleMapsUrl = trimOrEmpty(req.googleMapsUrl);
        poi.appleMapsUrl = trimOrEmpty(req.appleMapsUrl);
        poi.updatedAt = OffsetDateTime.now();

        upsertTranslations(poi, req.translations);
        AppMetadataEntity.incrementDataVersion();
        em.flush();

        return buildAdminDto(poi);
    }

    @Transactional
    public void deletePOI(String key) {
        PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
        if (poi == null) {
            throw jsonError(Response.Status.NOT_FOUND, "POI not found: " + key);
        }

        // Delete dependent rows explicitly before removing POI (also backed by ON DELETE CASCADE in DB)
        em.createQuery("DELETE FROM POITranslationEntity t WHERE t.id.poiKey = :key")
                .setParameter("key", key)
                .executeUpdate();
        em.createQuery("DELETE FROM POIImageBlobEntity b WHERE b.imageId IN (SELECT i.id FROM POIImageEntity i WHERE i.poi.key = :key)")
                .setParameter("key", key)
                .executeUpdate();
        em.createQuery("DELETE FROM POIImageEntity i WHERE i.poi.key = :key")
                .setParameter("key", key)
                .executeUpdate();
        em.remove(poi);

        AppMetadataEntity.incrementDataVersion();
    }

    @Transactional
    public void reorderPOIs(List<String> orderedKeys) {
        if (orderedKeys == null || orderedKeys.isEmpty()) {
            throw jsonError(Response.Status.BAD_REQUEST, "orderedKeys is required.");
        }
        int order = 0;
        for (String key : orderedKeys) {
            PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
            if (poi != null) {
                poi.displayOrder = order++;
                poi.updatedAt = OffsetDateTime.now();
            }
        }
        AppMetadataEntity.incrementDataVersion();
    }

    @Transactional
    public List<AdminPOIDto.ImageDto> uploadImages(String key, List<FileUpload> files, boolean asCover) {
        PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
        if (poi == null) {
            throw jsonError(Response.Status.NOT_FOUND, "POI not found: " + key);
        }
        if (files == null || files.isEmpty()) {
            throw jsonError(Response.Status.BAD_REQUEST, "At least one image file is required.");
        }

        // Read & validate all uploaded files before modifying DB
        List<ValidatedImage> validated = new ArrayList<>();
        for (FileUpload file : files) {
            if (file == null || file.uploadedFile() == null) {
                continue;
            }
            byte[] bytes;
            try {
                bytes = Files.readAllBytes(file.uploadedFile());
            } catch (IOException e) {
                throw jsonError(Response.Status.BAD_REQUEST, "Failed to read uploaded file.");
            }
            if (bytes.length == 0) {
                throw jsonError(Response.Status.BAD_REQUEST, "Uploaded file is empty.");
            }
            if (bytes.length > MAX_IMAGE_BYTES) {
                throw jsonError(Response.Status.BAD_REQUEST, "Image exceeds maximum allowed size of 5 MB.");
            }
            String contentType = detectImageContentType(bytes);
            if (contentType == null) {
                throw jsonError(Response.Status.BAD_REQUEST,
                        "Unsupported image format. Only WebP, JPEG, and PNG images are allowed.");
            }
            validated.add(new ValidatedImage(bytes, contentType, sha256Hex(bytes)));
        }

        if (validated.isEmpty()) {
            throw jsonError(Response.Status.BAD_REQUEST, "No valid image files provided.");
        }

        @SuppressWarnings("unchecked")
        List<POIImageEntity> existing = em.createQuery(
                "SELECT i FROM POIImageEntity i WHERE i.poi.key = :key ORDER BY i.sortOrder ASC, i.id ASC")
                .setParameter("key", key)
                .getResultList();

        int nextSortOrder;
        if (asCover) {
            int shift = validated.size();
            for (int i = 0; i < existing.size(); i++) {
                existing.get(i).sortOrder = i + shift;
            }
            nextSortOrder = 0;
        } else {
            nextSortOrder = existing.isEmpty() ? 0 : existing.get(existing.size() - 1).sortOrder + 1;
        }

        List<AdminPOIDto.ImageDto> created = new ArrayList<>();
        OffsetDateTime now = OffsetDateTime.now();

        for (ValidatedImage img : validated) {
            POIImageEntity entity = new POIImageEntity();
            entity.poi = poi;
            entity.imagePath = "/api/images/pending";
            entity.sortOrder = nextSortOrder++;
            entity.contentType = img.contentType();
            entity.fileSize = img.bytes().length;
            entity.etag = img.etag();
            entity.uploadedAt = now;
            em.persist(entity);
            em.flush(); // generate ID

            entity.imagePath = "/api/images/" + entity.id;

            POIImageBlobEntity blob = new POIImageBlobEntity();
            blob.imageId = entity.id;
            blob.data = img.bytes();
            em.persist(blob);

            created.add(toImageDto(entity));
        }

        poi.updatedAt = now;
        AppMetadataEntity.incrementDataVersion();
        em.flush();

        return created;
    }

    @Transactional
    public List<AdminPOIDto.ImageDto> reorderImages(String key, List<Long> orderedImageIds) {
        PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
        if (poi == null) {
            throw jsonError(Response.Status.NOT_FOUND, "POI not found: " + key);
        }
        if (orderedImageIds == null || orderedImageIds.isEmpty()) {
            throw jsonError(Response.Status.BAD_REQUEST, "orderedImageIds is required.");
        }

        @SuppressWarnings("unchecked")
        List<POIImageEntity> images = em.createQuery(
                "SELECT i FROM POIImageEntity i WHERE i.poi.key = :key ORDER BY i.sortOrder ASC, i.id ASC")
                .setParameter("key", key)
                .getResultList();

        Map<Long, POIImageEntity> byId = new LinkedHashMap<>();
        for (POIImageEntity img : images) {
            byId.put(img.id, img);
        }

        int order = 0;
        Set<Long> assigned = new HashSet<>();
        for (Long id : orderedImageIds) {
            POIImageEntity img = byId.get(id);
            if (img != null && assigned.add(id)) {
                img.sortOrder = order++;
            }
        }
        for (POIImageEntity img : images) {
            if (!assigned.contains(img.id)) {
                img.sortOrder = order++;
            }
        }

        poi.updatedAt = OffsetDateTime.now();
        AppMetadataEntity.incrementDataVersion();
        em.flush();

        images.sort(Comparator.comparingInt((POIImageEntity i) -> i.sortOrder).thenComparingLong(i -> i.id));
        List<AdminPOIDto.ImageDto> dtos = new ArrayList<>();
        for (POIImageEntity img : images) {
            dtos.add(toImageDto(img));
        }
        return dtos;
    }

    @Transactional
    public List<AdminPOIDto.ImageDto> deleteImage(String key, Long imageId) {
        PointOfInterestEntity poi = em.find(PointOfInterestEntity.class, key);
        if (poi == null) {
            throw jsonError(Response.Status.NOT_FOUND, "POI not found: " + key);
        }

        POIImageEntity target = em.find(POIImageEntity.class, imageId);
        if (target == null || target.poi == null || !key.equals(target.poi.key)) {
            throw jsonError(Response.Status.NOT_FOUND, "Image not found for POI '" + key + "'.");
        }

        POIImageBlobEntity blob = em.find(POIImageBlobEntity.class, imageId);
        if (blob != null) {
            em.remove(blob);
        }
        em.remove(target);
        em.flush();

        // Compact remaining sort_order values so index 0 remains a valid cover image
        @SuppressWarnings("unchecked")
        List<POIImageEntity> remaining = em.createQuery(
                "SELECT i FROM POIImageEntity i WHERE i.poi.key = :key ORDER BY i.sortOrder ASC, i.id ASC")
                .setParameter("key", key)
                .getResultList();
        List<AdminPOIDto.ImageDto> dtos = new ArrayList<>();
        for (int i = 0; i < remaining.size(); i++) {
            POIImageEntity img = remaining.get(i);
            img.sortOrder = i;
            dtos.add(toImageDto(img));
        }

        poi.updatedAt = OffsetDateTime.now();
        AppMetadataEntity.incrementDataVersion();
        em.flush();

        return dtos;
    }

    private void validateEnglishTitle(AdminPOIWriteRequest req) {
        if (req.translations == null) {
            throw jsonError(Response.Status.BAD_REQUEST, "English (EN) displayName is required.");
        }
        AdminPOIDto.TranslationDto en = req.translations.get("EN");
        if (en == null || en.displayName == null || en.displayName.isBlank()) {
            throw jsonError(Response.Status.BAD_REQUEST, "English (EN) displayName is required.");
        }
    }

    private void upsertTranslations(PointOfInterestEntity poi, Map<String, AdminPOIDto.TranslationDto> incoming) {
        if (incoming == null) {
            return;
        }
        for (String lang : SUPPORTED_LANGS) {
            AdminPOIDto.TranslationDto dto = incoming.get(lang);
            POITranslationId id = new POITranslationId(poi.key, lang);
            POITranslationEntity existing = em.find(POITranslationEntity.class, id);

            String title = (dto != null && dto.displayName != null) ? dto.displayName.trim() : "";
            String desc = (dto != null && dto.description != null) ? dto.description.trim() : "";

            if (title.isEmpty() && desc.isEmpty()) {
                if (existing != null && !"EN".equals(lang)) {
                    em.remove(existing);
                }
                continue;
            }

            if (existing == null) {
                POITranslationEntity created = new POITranslationEntity();
                created.id = id;
                created.displayName = title;
                created.description = desc;
                em.persist(created);
            } else {
                existing.displayName = title;
                existing.description = desc;
            }
        }
    }

    private AdminPOIDto buildAdminDto(PointOfInterestEntity poi) {
        @SuppressWarnings("unchecked")
        List<POITranslationEntity> translations = em.createQuery(
                "SELECT t FROM POITranslationEntity t WHERE t.id.poiKey = :key")
                .setParameter("key", poi.key)
                .getResultList();
        Map<String, AdminPOIDto.TranslationDto> transMap = new LinkedHashMap<>();
        for (POITranslationEntity t : translations) {
            transMap.put(t.id.lang.toUpperCase(), new AdminPOIDto.TranslationDto(
                    t.displayName != null ? t.displayName : "",
                    t.description != null ? t.description : ""
            ));
        }

        @SuppressWarnings("unchecked")
        List<POIImageEntity> images = em.createQuery(
                "SELECT i FROM POIImageEntity i WHERE i.poi.key = :key ORDER BY i.sortOrder ASC, i.id ASC")
                .setParameter("key", poi.key)
                .getResultList();
        List<AdminPOIDto.ImageDto> imageDtos = new ArrayList<>();
        for (POIImageEntity img : images) {
            imageDtos.add(toImageDto(img));
        }

        return toAdminDto(poi, transMap, imageDtos);
    }

    private AdminPOIDto toAdminDto(PointOfInterestEntity poi,
                                   Map<String, AdminPOIDto.TranslationDto> translations,
                                   List<AdminPOIDto.ImageDto> images) {
        AdminPOIDto dto = new AdminPOIDto();
        dto.key = poi.key;
        dto.shortDescription = poi.shortDescription != null ? poi.shortDescription : "";
        dto.displayOrder = poi.displayOrder;
        dto.osmUrl = poi.osmUrl != null ? poi.osmUrl : "";
        dto.googleMapsUrl = poi.googleMapsUrl != null ? poi.googleMapsUrl : "";
        dto.appleMapsUrl = poi.appleMapsUrl != null ? poi.appleMapsUrl : "";
        dto.updatedAt = poi.updatedAt;
        dto.translations = translations;
        dto.images = images;
        return dto;
    }

    private static AdminPOIDto.ImageDto toImageDto(POIImageEntity img) {
        boolean storedInDb = img.imagePath != null && img.imagePath.startsWith("/api/images/");
        return new AdminPOIDto.ImageDto(img.id, img.imagePath, img.sortOrder, storedInDb);
    }

    private static String detectImageContentType(byte[] data) {
        // WebP: RIFF....WEBP
        if (data.length >= 12
                && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
                && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P') {
            return "image/webp";
        }
        // JPEG: FF D8 FF
        if (data.length >= 3
                && (data[0] & 0xFF) == 0xFF
                && (data[1] & 0xFF) == 0xD8
                && (data[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (data.length >= 8
                && (data[0] & 0xFF) == 0x89
                && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47
                && data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A) {
            return "image/png";
        }
        return null;
    }

    private static String sha256Hex(byte[] data) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    private static String trimOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static WebApplicationException jsonError(Response.Status status, String message) {
        return new WebApplicationException(
                Response.status(status)
                        .type(MediaType.APPLICATION_JSON)
                        .entity(Map.of("error", message))
                        .build()
        );
    }

    private record ValidatedImage(byte[] bytes, String contentType, String etag) {
    }
}
