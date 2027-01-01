# Dynamic POI Management & `/admin` Dashboard — Implementation Plan

## 1. Goal & Overview

Enable adding, editing, reordering, and deleting Points of Interest (POIs) — including multilingual content (`EN`, `SL`, `DE`, `NL`), interactive map location selection, and image uploads — through a protected `/admin` web dashboard **without redeploying the application**.

After this feature is deployed once, all content updates persist directly in PostgreSQL and propagate automatically to both web/PWA visitors and Android (Capacitor) clients.

### Agreed Architectural Decisions

| Area | Decision | Rationale |
|------|----------|-----------|
| **Route & Scope** | Full CRUD at `/admin` (create, list, edit, delete, reorder POIs & images) with `EN`/`SL`/`DE`/`NL` tabs | Complete content lifecycle without touching SQL or redeploying |
| **Image Storage** | Store uploaded image bytes in PostgreSQL (`poi_image_blob` table) and serve via `GET /api/images/{id}` | Zero extra infrastructure; survives Fly.io restarts/redeploys (`auto_stop_machines = 'stop'`); backed up with DB; backward-compatible with existing `/images/*.webp` files |
| **Map Picker** | Interactive **Leaflet + OpenStreetMap** pin picker + address search + Google Maps link/coordinate paste | Leaflet is already loaded in `index.html`, requires no API key/billing, and auto-generates OSM, Google Maps, and Apple Maps URLs |
| **Authentication** | Single admin password stored in Fly.io secret (`ADMIN_PASSWORD`) + login screen issuing an `HttpOnly` HMAC-signed session cookie | Zero extra dependencies, stateless across Fly.io machine stop/start, XSS-resistant |

---

## 2. High-Level Architecture

```
Admin Browser (/admin)
  ├── POST /api/admin/auth/login        ──► Validates ADMIN_PASSWORD → sets HttpOnly HMAC cookie
  ├── GET/POST/PUT/DELETE /api/admin/pois/**  ──► AdminAuthFilter → AdminPOIService → PostgreSQL
  └── POST/PUT/DELETE /api/admin/pois/{key}/images/** ──► Validates & stores bytes in poi_image + poi_image_blob

Public Web / PWA / Android Clients
  ├── GET /api/version                  ──► Checks server data_version; triggers client sync on change
  ├── GET /api/pois?lang=XX             ──► POIService resolves primary image from poi_image (DB or static)
  ├── GET /api/pois/{key}?lang=XX       ──► Full localized POI detail
  ├── GET /api/pois/{key}/images        ──► Ordered image URLs (/images/*.webp or /api/images/{id})
  └── GET /api/images/{id}              ──► Serves BYTEA from poi_image_blob with ETag + immutable Cache-Control
```

---

## 3. Database Changes (Flyway Migration `V2__dynamic_poi_support.sql`)

Create `src/main/resources/db/migration/V2__dynamic_poi_support.sql`.

### 3.1 Extend `poi_image` + Separate `poi_image_blob` Table

Storing the binary `BYTEA` payload in a dedicated 1:1 table (`poi_image_blob`) prevents Hibernate from ever loading image bytes when querying `poi_image` metadata or listing POIs.

```sql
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

-- 3. Track POI last-modified time (optional display in admin list)
ALTER TABLE point_of_interest
    ADD COLUMN updated_at TIMESTAMPTZ DEFAULT NOW();

-- 4. Server-side content version counter for automatic PWA & Android cache invalidation
CREATE TABLE app_metadata (
    meta_key   VARCHAR(64) PRIMARY KEY,
    meta_value VARCHAR(256) NOT NULL,
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO app_metadata (meta_key, meta_value) VALUES ('data_version', '1');
```

### 3.2 Compatibility with Existing Seed Data

- All 17 seeded POIs and 40 seeded `poi_image` rows from `V1__init_schema.sql` remain valid untouched.
- Legacy images have `image_path = '/images/castle.webp'` and no row in `poi_image_blob`.
- Newly uploaded images get an auto-generated `id` (e.g., `41`), `image_path = '/api/images/41'`, and a matching row in `poi_image_blob`.
- Deleting a POI or a `poi_image` row automatically deletes the blob via `ON DELETE CASCADE`.

