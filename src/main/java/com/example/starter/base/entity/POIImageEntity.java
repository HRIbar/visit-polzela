package com.example.starter.base.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;
import java.time.OffsetDateTime;

@Entity
@Table(name = "poi_image")
public class POIImageEntity extends PanacheEntityBase {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    public Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "poi_key")
    public PointOfInterestEntity poi;

    @Column(name = "image_path", length = 256)
    public String imagePath;

    @Column(name = "sort_order")
    public int sortOrder;

    @Column(name = "content_type", length = 64)
    public String contentType;

    @Column(name = "file_size")
    public Integer fileSize;

    @Column(name = "etag", length = 64)
    public String etag;

    @Column(name = "uploaded_at")
    public OffsetDateTime uploadedAt;
}

