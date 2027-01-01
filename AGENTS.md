# AGENTS.md — Visit Polzela Codebase Guide

## Core Engineering Rules

### 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

### 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

---

## Executing script commands

To execute scripts and command line commands use Git bash which is available at "C:\Program Files\Git\git-bash.exe"

## Project Overview

**Visit Polzela** is a multilingual (English, Slovenian, German, Dutch) Progressive Web Application (PWA) and Android mobile app showcasing Points of Interest (POIs) in Polzela, Slovenia. Visitors can browse curated local attractions, view fullscreen image galleries, inspect locations on interactive OpenStreetMap/Leaflet maps, launch turn-by-turn navigation in Google Maps or Apple Maps, and use the app offline.

---

## Application Architecture

This is a **Quarkus 3.20.0** (Java 17) application backed by **PostgreSQL** (via Hibernate ORM Panache + Flyway) whose UI is a pure **React 18 + TypeScript** SPA bundled by standalone **Vite 6**. Vaadin has been fully removed.

```
Web Browser / PWA ──► Quarkus (port 8080) ──► PostgreSQL 16 (Flyway + Hibernate ORM)
                        ├─ /api/**   JAX-RS JSON endpoints
                        └─ /**       Static files (Vite-built SPA, WebP images, SW, manifest)

Android App (Capacitor 6) ──► https://visit-polzela.com/api/** & /images/**
```

### Data Flow

```
PostgreSQL (point_of_interest, poi_translation, poi_image, ui_text)
  → JPA / Panache Entities (com.example.starter.base.entity)
    → POIService.java (JPQL queries + EN fallback)
      → POIResource.java / TextResource.java (JAX-RS JSON)
        → /api/**
          → DataService.ts (singleton: fetch + IndexedDB v3 + Cache API)
            → React views (MainView, POIDetailView)
```

- **Two SPA routes**: `/` (`MainView.tsx`) and `/poi/:name` (`POIDetailView.tsx`).
- **Database-backed API**: All POI metadata, translations, image lists, and UI strings are stored in PostgreSQL and migrated via Flyway (`V1__init_schema.sql`).
- **Offline-first client**: `DataService` caches API responses in IndexedDB (`visit-polzela`, v3) and binary images in the Cache API (`poi-images-v1`), alongside a Service Worker (`sw.js`) for PWA offline support.
- **Cross-platform mobile**: Capacitor 6 wraps a mobile Vite build (`vite.mobile.config.ts`) into an Android app (`com.polzela.tourism`) that ships only UI-chrome assets and fetches POI data/images from `https://visit-polzela.com`.

### REST Endpoints

| Endpoint | Returns |
|----------|---------|
| `GET /api/pois?lang=EN` | `POIDto[]` — all POIs ordered by `display_order` (localized title, empty long description) |
| `GET /api/pois/{key}?lang=EN` | `POIDto` — single POI with full localized description (falls back to `EN`, 404 if missing) |
| `GET /api/pois/{key}/images` | `{ poiName, imageUrls: string[] }` — ordered image paths for a POI |
| `GET /api/texts?lang=EN&keys=welcome,takeme` | `{ texts: Record<string, string> }` — localized UI strings (or all UI texts + POI titles if `keys` is omitted) |

---

## Project Modules & Organization