---

## 4. Backend Implementation Plan (Quarkus / Java 21)

### 4.1 New & Updated Entities (`com.example.starter.base.entity`)

1. **Update `POIImageEntity.java`**:
   - Add fields: `contentType`, `fileSize`, `etag`, `uploadedAt` (`OffsetDateTime`).
   - Do **not** add a `byte[]` field here.
2. **Create `POIImageBlobEntity.java`**:
   - `@Entity @Table(name = "poi_image_blob")`
   - `@Id @Column(name = "image_id") public Long imageId;`
   - `@Column(name = "data", nullable = false) public byte[] data;`
3. **Update `PointOfInterestEntity.java`**:
   - Add `updatedAt` (`OffsetDateTime`).
4. **Create `AppMetadataEntity.java`**:
   - `@Entity @Table(name = "app_metadata")`
   - `@Id @Column(name = "meta_key") public String key;`
   - `@Column(name = "meta_value") public String value;`
   - `@Column(name = "updated_at") public OffsetDateTime updatedAt;`
   - Helper method `incrementDataVersion()` executed inside every admin write transaction.

### 4.2 Fix Existing Public POI Image Resolution (`POIService.java`)

Currently, `POIService.java` hardcodes `"/images/" + p.key + ".webp"` in both `getLocalizedPOIsDto()` and `getLocalizedPOIDto()`. That breaks for newly uploaded POIs whose cover image lives at `/api/images/{id}`.

- **Update `POIService.java`**:
  - Resolve each POI's cover `imagePath` from its lowest-`sort_order` row in `poi_image` (`ORDER BY sort_order ASC, id ASC`).
  - Fall back to `"/images/" + p.key + ".webp"` only if no `poi_image` row exists (or `"/images/placeholder.png"`).
  - For `getLocalizedPOIsDto(lang)`, fetch primary image paths in a single query (e.g., `SELECT i.poi.key, i.imagePath FROM POIImageEntity i WHERE i.sortOrder = 0` or ordered map) to avoid N+1 queries.
  - Ensure `getPOIImageUrls(key)` orders by `i.sortOrder ASC, i.id ASC`.

### 4.3 Public Dynamic Image & Version Endpoints

1. **Create `ImageResource.java`** (`@Path("/api/images")`):
   - `GET /api/images/{id}`:
     - Looks up `POIImageEntity` + `POIImageBlobEntity` by `id`. Returns `404` if missing.
     - Checks `If-None-Match` header against `"\"" + image.etag + "\""` → returns `304 Not Modified` if matched.
     - Returns `200 OK` with:
       - `Content-Type`: `image.contentType`
       - `ETag`: `"\"" + image.etag + "\""`
       - `Cache-Control`: `public, max-age=31536000, immutable`
       - `X-Content-Type-Options`: `nosniff`
2. **Create `VersionResource.java`** (`@Path("/api/version")`):
   - `GET /api/version`:
     - Returns `{ "version": "1", "updatedAt": "2026-..." }` with `Cache-Control: no-store`.

### 4.4 Admin Authentication (`com.example.starter.base.security`)

Uses JDK built-in `javax.crypto.Mac` (`HmacSHA256`) and `java.security.MessageDigest` — **no new Maven dependencies required**.

1. **Configuration in `application.properties`**:
   ```properties
   # Admin authentication
   %dev.admin.password=admin
   %prod.admin.password=${ADMIN_PASSWORD}
   admin.session-secret=${ADMIN_SESSION_SECRET:}
   admin.session-ttl-hours=24

   # Allow image uploads up to 20 MB per request
   quarkus.http.limits.max-body-size=20M
   ```
   - On Fly.io, set once via `fly secrets set ADMIN_PASSWORD="<strong-password>"`.
   - If `admin.session-secret` is empty, derive the HMAC signing key via `SHA-256("vp-admin-session:" + admin.password)`.
   - In `%prod`, fail fast on startup if `admin.password` is blank.

