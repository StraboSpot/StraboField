# Release Process

StraboSpot2 has two release paths:

1. **[Normal RC → Master](#1-normal-rc--master)** — the standard flow: stabilize on an `rc-*` branch, then merge to `master` and tag.
2. **[Hotfix on Master](#2-hotfix-on-master-no-rc-merge)** — an urgent patch applied directly to `master` without merging from the rc branch.

## How versioning & releases are wired

- **Two numbers, two commands:** the **marketing version** (`2.31.1` — what users see, in `package.json` / iOS `MARKETING_VERSION` / Android `versionName`) and the **build number / `versionCode`** (an internal counter that must be unique for *every* binary you upload, even at the same marketing version).
  - **Start a new public version:** `npm run bump-patch` (or `bump-minor` / `bump-major`) runs `npm version <level> --no-git-tag-version` (bumps the marketing version in `package.json`) **then** `bundle exec fastlane bump` (`inc_ver_ios` + `inc_ver_and`, which also syncs `versionName` from `package.json`). Moves **both** numbers. Run this **once** per version.
  - **Another test build, same version:** `npm run bump-build` (just `bundle exec fastlane bump`) bumps **only** the build number / `versionCode` — the marketing version stays put. Use it for every extra TestFlight / closed-testing build while you stabilize an rc. No tag, no changelog, no store-notes change.
- **Draft / prerelease:** pushing to any `rc-*` branch triggers [`.github/workflows/rc-draft.yml`](.github/workflows/rc-draft.yml), which creates/updates a **draft prerelease**. It slices the log at the highest **cut marker** (`v{version}-rc`) or published release tag reachable from `HEAD` — not at a `package.json` bump — so merging `master` (the 2.29.x hotfix line) into the rc branch no longer scrambles the boundary. Commits after the last cut marker are collected under the **next** version, and 2.29.x hotfix commits that rode in on a master merge are dropped (they are reachable from their own `v*` tags).
- **Cut markers:** `npm run cut-rc` tags the current `package.json` version as `v{version}-rc` and pushes it. Run it when you **finalize a patch/beta on the rc branch** — it freezes that version's draft so subsequent commits start a fresh draft for the next version. Without a marker, the long-lived `rc-2.30.x` branch has nothing telling it where `.4` ends and `.5` begins.
- **Official release:** pushing a `v*` **tag** triggers [`.github/workflows/changelog.yml`](.github/workflows/changelog.yml), which builds the changelog from `git log <prev v-tag>..<new tag>` (previous tag chosen in `sort -V` order) and publishes a non-prerelease GitHub Release.
- **Store release notes:** `npm run release-notes` (`scripts/release-notes.js`) generates the store "What's New" copy from the **curated** [`src/assets/releaseNotes.js`](src/assets/releaseNotes.js) — the same source the in-app What's New modal uses, so the stores and the app never disagree (and reverted/internal work can't leak in). It writes `fastlane/metadata/en-US/release_notes.txt` (App Store / `deliver`, grouped, ≤4000 chars) and `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt` (Play / `supply`, condensed to ≤500 chars). It generates for the release entry matching `package.json`; override with `node scripts/release-notes.js <version>`. **Edit `releaseNotes.js`, not the `.txt` files** — the script overwrites them. Note: the Fastfile does not yet wire `deliver`/`supply`, so these files are currently copy-pasted into each console.
- **TestFlight "What to Test":** `npm run release-notes` also writes `WHAT_TO_TEST.txt`, listing only the items in `releaseNotes.js` tagged with this build (`build: <versionCode>`), or the whole version when none are. The `beta` lane feeds it into `upload_to_testflight(changelog:)`, falling back to `fastlane/metadata/en-US/release_notes.txt` and then a generic line. Run `npm run release-notes` **before** `npm run deploy-beta` so testers get the current version's notes; nothing extra to write.

### Rules that apply to both paths

- **Tag on `master`, never on the rc branch.**
- **Always use the `v` prefix** — `v2.29.14`, not `2.29.14`.
- **Never hand-write the changelog** — it is generated from commit subjects, so write meaningful `feat(...)` / `fix(...)` messages. The changelog filters out `chore(release)` and a few `fix:` prefixes (`use`/`fetch`/`force`/`make`/`prefer`/`delete`) — avoid those verbs for user-facing fixes.
- Any changelog-affecting commit must be on `master` **before** you push the tag.

---

## 1. Normal RC → Master

Print this checklist anytime with `npm run start-rc`.

1. **Cut the RC branch** from `dev`: `git checkout -b rc-{version} dev`.
2. **Bump the version:** `npm run bump-patch` (or `bump-minor` / `bump-major`).
3. **Commit & push** to the rc branch → triggers the **draft release**.
4. **Stabilize:** bug fixes land directly on `rc-{version}`; each push auto-updates the draft. Each new **test build** of this same version (TestFlight / closed testing) needs a fresh build number — run `npm run bump-build` (build number only). **Do not** `bump-patch` again; that starts a new marketing version.
5. **Update What's New:** add this release's highlights to [`src/assets/releaseNotes.js`](src/assets/releaseNotes.js) (drives the in-app What's New modal). Keep it short — only what users will notice or need to know, not every fix; the GitHub changelog lists everything. `npm run release-notes` warns past 30 items. Once a new minor version ships, delete the previous minor's entries.
6. **Generate store notes:** `npm run release-notes` regenerates the App Store + Play files from `releaseNotes.js`; commit `releaseNotes.js` and the `.txt` files. Do **not** hand-edit the `.txt` files — the script overwrites them. Run this **before** any `npm run deploy-beta` — the `beta` lane reads `release_notes.txt` for TestFlight's "What to Test".
7. **Cut it:** when the version is finalized, run `npm run cut-rc` → tags `v{version}-rc` and freezes its draft. New commits on the branch now roll into the next version's draft.
8. **Merge** `rc-{version}` → `master` and push.
9. **Tag on master:** `git tag v{version}`.
10. **Push the tag:** `git push origin v{version}` → publishes the official release + changelog.

---

## 2. Hotfix on Master (no rc merge)

Print this checklist anytime with `npm run start-hotfix`.

Use this when a fix must ship now and you are **not** merging the rc branch. The trade-off vs. the normal flow: there is no rc staging/QA gate, and the fix does **not** automatically exist in `rc-*` — you must forward-port it (step 9) or it regresses on the next rc → master merge.

### Checklist

1. **Start clean on master:**
   ```bash
   git checkout master && git pull origin master
   ```
   Confirm the latest released tag first so you do not collide (`master`'s line trails the rc line):
   ```bash
   git tag --sort=-v:refname | grep '^v2\.29' | head -3
   ```

2. **Apply & commit the fix** to master with a conventional `fix: ...` subject (it becomes the changelog).

3. **Bump the patch version:**
   ```bash
   npm run bump-patch
   ```

4. **Verify all version surfaces moved:**
   - `package.json` version.
   - Android `versionName` **and** `versionCode` in `android/app/build.gradle`.
   - iOS build number in `ios/StraboSpot2.xcodeproj/project.pbxproj`.
   - ⚠️ **Known stale spot:** iOS `MARKETING_VERSION` has drifted from `package.json` before (was `2.26.3` while the app was `2.29.x`). Confirm it matches the new version; fix it in `project.pbxproj` if fastlane did not.
   - Commit the bump: `chore(release): bump app version to <version> and build to <code>`.

5. **Update What's New & store notes:** add this hotfix's user-facing changes to [`src/assets/releaseNotes.js`](src/assets/releaseNotes.js) (drives the in-app What's New modal), then generate the store files from it:
   ```bash
   npm run release-notes
   ```
   This writes `fastlane/metadata/en-US/release_notes.txt` (App Store, ≤4000 chars) and `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt` (Play, ≤500 chars). Edit `releaseNotes.js`, **not** the `.txt` files — the script overwrites them. Commit `releaseNotes.js` and the generated `.txt` files.

6. **Push master** (not an `rc-*` branch — that would fire the draft workflow):
   ```bash
   git push origin master
   ```

7. **Tag on master → publishes the official release:**
   ```bash
   git tag v<version>
   git push origin v<version>
   ```
   Then confirm `changelog.yml` ran green and the release notes contain **only** the hotfix commits.

8. **Build & ship the binaries** (the tag only makes release notes; it does not build the app):
   - Make sure `npm run release-notes` already ran (step 5) — `deploy-beta` reads `release_notes.txt` for TestFlight's "What to Test".
   - iOS → TestFlight: `npm run deploy-beta`.
   - Android → `npm run bundle:android && npm run deploy:android`, then upload the `.aab` from `android/app/build/outputs/bundle/release/`.
   - Web (if affected): `npm run web-deploy`.
   - Need another build of this **same** hotfix version (e.g. a beta was rejected)? `npm run bump-build` (build number only), then re-ship. Do **not** `bump-patch` — that starts a new marketing version.

9. **Upload Sentry sourcemaps** for the new version so the build symbolicates:
   ```bash
   npm run upload-sourcemaps
   ```

10. 🔁 **Forward-port the fix** — the step the rc merge normally does for you. Without it the bug returns on the next rc → master release.
   ```bash
   git checkout rc-2.30.x && git pull
   git cherry-pick <hotfix-commit-sha>   # the FIX commit, NOT the version-bump commit
   git push origin rc-2.30.x
   ```
   Cherry-pick into any other active line (`dev`, feature branches) that needs it. Do **not** cherry-pick the version-bump commit — rc owns its own version line.

### The three things that bite on this path

1. Forgetting the step-10 forward-port, so the bug comes back.
2. The stale iOS `MARKETING_VERSION`.
3. A tag/version collision because `master`'s line (2.29.x) trails the rc line (2.30.x).
