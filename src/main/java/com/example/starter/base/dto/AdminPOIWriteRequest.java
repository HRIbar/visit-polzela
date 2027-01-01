package com.example.starter.base.dto;

import java.util.Map;

public class AdminPOIWriteRequest {

    public String key;
    public String shortDescription;
    public Integer displayOrder;
    public String osmUrl;
    public String googleMapsUrl;
    public String appleMapsUrl;
    public Map<String, AdminPOIDto.TranslationDto> translations;
}