2. **Create `AdminSessionService.java`** (`@ApplicationScoped`):
   - `verifyPassword(String candidate)` — constant-time comparison (`MessageDigest.isEqual` on UTF-8 bytes or SHA-256 hashes of both).
   - `createSessionToken()` — generates `expiresEpochSec + "." + base64Url(HMAC_SHA256(expiresEpochSec))`.
   - `isValidSessionToken(String token)` — validates structure, checks `Instant.now().getEpochSecond() < expiresEpochSec`, and verifies HMAC in constant time.
   - Simple in-memory login rate limiter (e.g., `ConcurrentHashMap<String, AttemptWindow>` allowing max 5 failed attempts per IP per 5 minutes → `429 Too Many Requests`).

3. **Create `@AdminProtected` annotation + `AdminAuthFilter.java`**:
   - JAX-RS `@NameBinding` annotation applied to `AdminPOIResource`.
   - `ContainerRequestFilter` reads cookie `vp_admin_session` and verifies it via `AdminSessionService`.
   - Returns `401 Unauthorized` JSON `{ "error": "Unauthorized" }` if missing/invalid/expired.

4. **Create `AdminAuthResource.java`** (`@Path("/api/admin/auth")`):
   - `POST /api/admin/auth/login` — accepts `{ "password": "..." }`; checks rate limit and password; sets `NewCookie`:
     - Name: `vp_admin_session`
     - `httpOnly = true`
     - `secure = !isDevMode` (or based on request scheme / `X-Forwarded-Proto: https`)
     - `sameSite = STRICT`
     - `path = "/api/admin"`
     - `maxAge = ttlHours * 3600`
   - `POST /api/admin/auth/logout` — clears `vp_admin_session` (`maxAge = 0`).
   - `GET /api/admin/auth/me` — returns `200 { "authenticated": true }` if cookie is valid, else `401 { "authenticated": false }`.

### 4.5 Admin CRUD & Image Upload API (`com.example.starter.base.resource` & `services`)

All endpoints under `AdminPOIResource` (`@Path("/api/admin/pois")`, `@AdminProtected`) are transactional and increment `app_metadata.data_version` on mutation.

#### DTOs (`com.example.starter.base.dto`)
- `AdminPOIDto`:
  ```json
  {
    "key": "castle",
    "shortDescription": "Historic castle in Polzela.",
    "displayOrder": 0,
    "osmUrl": "https://www.openstreetmap.org/#map=18/46.280336/15.072601",
    "googleMapsUrl": "https://www.google.com/maps/search/?api=1&query=46.280336,15.072601",
    "appleMapsUrl": "https://maps.apple.com/?daddr=46.280336,15.072601&dirflg=d",
    "translations": {
      "EN": { "displayName": "Komenda Castle", "description": "..." },
      "SL": { "displayName": "Grad Komenda", "description": "..." },
      "DE": { "displayName": "Schloss Komenda", "description": "..." },
      "NL": { "displayName": "Kasteel Komenda", "description": "..." }
    },
    "images": [
      { "id": 1, "imagePath": "/images/castle.webp", "sortOrder": 0, "storedInDb": false },
      { "id": 42, "imagePath": "/api/images/42", "sortOrder": 1, "storedInDb": true }
    ]
  }
  ```
- `AdminPOIWriteRequest`: payload for `POST` and `PUT` (`key`, `shortDescription`, `displayOrder`, `osmUrl`, `googleMapsUrl`, `appleMapsUrl`, `translations`).
- `ReorderRequest`: `{ "orderedKeys": ["castle", "park", ...] }` (or `{ "orderedImageIds": [42, 1, 2] }`).

#### Endpoints (`AdminPOIResource.java`)