```
visit-polzela/
├── src/main/
│   ├── java/com/example/starter/base/     # Quarkus Java 17 backend
│   │   ├── Application.java               # @QuarkusMain entry point
│   │   ├── resource/                      # JAX-RS REST controllers
│   │   │   ├── POIResource.java           # /api/pois, /api/pois/{key}, /api/pois/{key}/images
│   │   │   └── TextResource.java          # /api/texts
│   │   ├── services/
│   │   │   └── POIService.java            # Business logic & JPQL queries against PostgreSQL
│   │   ├── entity/                        # JPA / Panache entities
│   │   │   ├── PointOfInterestEntity.java # Table: point_of_interest
│   │   │   ├── POITranslationEntity.java  # Table: poi_translation (composite key: POITranslationId)
│   │   │   ├── POIImageEntity.java        # Table: poi_image
│   │   │   ├── UITextEntity.java          # Table: ui_text (composite key: UITextId)
│   │   │   └── PointOfInterest.java       # Legacy plain POJO (kept internally)
│   │   └── dto/                           # JSON response DTOs
│   │       ├── POIDto.java
│   │       ├── POIImagesDto.java
│   │       └── LocalizedTextDto.java
│   │
│   ├── frontend/                          # React 18 + TypeScript SPA (Vite root)
│   │   ├── index.html                     # HTML shell (loads Leaflet globally via CDN)
│   │   ├── index.tsx                      # React root mounting RouterProvider
│   │   ├── routes.tsx                     # React Router 7 routes ('/' and '/poi/:name')
│   │   ├── views/
│   │   │   ├── MainView.tsx               # Home page: POI grid, coat of arms, language switcher, install button
│   │   │   └── POIDetailView.tsx          # Detail page: description, gallery + popup, Leaflet map, nav buttons
│   │   ├── components/
│   │   │   ├── CachedImage.tsx            # Offline-capable image component (Cache API → remote fallback)
│   │   │   └── SEO.tsx                    # react-helmet-async meta & JSON-LD wrapper
│   │   ├── contexts/
│   │   │   └── LanguageContext.tsx        # React context + localStorage ('selectedLanguage')
│   │   ├── services/
│   │   │   └── DataService.ts             # Singleton REST client, IndexedDB cache, image Cache API
│   │   ├── types/
│   │   │   └── POI.ts                     # POI interface & Language union ('EN' | 'SL' | 'DE' | 'NL')
│   │   ├── utils/
│   │   │   └── seoHelpers.ts              # Structured data (JSON-LD) schema generators
│   │   ├── styles/                        # Per-view CSS (max-width 800px; breakpoints 768px, 480px)
│   │   └── public-mobile/                 # Minimal UI-chrome assets bundled into the Android APK
│   │
│   └── resources/                         # Quarkus config, DB migrations, and static web assets
│       ├── application.properties         # Port, über-jar, Postgres dev/prod profiles, Flyway, CORS
│       ├── db/migration/
│       │   └── V1__init_schema.sql        # Source-of-truth PostgreSQL DDL + seed data (17 POIs × 4 langs)
│       └── META-INF/resources/            # Static web root served by Quarkus
│           ├── images/                    # POI WebP images, flags, coat of arms, placeholder.png
│           ├── icons/                     # PWA app icons
│           ├── sw.js, sw-register.js      # Service worker & registration
│           ├── manifest.webmanifest       # PWA manifest
│           ├── offline.html               # Offline fallback page
│           ├── robots.txt, sitemap.xml    # SEO files
│           └── pointsofinterest/, poi-descriptions/  # Legacy flat files (superseded by PostgreSQL/Flyway)
│
├── android/                               # Capacitor 6 Android native project (com.polzela.tourism)
├── .agents/
│   ├── doc/                               # Build guides, migration plans, and codemap.md
│   └── skills/                            # Project agent skills (docker-runner, android-project-builder)
├── pom.xml                                # Maven build (Quarkus + frontend-maven-plugin)
├── package.json                           # Frontend & Capacitor scripts/dependencies
├── vite.config.ts                         # Web Vite config → outputs to src/main/resources/META-INF/resources
├── vite.mobile.config.ts                  # Mobile Vite config → outputs to target/classes/META-INF/resources
├── capacitor.config.ts                    # Capacitor Android config
├── docker-compose.yml                     # Local PostgreSQL 16 service for development
├── Dockerfile                             # Multi-stage Maven + Temurin 17 → distroless Java 17 image
└── fly.toml                               # Fly.io production deployment config (region: fra, port: 8080)
```

---

## Build & Developer Workflows

### Prerequisites
- Java 17+, Maven 3.8+ (or included `mvnw` / `./mvnw`), Node.js 18+, Docker (for local Postgres and container builds).

