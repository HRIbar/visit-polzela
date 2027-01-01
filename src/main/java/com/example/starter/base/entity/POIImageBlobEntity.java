package com.example.starter.base.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

@Entity
@Table(name = "poi_image_blob")
public class POIImageBlobEntity extends PanacheEntityBase {

    @Id
    @Column(name = "image_id")
    public Long imageId;

    @Column(name = "data", nullable = false)
    public byte[] data;
}