| Method & Path | Purpose | Validation & Behavior |
|---------------|---------|-----------------------|
| `GET /api/admin/pois` | List all POIs for dashboard | Returns `AdminPOIDto[]` ordered by `displayOrder ASC` with all translations and image metadata |
| `GET /api/admin/pois/{key}` | Fetch single POI for editing | Returns `AdminPOIDto` or `404` |
| `POST /api/admin/pois` | Create new POI | Validates `key` matches `^[a-z0-9][a-z0-9-]{1,62}$` (`400`), checks duplicate (`409`), requires non-blank `EN.displayName`; sets `displayOrder = max + 1` if omitted; inserts POI + non-empty translations; bumps `data_version`; returns `201 Created` |
| `PUT /api/admin/pois/{key}` | Update existing POI | Updates metadata + URLs + upserts translations for `EN`/`SL`/`DE`/`NL` (removes translation row if both title and description cleared for non-EN lang); updates `updated_at`; bumps `data_version` |
| `DELETE /api/admin/pois/{key}` | Delete POI | Deletes `PointOfInterestEntity` (DB cascades translations, images, blobs); bumps `data_version`; returns `204` |
| `PUT /api/admin/pois/reorder` | Reorder POI list | Updates `display_order` (`0..N-1`) for submitted keys in one transaction; bumps `data_version` |
| `POST /api/admin/pois/{key}/images` | Upload 1+ images (`multipart/form-data`) | Validates magic bytes (`WebP`, `JPEG`, `PNG`), max 5 MB per file; computes SHA-256 `etag`; persists `POIImageEntity` + `POIImageBlobEntity`; sets `image_path = "/api/images/" + id`; assigns next `sort_order` (or `0` if `asCover=true`, shifting others); bumps `data_version`; returns created image DTO(s) |
| `PUT /api/admin/pois/{key}/images/reorder` | Reorder POI images (index 0 = cover) | Updates `sort_order` (`0..M-1`) for images belonging to `{key}`; bumps `data_version` |
| `DELETE /api/admin/pois/{key}/images/{imageId}` | Delete image | Verifies image belongs to `{key}`; deletes row (cascades blob); compacts remaining `sort_order` values so index `0` remains a valid cover image; bumps `data_version` |

### 4.6 SPA Fallback Routing in Quarkus (`SpaRoutingFilter.java`)

Currently, there is no server-side SPA fallback handler in Quarkus — directly navigating to `https://visit-polzela.com/admin` or refreshing `/poi/castle` without a Service Worker would return `404`.

- **Create `SpaRoutingFilter.java`** using Vert.x `Router` (`@Observes Router router`):
  - Intercept `GET` requests whose path:
    - Does **not** start with `/api/`, `/images/`, `/assets/`, `/icons/`, `/q/`
    - Does **not** match a static file with an extension (e.g., `/manifest.webmanifest`, `/sw.js`, `/robots.txt`, `/sitemap.xml`, `/favicon.ico`)
  - Forward (`reroute("/index.html")`) so React Router handles `/admin` and `/poi/:name` cleanly on direct visits and page refreshes.

---

## 5. Frontend Implementation Plan (React 18 + TypeScript)

### 5.1 Routing & Lazy Loading (`routes.tsx`)

- Add `/admin` route using `React.lazy` so normal visitors and the mobile APK do not download admin dashboard code on initial load:
  ```tsx
  const AdminView = React.lazy(() => import('./views/AdminView'));
  // In routes array:
  {
    path: '/admin',
    element: (
      <React.Suspense fallback={<div style={{ padding: 24 }}>Loading admin…</div>}>
        <AdminView />
      </React.Suspense>
    ),
  }
  ```
- Add `Disallow: /admin` and `Disallow: /api/admin/` to `src/main/resources/META-INF/resources/robots.txt`.
- Render `<meta name="robots" content="noindex, nofollow" />` inside `AdminView` via `react-helmet-async`.

### 5.2 Fix Gallery Image Detection in Public `POIDetailView.tsx`