### 1. Start Local Database
The Quarkus `%dev` profile connects to `jdbc:postgresql://localhost:5432/visitpolzela` (`postgres`/`postgres`) and runs Flyway migrations automatically on startup:
```bash
docker compose up -d
```

### 2. Development Mode

**Option A — Pre-built frontend served by Quarkus (`http://localhost:8080`):**
```bash
npm install && npm run build    # Vite builds into src/main/resources/META-INF/resources/
mvnw quarkus:dev                # Windows (./mvnw quarkus:dev on Mac/Linux)
```
Re-run `npm run build` (alias `npm run build:web`) after frontend edits.

**Option B — Full hot reload (Vite HMR + Quarkus live reload):**
```bash
# Terminal 1
mvnw quarkus:dev                # REST API on http://localhost:8080

# Terminal 2
npm run dev                     # Vite HMR dev server on http://localhost:5173
```
Open **http://localhost:5173**. Vite proxies `/api/*` to Quarkus and serves static assets from `META-INF/resources`.

### 3. Production Build (Maven Über-JAR)
`pom.xml` configures `frontend-maven-plugin` to automatically install Node v18.20.4 / npm 10.7.0, run `npm install` (`generate-resources`), and run `npm run build` (`compile`) before Quarkus packages the über-jar:
```bash
mvnw package -DskipTests
java -jar target/visit-polzela-1.0-runner.jar
```
Production requires `DATABASE_URL` (used as `jdbc:${DATABASE_URL}`) and optionally `PORT` (defaults to `8080`).

### 4. Docker Build & Run
Multi-stage `Dockerfile` builds the über-jar inside `maven:3.9-eclipse-temurin-17-alpine` and runs it in `gcr.io/distroless/java17-debian11:nonroot`:
```bash
docker build -t visit-polzela .
docker run -p 8080:8080 -e DATABASE_URL=... visit-polzela
```

### 5. Mobile Build (Android / Capacitor)
```bash
npm run build:frontend          # Vite build with vite.mobile.config.ts (quick verify, no Capacitor sync)
npm run build:mobile            # Mobile Vite build + `npx cap sync android`
npm run cap:open                # Open project in Android Studio
npm run android:bundle          # Build release AAB (`cd android && ./gradlew bundleRelease`)
```
Key differences in `vite.mobile.config.ts` vs `vite.config.ts`:
- `publicDir` → `src/main/frontend/public-mobile/` (only UI-chrome assets ship in the APK).
- Injects `import.meta.env.VITE_API_BASE_URL = 'https://visit-polzela.com'` so `DataService` prefixes all `/api/...` and `/images/...` fetches with the remote origin.
- `base: './'` and `outDir: target/classes/META-INF/resources` (matching `capacitor.config.ts` `webDir`).

See `.agents/doc/BUILD_SYSTEM_PRODUCTION_MVN.md` and `.agents/doc/ANDROID_BUILD_GUIDE.md` for full build pipelines.

---

## Internationalization & Content Updates

- **Supported languages**: `EN | SL | DE | NL` (`Language` type in `src/main/frontend/types/POI.ts`).
- **Localization is server-side**: pass `?lang=XX` to `/api/pois`, `/api/pois/{key}`, or `/api/texts`.
- **Language persistence**: managed via `LanguageContext` (`localStorage` key `selectedLanguage`).
- **Adding a new POI or UI text**:
  1. Create a new Flyway migration in `src/main/resources/db/migration/` (e.g., `V2__add_poi.sql`) inserting into `point_of_interest`, `poi_translation` (all 4 languages), `poi_image`, or `ui_text`.
  2. Add WebP images (`{key}.webp` and optional `{key}1.webp`–`{key}3.webp`) to `src/main/resources/META-INF/resources/images/`.
  3. Bump `DATA_VERSION` in `src/main/frontend/services/DataService.ts` if existing offline clients must re-sync immediately.

---

