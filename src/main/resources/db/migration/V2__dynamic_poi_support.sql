-- 1. Add metadata columns to poi_image (nullable for legacy static /images/*.webp rows)
ALTER TABLE poi_image
    ADD COLUMN content_type VARCHAR(64),
    ADD COLUMN file_size    INT,
    ADD COLUMN etag         VARCHAR(64),
    ADD COLUMN uploaded_at  TIMESTAMPTZ DEFAULT NOW();

-- 2. Store binary image payloads separately so metadata queries stay lightweight
CREATE TABLE poi_image_blob (
    image_id BIGINT PRIMARY KEY REFERENCES poi_image(id) ON DELETE CASCADE,
    data     BYTEA  NOT NULL
);

-- 3. Track POI last-modified time
ALTER TABLE point_of_interest
    ADD COLUMN updated_at TIMESTAMPTZ DEFAULT NOW();

-- 4. Server-side content version counter for automatic PWA & Android cache invalidation
CREATE TABLE app_metadata (
    meta_key   VARCHAR(64) PRIMARY KEY,
    meta_value VARCHAR(256) NOT NULL,
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO app_metadata (meta_key, meta_value) VALUES ('data_version', '1');