Currently, `POIDetailView.tsx` (line 88) filters gallery images with:
```ts
setGalleryUrls(allUrls.filter(url => /\d\.webp$/.test(url)));
```
Dynamic images have URLs like `/api/images/42` and would never match `/\d\.webp$/`.

- **Change to**:
  ```ts
  setGalleryUrls(allUrls.filter(url => url !== poi.imagePath));
  ```
  (Since `getPOIImageUrls` returns images sorted by `sort_order ASC`, `poi.imagePath` is index `0` and every remaining URL is a gallery image — works identically for legacy `/images/castle1.webp` and dynamic `/api/images/42`.)
- Also harden `parseCoordinates(mapUrl)` in `POIDetailView.tsx` to check `!isNaN(lat) && !isNaN(lng)` before returning parsed values, falling back to Polzela center (`46.2803, 15.0726`).

### 5.3 Dedicated Admin API Client (`src/main/frontend/admin/AdminApiService.ts`)

Keep admin HTTP calls cleanly separated from offline `DataService.ts`:
- Uses `fetch(..., { credentials: 'same-origin' })` (or `include` if needed) against `/api/admin/**`.
- Exposes typed methods:
  - `checkAuth()`, `login(password)`, `logout()`
  - `listPOIs()`, `getPOI(key)`, `createPOI(payload)`, `updatePOI(key, payload)`, `deletePOI(key)`, `reorderPOIs(orderedKeys)`
  - `uploadImages(key, files, asCover?)`, `reorderImages(key, orderedImageIds)`, `deleteImage(key, imageId)`
- Handles `401` responses by triggering a re-login prompt in `AdminView`.

### 5.4 Admin Dashboard UI (`src/main/frontend/admin/`)

Create a clean, focused component set:

1. **`views/AdminView.tsx`**:
   - Calls `AdminApiService.checkAuth()` on mount.
   - Renders `AdminLogin` when unauthenticated, `AdminDashboard` when authenticated.
   - Includes top bar with link back to public site (`/`) and "Log Out" button.

2. **`admin/AdminLogin.tsx`**:
   - Password input + Submit button + error message display (`Invalid password` / `Too many attempts`).

3. **`admin/AdminDashboard.tsx`**:
   - **Master-detail layout** (responsive: side-by-side on desktop `>= 900px`, stacked on narrow screens):
     - **Left panel — POI List**:
       - "+ New POI" primary button.
       - Search/filter input by title or key.
       - List of POIs ordered by `displayOrder` showing cover thumbnail (`<img src={poi.images[0]?.imagePath || '/images/placeholder.png'} />`), display title (EN), key slug, language badges (`EN`, `SL`, `DE`, `NL` highlighted when populated), image count, and Up/Down reorder buttons + Save Order action.
       - Click any POI to open it in the editor.
     - **Right panel — `POIEditorForm.tsx`** (or empty state prompting to select or create a POI):
       - **Section 1: Identity & Basics**
         - English Title (auto-generates URL-safe `key` slug while creating, e.g., `"Thermal Spa Polzela"` → `"thermal-spa-polzela"`, manually editable before first save; read-only after creation).
         - Short Description (used in metadata/SEO).
       - **Section 2: Multilingual Content Tabs (`EN` | `SL` | `DE` | `NL`)**
         - Display Title input & multi-paragraph Description textarea for the active tab.
         - Visual indicator on each tab (green dot if filled, gray if empty; `EN` marked required; empty `SL`/`DE`/`NL` automatically fall back to `EN` on the public site).
       - **Section 3: Location Picker (`MapLocationPicker.tsx`)**
         - Interactive **Leaflet + OpenStreetMap** map (using global `(window as any).L`) centered on Polzela (`46.2803, 15.0726`) or the POI's existing coordinates.
         - Click anywhere on the map or drag the marker to update `(lat, lng)`.
         - **Place Search**: text box calling Nominatim (`https://nominatim.openstreetmap.org/search?format=json&q=...&viewbox=14.95,46.38,15.20,46.20`) to jump the pin to an address/landmark.
         - **Paste Google Maps Link or Coordinates**: input box parsing:
           - `@46.280336,15.072601` (standard Google Maps URL)
           - `?q=46.280336,15.072601` or `query=46.280336,15.072601`
           - `!3d46.280336!4d15.072601` (Google Maps place data URLs)
           - Plain `46.280336, 15.072601`
         - Auto-populates three URL fields (collapsible "Advanced / Override URLs" so the admin can still paste a custom `maps.app.goo.gl/...` short link if desired):
           - `osmUrl`: `https://www.openstreetmap.org/#map=18/${lat}/${lng}`
           - `googleMapsUrl`: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
           - `appleMapsUrl`: `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d`
       - **Section 4: Image Manager (`ImageUploader.tsx`)**
         - Drag-and-drop zone + multi-file picker (`accept="image/webp,image/jpeg,image/png"`).
         - **Client-side WebP conversion & resize** (`imageOptimizer.ts`): uses HTML5 `<canvas>` to downscale images larger than `1600px` wide and encode as `image/webp` (quality `0.85`), falling back to the original file if WebP canvas encoding is unsupported. Keeps DB payloads small (~80–250 KB/image).
         - Displays current images in `sortOrder` with a **"Cover"** badge on index 0, **"Set as Cover"** / left-right reorder buttons, and **Delete** button (with confirmation).
         - For **new POIs** (not yet saved): queues selected files locally with previews; clicking **Save POI** creates the POI via `POST /api/admin/pois` and immediately uploads queued images via `POST /api/admin/pois/{key}/images` (first image becomes cover).
       - **Footer Actions**:
         - Save Changes / Create POI button (with loading spinner & toast notification).
         - "Preview on Site" link (`/poi/{key}` in new tab) for saved POIs.
         - Delete POI button (with confirmation dialog typing/confirming the POI name).