## Key Conventions

- **Singleton `DataService`**: Always access via `DataService.getInstance()`; do not call `fetch` directly from views.
- **`CachedImage` component**: Always use `<CachedImage src={url} alt={...} />` for POI images (never plain `<img>`). It resolves from Cache API first and shows `/images/placeholder.png` while loading.
- **Leaflet is global**: Loaded via CDN in `index.html` and accessed as `(window as any).L` in `POIDetailView.tsx` — do not import `leaflet` as an npm module.
- **Standalone Vite config**: `vite.config.ts` is standalone (`vite.generated.ts` no longer exists).
- **SEO**: Use `<SEO>` (`components/SEO.tsx`) with `react-helmet-async` and schema builders in `utils/seoHelpers.ts`.
- **Styles**: Per-view CSS files in `src/main/frontend/styles/`; max content width `800px`; responsive breakpoints at `768px` and `480px`.
- **Tests**: No automated test suite currently exists in the project.

---

## AI Documentation (`.agents/doc/`)

Detailed reference docs, build guides, and migration plans live in `.agents/doc/`. Consult them before making changes in their respective areas:

### Architecture & Codebase Reference
| Document | Purpose |
|----------|---------|
| `.agents/doc/codemap.md` | Per-file structural reference (Java methods, REST endpoints, DTOs, `DataService` IndexedDB/Cache API keys, Vite config comparison). *(Note: `POIService` has since migrated from flat files to PostgreSQL + Flyway.)* |

### Build & Packaging
| Document | Purpose |
|----------|---------|
| `.agents/doc/BUILD_SYSTEM_PRODUCTION_MVN.md` | Post-Vaadin Maven + `frontend-maven-plugin` + standalone Vite über-jar build pipeline |
| `.agents/doc/BUILD_GUIDE.md` | General build and Android development setup guide |
| `.agents/doc/MOBILE_BUILD_FIXED.md` | Summary of the standalone Capacitor mobile Vite build fix |
| `.agents/doc/build_command.txt` | Legacy Vaadin-era one-line Windows build command *(historical reference only)* |

### Android & Play Store Deployment
| Document | Purpose |
|----------|---------|
| `.agents/doc/ANDROID_BUILD_GUIDE.md` | Full Android prerequisites, Capacitor sync, and release build guide |
| `.agents/doc/QUICKSTART_ANDROID.md` | Quick-reference Android build steps |
| `.agents/doc/ANDROID_ICON_SETUP.md` | Where to place PNG launcher icons in Android `mipmap-*` directories |
| `.agents/doc/ANDROID_DEPLOYMENT.md` | Building APKs/AABs with Capacitor and deploying to Google Play |
| `.agents/doc/PLAY_STORE_DEPLOYMENT.md` | Complete step-by-step Google Play Store publishing guide |
| `.agents/doc/DEPLOYMENT_CHECKLIST.md` | Play Store release checklist (signing key, versioning, upload) |

### Migration Plans
| Document | Purpose |
|----------|---------|
| `.agents/doc/database-migration-plan.md` | Migration from flat files to PostgreSQL + Hibernate ORM Panache + Flyway |
| `.agents/doc/migrationToRestPlan.md` | Migration removing Vaadin and introducing Quarkus REST endpoints + standalone Vite |
| `.agents/doc/android-rest-migration-plan.md` | Slim Android APK plan using remote REST API + on-demand offline caching |

---

## Agent Skills (`.agents/skills/`)

Project-specific agent skills live in `.agents/skills/`. Read the corresponding `SKILL.md` before executing tasks in these areas:

| Skill | Purpose |
|-------|---------|
| `.agents/skills/android-project-builder/SKILL.md` | End-to-end procedure for building a signed Android APK or AAB (`vite.mobile.config.ts` + Capacitor sync + Gradle) |
| `.agents/skills/docker-runner/SKILL.md` | Building the multi-stage Docker image (`visit-polzela`) and running the container (`visit-polzela-app`) exposed on port `8080` |
