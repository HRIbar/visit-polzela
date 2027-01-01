package com.example.starter.base.dto;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

public class AdminPOIDto {

    public String key;
    public String shortDescription;
    public int displayOrder;
    public String osmUrl;
    public String googleMapsUrl;
    public String appleMapsUrl;
    public OffsetDateTime updatedAt;
    public Map<String, TranslationDto> translations;
    public List<ImageDto> images;

    public AdminPOIDto() {
    }

    public static class TranslationDto {
        public String displayName;
        public String description;

        public TranslationDto() {
        }

        public TranslationDto(String displayName, String description) {
            this.displayName = displayName;
            this.description = description;
        }
    }

    public static class ImageDto {
        public Long id;
        public String imagePath;
        public int sortOrder;
        public boolean storedInDb;

        public ImageDto() {
        }

        public ImageDto(Long id, String imagePath, int sortOrder, boolean storedInDb) {
            this.id = id;
            this.imagePath = imagePath;
            this.sortOrder = sortOrder;
            this.storedInDb = storedInDb;
        }
    }
}