4. **Styling (`src/main/frontend/styles/admin-view-styles.css`)**:
   - Clean, high-contrast dashboard UI matching the existing `#3f51b5` accent color.
   - Desktop-friendly max width (`1200px`) while staying usable on tablet/mobile.

---

## 6. Offline Caching, PWA Service Worker & Android Sync

Because the goal is to add POIs **without redeploying**, existing PWA and Android users who already completed first-run sync must automatically receive new/edited/deleted POIs.

### 6.1 Dynamic Version Check in `DataService.ts`

1. Replace the static `DATA_VERSION = 'v1'` sync-once model with a server-backed version check:
   - Store last synced version in `localStorage` (`poi_data_version`).
   - On `initializeData(lang, onProgress)`:
     - If never synced before → run `syncAllContent(onProgress)` and record the server's `GET /api/version`.
     - If already synced → call `GET /api/version` (with short timeout/catch for offline mode):
       - If server `version !== localVersion` → run a background/incremental refresh:
         - Re-fetch `GET /api/pois?lang=...` for all 4 languages.
         - Remove deleted POI keys from `POI_STORE`, `POI_LANG_STORE`, and `IMAGE_META_STORE`.
         - Fetch full descriptions and image URLs + `cacheImage(url)` for new/updated POIs.
         - Update `localStorage.setItem('poi_data_version', serverVersion)`.
       - If offline → silently continue using IndexedDB + Cache API.
2. Fix `loadPOIsFromREST(lang)` to **clear/reconcile** stale entries in `POI_STORE` (currently it only calls `put()`, so deleted POIs would remain in IndexedDB forever).
3. Verify Android compatibility:
   - `DataService.getCachedImageUrl(imagePath)` computes `BASE_URL + imagePath`.
   - For dynamic images (`imagePath = "/api/images/42"`), Android resolves `https://visit-polzela.com/api/images/42` and caches it in `poi-images-v1` automatically — **no Android rebuild or Play Store release needed when adding new POIs**.

### 6.2 Service Worker Updates (`src/main/resources/META-INF/resources/sw.js`)

1. Bump `CACHE_NAME` to `'visit-polzela-shell-v2'`.
2. **Never cache admin or version endpoints**:
   - Bypass SW cache completely for `/api/admin/**` and `/api/version` (pass straight to `fetch(request)`).
