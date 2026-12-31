---
name: "Build Visit Polzela for Android"
description: "Use this skill when the user asks to build the Visit Polzela project for Android, run the mobile Vite build and Capacitor sync, or compile an Android APK/AAB."
---

# Build Visit Polzela for Android

This skill captures the exact procedure, environment checks, and gotchas for building the **Visit Polzela** React + TypeScript SPA into the Capacitor Android project (`android/`).

The mobile build is completely independent of the Quarkus/Maven backend build.

---

## Pre-flight Checks

Before building, verify the environment:

```powershell
node -v
Test-Path node_modules
Test-Path android/local.properties
Test-Path android/keystore.properties
```

- **Windows PowerShell Execution Policy:** On Windows, `npm` and `npx` resolve to `npm.ps1`/`npx.ps1` which may be blocked by execution policy (`PSSecurityException`). Always invoke **`npm.cmd`** and **`npx.cmd`** directly in PowerShell.
- **Dependencies:** If `node_modules` is missing, run `npm.cmd install` first.
- **Release Signing:** `android/keystore.properties` is gitignored. If it does not exist, signed release builds (`assembleRelease` / `bundleRelease`) will fail until it is created from `android/keystore.properties.template` (pointing to `visit-polzela-release.keystore`). Debug builds (`assembleDebug`) work without it.

---

## Step 1 — Build Mobile Frontend & Sync Capacitor

Always use the mobile Vite config (`vite.mobile.config.ts`), **never** `npm run build` or `npm run build:web` (those use `vite.config.ts` for Quarkus web deployment).

```powershell
npm.cmd run build:mobile
```

This runs two steps:
1. `vite build --config vite.mobile.config.ts`
   - Outputs the slim mobile bundle into `target/classes/META-INF/resources/`.
   - Injects `import.meta.env.VITE_API_BASE_URL = 'https://visit-polzela.com'`.
   - Copies only UI-chrome assets from `src/main/frontend/public-mobile/` (~10 files). POI `.webp` images are excluded and downloaded on first app launch via Cache API.
2. `npx cap sync android`
   - Copies `target/classes/META-INF/resources/` to `android/app/src/main/assets/public/`.
   - Generates `android/app/src/main/assets/capacitor.config.json`.
   - Updates Capacitor Android plugins (`@capacitor/app`, `@capacitor/splash-screen`).

---

## Step 2 — Verify Build & Sync Output

Run this PowerShell verification check after `npm.cmd run build:mobile`:

```powershell
Get-ChildItem target/classes/META-INF/resources/assets -Name
Get-ChildItem target/classes/META-INF/resources/images -Name
Test-Path target/classes/META-INF/resources/images/castle.webp
Test-Path android/app/src/main/assets/public/index.html
Get-ChildItem android/app/src/main/assets/public/images -Name
```

Expected results:
- `target/classes/META-INF/resources/assets/` contains `index-*.js`, `vendor-*.js`, `idb-*.js`, and `index-*.css`.
- `target/classes/META-INF/resources/images/` contains only the ~10 UI-chrome files (`applenavigationbutton.*`, `deflag.webp`, `grbpolzela.webp`, `navigationbutton.webp`, `nlflag.webp`, `placeholder.png`, `polzela.webp`, `siflag.webp`, `ukflag.webp`).
- `castle.webp` returns **`False`** (confirming POI images were not accidentally bundled).
- `android/app/src/main/assets/public/index.html` returns **`True`**.
- `android/app/src/main/assets/public/images/` matches the same ~10 UI-chrome files.

---

## Step 3 — Build APK / AAB or Open Android Studio (Optional)

- **Open in Android Studio:**
  ```powershell
  npm.cmd run cap:open
  ```
- **Build Debug APK (Windows):**
  ```powershell
  cd android; .\gradlew.bat assembleDebug
  ```
- **Build Signed Release APK (Windows, requires `android/keystore.properties`):**
  ```powershell
  cd android; .\gradlew.bat assembleRelease
  ```
  Output: `android/app/build/outputs/apk/release/app-release.apk`
- **Build Signed Release AAB for Google Play (Windows, requires `android/keystore.properties`):**
  ```powershell
  cd android; .\gradlew.bat bundleRelease
  ```
  Output: `android/app/build/outputs/bundle/release/app-release.aab`

> Note: `package.json` scripts (`android:build`, `android:bundle`, `android:clean`) use Unix `./gradlew` and `&&`, which fail in Windows PowerShell 5.1. Use `cd android; .\gradlew.bat <task>` on Windows.

---

## Known Issues & Fixes

| Issue | Cause | Fix |
|-------|-------|-----|
| `npm.ps1 cannot be loaded because running scripts is disabled` | Windows PowerShell execution policy blocks `.ps1` shims | Use `npm.cmd` and `npx.cmd` instead of `npm` / `npx`. |
| `[vite:terser] terser not found` during `vite build` | `vite.mobile.config.ts` set `minify: 'terser'`, which is an optional dependency in Vite 3+ and not listed in `package.json` | Keep `minify: 'esbuild'` in `vite.mobile.config.ts` (Vite's built-in minifier, matching `vite.config.ts`). |
| `images/polzela.webp didn't resolve at build time` warning | Runtime asset path in CSS/HTML | Safe to ignore — `polzela.webp` is copied from `public-mobile/images/` and resolved at runtime. |
| Release build fails with missing keystore | `android/keystore.properties` not present locally | Create it from `android/keystore.properties.template`, or run `assembleDebug` for an unsigned build. |
| Play Store rejects upload | `versionCode` not incremented | Increment `versionCode` (and `versionName`) in `android/app/build.gradle`. |
| Existing app installs don't pick up updated POI content | Client cache key unchanged | Bump `DATA_VERSION` in `src/main/frontend/services/DataService.ts` before building. |
