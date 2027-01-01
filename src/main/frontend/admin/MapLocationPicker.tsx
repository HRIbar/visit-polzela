import React, { useEffect, useRef, useState } from 'react';

const POLZELA_DEFAULT = { lat: 46.2803, lng: 15.0726 };

interface MapLocationPickerProps {
  osmUrl: string;
  googleMapsUrl: string;
  appleMapsUrl: string;
  onChangeUrls: (urls: { osmUrl: string; googleMapsUrl: string; appleMapsUrl: string }) => void;
}

export function buildMapUrls(lat: number, lng: number) {
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  return {
    osmUrl: `https://www.openstreetmap.org/#map=18/${latStr}/${lngStr}`,
    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${latStr},${lngStr}`,
    appleMapsUrl: `https://maps.apple.com/?daddr=${latStr},${lngStr}&dirflg=d`,
  };
}

export function extractCoordsFromInput(input: string): { lat: number; lng: number } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. Google Maps @lat,lng
  const atMatch = trimmed.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    return validateCoords(parseFloat(atMatch[1]), parseFloat(atMatch[2]));
  }

  // 2. Google Maps !3dlat!4dlng
  const dataMatch = trimmed.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (dataMatch) {
    return validateCoords(parseFloat(dataMatch[1]), parseFloat(dataMatch[2]));
  }

  // 3. ?q=lat,lng or query=lat,lng or daddr=lat,lng
  const queryMatch = trimmed.match(/[?&](?:q|query|daddr)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
  if (queryMatch) {
    return validateCoords(parseFloat(queryMatch[1]), parseFloat(queryMatch[2]));
  }

  // 4. OSM #map=zoom/lat/lng
  const osmMatch = trimmed.match(/#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
  if (osmMatch) {
    return validateCoords(parseFloat(osmMatch[1]), parseFloat(osmMatch[2]));
  }

  // 5. Plain "lat, lng" or "lat lng"
  const plainMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)$/);
  if (plainMatch) {
    return validateCoords(parseFloat(plainMatch[1]), parseFloat(plainMatch[2]));
  }

  return null;
}

function validateCoords(lat: number, lng: number): { lat: number; lng: number } | null {
  if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
    return { lat, lng };
  }
  return null;
}

export default function MapLocationPicker({
  osmUrl,
  googleMapsUrl,
  appleMapsUrl,
  onChangeUrls,
}: MapLocationPickerProps) {
  const initialCoords = extractCoordsFromInput(osmUrl) || POLZELA_DEFAULT;
  const [coords, setCoords] = useState<{ lat: number; lng: number }>(initialCoords);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Array<{ display_name: string; lat: string; lon: string }>>([]);
  const [pasteInput, setPasteInput] = useState('');
  const [pasteMessage, setPasteMessage] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const markerRef = useRef<any>(null);

  // Sync pin when switching selected POI
  useEffect(() => {
    const parsed = extractCoordsFromInput(osmUrl) || POLZELA_DEFAULT;
    setCoords(parsed);
    if (mapInstanceRef.current && markerRef.current) {
      markerRef.current.setLatLng([parsed.lat, parsed.lng]);
      mapInstanceRef.current.setView([parsed.lat, parsed.lng], mapInstanceRef.current.getZoom());
    }
  }, [osmUrl]);

  const applyCoordinates = (lat: number, lng: number, panMap = true) => {
    setCoords({ lat, lng });
    onChangeUrls(buildMapUrls(lat, lng));
    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    }
    if (panMap && mapInstanceRef.current) {
      mapInstanceRef.current.setView([lat, lng], 16);
    }
  };

  useEffect(() => {
    const L = (window as any).L;
    if (!mapContainerRef.current || !L) return;

    const map = L.map(mapContainerRef.current).setView([coords.lat, coords.lng], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const marker = L.marker([coords.lat, coords.lng], { draggable: true }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      applyCoordinates(pos.lat, pos.lng, false);
    });

    map.on('click', (e: any) => {
      applyCoordinates(e.latlng.lat, e.latlng.lng, false);
    });

    mapInstanceRef.current = map;
    markerRef.current = marker;

    // Ensure tiles render properly after layout settles
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
  }, []);

  const handlePlaceSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchResults([]);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(
        q
      )}&viewbox=14.95,46.38,15.20,46.20`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data);
        if (data.length === 1) {
          applyCoordinates(parseFloat(data[0].lat), parseFloat(data[0].lon), true);
          setSearchResults([]);
        }
      }
    } catch {
      // ignore network error
    } finally {
      setSearching(false);
    }
  };

  const handleParsePaste = () => {
    const parsed = extractCoordsFromInput(pasteInput);
    if (parsed) {
      applyCoordinates(parsed.lat, parsed.lng, true);
      setPasteMessage(`Set pin to ${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}`);
      setPasteInput('');
    } else {
      setPasteMessage('Could not parse coordinates. Paste a Google Maps URL or "46.2803, 15.0726".');
    }
  };

  return (
    <div className="admin-map-picker">
      <div className="admin-map-tools">
        <div className="admin-inline-group">
          <input
            type="text"
            className="admin-input"
            placeholder="Search place or address (e.g. Grad Komenda, Polzela)"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handlePlaceSearch();
              }
            }}
          />
          <button
            type="button"
            className="admin-btn admin-btn-secondary"
            onClick={handlePlaceSearch}
            disabled={searching}
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
        </div>

        {searchResults.length > 0 && (
          <ul className="admin-search-results">
            {searchResults.map((r, idx) => (
              <li key={idx}>
                <button
                  type="button"
                  onClick={() => {
                    applyCoordinates(parseFloat(r.lat), parseFloat(r.lon), true);
                    setSearchResults([]);
                  }}
                >
                  {r.display_name}
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="admin-inline-group">
          <input
            type="text"
            className="admin-input"
            placeholder="Paste Google Maps link or coordinates (46.280336, 15.072601)"
            value={pasteInput}
            onChange={e => {
              setPasteInput(e.target.value);
              setPasteMessage(null);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleParsePaste();
              }
            }}
          />
          <button type="button" className="admin-btn admin-btn-secondary" onClick={handleParsePaste}>
            Apply
          </button>
        </div>
        {pasteMessage && <div className="admin-hint">{pasteMessage}</div>}
      </div>

      <div ref={mapContainerRef} className="admin-leaflet-map" />

      <div className="admin-map-coords">
        <span>
          Selected: <strong>{coords.lat.toFixed(6)}, {coords.lng.toFixed(6)}</strong> (click map or drag pin)
        </span>
        <button
          type="button"
          className="admin-link-btn"
          onClick={() => setShowAdvanced(prev => !prev)}
        >
          {showAdvanced ? 'Hide URLs' : 'Advanced / Override URLs'}
        </button>
      </div>

      {showAdvanced && (
        <div className="admin-advanced-urls">
          <label className="admin-label">OpenStreetMap URL</label>
          <input
            type="text"
            className="admin-input"
            value={osmUrl}
            onChange={e => onChangeUrls({ osmUrl: e.target.value, googleMapsUrl, appleMapsUrl })}
          />

          <label className="admin-label">Google Maps URL</label>
          <input
            type="text"
            className="admin-input"
            value={googleMapsUrl}
            onChange={e => onChangeUrls({ osmUrl, googleMapsUrl: e.target.value, appleMapsUrl })}
          />

          <label className="admin-label">Apple Maps URL</label>
          <input
            type="text"
            className="admin-input"
            value={appleMapsUrl}
            onChange={e => onChangeUrls({ osmUrl, googleMapsUrl, appleMapsUrl: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