3. **Cache dynamic POI images cleanly**:
   - Allow `/api/images/**` to be served via cache-first (or `poi-images-v1` managed by `DataService`), matching existing `/images/*.webp` behavior.
4. Ensure navigation to `/admin` uses network-first so the admin always loads the latest app shell.

---

## 7. Security & Operational Considerations

- **No public write access**: Every `/api/admin/pois/**` endpoint requires a valid HMAC-signed `HttpOnly` session cookie verified by `AdminAuthFilter`.
- **CSRF protection**: `SameSite=Strict` cookie + checking `X-Requested-With` or JSON `Content-Type` on mutating requests.
- **File upload safety**:
  - Verify image format using file magic bytes (`RIFF....WEBP`, `FF D8 FF`, `89 50 4E 47`) — never trust client `Content-Type` or filename extension alone.
  - Reject SVG uploads (prevents stored XSS when served from the same origin).
  - Serve images with `X-Content-Type-Options: nosniff`.
  - Enforce 5 MB max per file and 20 MB max HTTP body size.
- **Brute-force protection**: Rate-limit `POST /api/admin/auth/login` per IP.
- **Database sizing**: With client-side WebP conversion (~150 KB/image × 4 images = ~0.6 MB per POI), 100 POIs occupy ~60 MB in PostgreSQL — well within Fly.io Managed Postgres capacity.

---

## 8. Phased Implementation & Verification Plan

### Phase 1 — Database & Core Read/Image Serving
1. Add `V2__dynamic_poi_support.sql` (`poi_image` metadata columns, `poi_image_blob`, `point_of_interest.updated_at`, `app_metadata`).
2. Add `POIImageBlobEntity`, `AppMetadataEntity`; update `POIImageEntity` and `PointOfInterestEntity`.
3. Update `POIService` to resolve primary `imagePath` from `poi_image` (no hardcoded `/images/{key}.webp`).
4. Implement `ImageResource` (`GET /api/images/{id}`) and `VersionResource` (`GET /api/version`).
5. Implement `SpaRoutingFilter` so direct visits to `/admin` and `/poi/:name` serve `index.html`.
- **Verify**: Start local Postgres (`docker compose up -d`) and `mvnw quarkus:dev`; verify Flyway applies `V2`, `GET /api/pois?lang=EN` returns all 17 existing POIs with unchanged image paths, `GET /api/version` returns `1`, and `GET /admin` serves `index.html` (HTTP 200).

### Phase 2 — Admin Auth & Write REST API
1. Add `admin.password` / `max-body-size` config to `application.properties`.
2. Implement `AdminSessionService`, `@AdminProtected`, `AdminAuthFilter`, `AdminAuthResource`.
3. Implement `AdminPOIService` and `AdminPOIResource` (CRUD, reorder, image upload/reorder/delete, version bump).
- **Verify**: Test via curl / PowerShell:
  - Unauthenticated `GET /api/admin/pois` → `401`.
  - `POST /api/admin/auth/login` with wrong password → `401`; with valid password → `200` + `Set-Cookie`.
  - Create POI → upload WebP/PNG image → verify `GET /api/images/{id}` returns image bytes with `ETag` & `Cache-Control` → verify `GET /api/pois?lang=EN` includes new POI → verify `GET /api/version` incremented → update, reorder, and delete POI.

### Phase 3 — Public Frontend & Offline Sync Fixes
1. Fix `POIDetailView.tsx` gallery filter (`url !== poi.imagePath`) and `parseCoordinates` NaN guard.
2. Update `DataService.ts` to check `GET /api/version`, sync newly added/updated POIs, and prune deleted POIs from IndexedDB.
3. Update `sw.js` (bypass `/api/admin/**` and `/api/version`, bump `CACHE_NAME` to `v2`) and `robots.txt` (`Disallow: /admin`).
- **Verify**: Existing seeded POIs render identically (list, detail, gallery, map, navigation buttons), and newly API-created POIs appear immediately on the home page and detail page without clearing site data manually.

