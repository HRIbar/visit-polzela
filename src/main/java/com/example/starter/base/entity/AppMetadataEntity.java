package com.example.starter.base.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;
import java.time.OffsetDateTime;

@Entity
@Table(name = "app_metadata")
public class AppMetadataEntity extends PanacheEntityBase {

    public static final String DATA_VERSION_KEY = "data_version";

    @Id
    @Column(name = "meta_key", length = 64)
    public String key;

    @Column(name = "meta_value", length = 256, nullable = false)
    public String value;

    @Column(name = "updated_at", nullable = false)
    public OffsetDateTime updatedAt;

    public static AppMetadataEntity getDataVersion() {
        AppMetadataEntity meta = findById(DATA_VERSION_KEY);
        if (meta == null) {
            meta = new AppMetadataEntity();
            meta.key = DATA_VERSION_KEY;
            meta.value = "1";
            meta.updatedAt = OffsetDateTime.now();
        }
        return meta;
    }

    public static String incrementDataVersion() {
        AppMetadataEntity meta = findById(DATA_VERSION_KEY);
        if (meta == null) {
            meta = new AppMetadataEntity();
            meta.key = DATA_VERSION_KEY;
            meta.value = "2";
            meta.updatedAt = OffsetDateTime.now();
            meta.persist();
            return meta.value;
        }
        long current = 1L;
        try {
            current = Long.parseLong(meta.value);
        } catch (NumberFormatException ignored) {
            // reset to 1 if non-numeric
        }
        meta.value = String.valueOf(current + 1L);
        meta.updatedAt = OffsetDateTime.now();
        return meta.value;
    }
}