### Phase 4 — `/admin` Dashboard Frontend
1. Add lazy `/admin` route in `routes.tsx`.
2. Build `AdminApiService.ts`, `imageOptimizer.ts`, `AdminView.tsx`, `AdminLogin.tsx`, `AdminDashboard.tsx`, `POIEditorForm.tsx`, `MapLocationPicker.tsx`, `ImageUploader.tsx`, and `admin-view-styles.css`.
- **Verify**: End-to-end manual walkthrough at `http://localhost:5173/admin` and `http://localhost:8080/admin`:
  - Log in → create a new POI with EN+SL titles/descriptions, pick a point on the Leaflet map (and test pasting a Google Maps URL), upload 2 images (cover + gallery), save.
  - Visit `/` and `/poi/<new-key>` in EN and SL → confirm cover image, gallery lightbox, description, map marker, and Google Maps link all work.
  - Edit the POI, swap cover image, reorder POIs, then delete the test POI → confirm changes reflect on `/` immediately.
  - Run `npm run build` and `mvnw package -DskipTests` to verify full production build succeeds cleanly.

### Phase 5 — One-Time Production Deployment (Fly.io)
1. Set production secret: `fly secrets set ADMIN_PASSWORD="<strong-password>"`
2. Deploy updated application via `fly deploy` (Flyway automatically applies `V2` on startup).
3. Verify `https://visit-polzela.com/admin` login and create/edit/delete flow live.
4. From this point onward, new POIs and images can be added anytime via `/admin` with **zero redeployments**.

---

## 9. Files to Create & Modify (Summary)

### New Files
- `src/main/resources/db/migration/V2__dynamic_poi_support.sql`
- `src/main/java/com/example/starter/base/entity/POIImageBlobEntity.java`
- `src/main/java/com/example/starter/base/entity/AppMetadataEntity.java`
- `src/main/java/com/example/starter/base/dto/AdminPOIDto.java`
- `src/main/java/com/example/starter/base/dto/AdminPOIWriteRequest.java`
- `src/main/java/com/example/starter/base/dto/ReorderRequest.java`
- `src/main/java/com/example/starter/base/security/AdminProtected.java`
- `src/main/java/com/example/starter/base/security/AdminSessionService.java`
- `src/main/java/com/example/starter/base/security/AdminAuthFilter.java`
- `src/main/java/com/example/starter/base/resource/AdminAuthResource.java`
- `src/main/java/com/example/starter/base/resource/AdminPOIResource.java`
- `src/main/java/com/example/starter/base/resource/ImageResource.java`
- `src/main/java/com/example/starter/base/resource/VersionResource.java`
- `src/main/java/com/example/starter/base/resource/SpaRoutingFilter.java`
- `src/main/java/com/example/starter/base/services/AdminPOIService.java`
- `src/main/frontend/views/AdminView.tsx`
- `src/main/frontend/admin/AdminApiService.ts`
- `src/main/frontend/admin/AdminLogin.tsx`
- `src/main/frontend/admin/AdminDashboard.tsx`
- `src/main/frontend/admin/POIEditorForm.tsx`
- `src/main/frontend/admin/MapLocationPicker.tsx`
- `src/main/frontend/admin/ImageUploader.tsx`
- `src/main/frontend/admin/imageOptimizer.ts`
- `src/main/frontend/styles/admin-view-styles.css`

### Modified Files
- `src/main/resources/application.properties`
- `src/main/java/com/example/starter/base/entity/POIImageEntity.java`
- `src/main/java/com/example/starter/base/entity/PointOfInterestEntity.java`
- `src/main/java/com/example/starter/base/services/POIService.java`
- `src/main/frontend/routes.tsx`
- `src/main/frontend/views/POIDetailView.tsx`
- `src/main/frontend/services/DataService.ts`
- `src/main/resources/META-INF/resources/sw.js`
- `src/main/resources/META-INF/resources/robots.txt`
