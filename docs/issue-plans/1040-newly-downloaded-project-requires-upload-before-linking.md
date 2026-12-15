# #1040 Newly Downloaded project requires upload before linking
https://github.com/StraboSpot/StraboField/issues/1040 · bug · reported 2026-11-30 by ClairePMartin · labels: bug
Platform: iOS (iPhone 14) · Version: 2.33.0 (1094) (this branch: 2.34.0)

## Status: already-fixed
Fixed by 20e28c44d "fix(samples): clear downloaded spots from upload queue" (2026-12-01), which is on master,
rc-2.33.x, rc-2.34.x, dev-12-14 and dev/feat-collaboration and in every tag from v2.33.0 on. The reporter's build
1094 (bumped 9e6090f6a, 2026-11-25) predates it; the first build with the fix is 1096 (86ac5e1e7).

## Summary
After downloading a project from the server, tapping Get IGSN on a sample showed "Upload Project First" even though
nothing had changed. The user had to upload the unchanged project before Get IGSN would open the sample page.

## Replication
- Method: code trace + existing Jest test (no new repro test written — the fix and its tests are already on this branch)
- Repro test: none new. Existing `src/modules/samples/getIGSNAfterDownload.test.js` (added in 1731b9650,
  2026-11-30, the day of the report) covers it; all 5 tests pass on this branch. The two that guard this bug are
  "forgets samples waiting to upload from the project the download replaced" and "forgets samples waiting to upload
  when no project was open before the download".
- Root cause (as of 1094): `openSamplePage` in `src/modules/samples/useSamples.js:266` shows "Upload Project First"
  when the Spot id is in `state.project.sampleSpotIdsToUpload`. That list is persisted, and `initializeDownload`
  in `src/services/files/useDownload.js` only reset it via `clearProject()` when a project was already open
  (`if (!isEmpty(project)) clearProject();`). Ids left over from earlier work (or from the same project edited and
  then downloaded again) survived the download, so freshly downloaded samples looked unuploaded. The fix adds
  `dispatch(removedSampleSpotIdsToUpload(spotsToSave.map(spot => spot.properties.id)))` right after
  `addedSpotsFromServer` (useDownload.js:382).
- Related later fix: f303b2703 (2026-12-08, on rc-2.34.x / dev-12-14, not yet master) makes opening a project from
  the device restore `sampleSpotIdsToUpload` instead of dropping it — the opposite direction (stopping a false
  "already uploaded"), not this bug.
- Confidence: high — timing (report 11-30, E2E/Jest coverage 11-30, fix 12-01), the fix targets exactly this gate,
  and the tests pass. Would be complete with the reporter confirming on 2.33.0 build 1096 or later.

## Uncommitted work in the tree
The user's uncommitted changes (useUpload.js, serverRequests.helpers.js, useServerRequests.js and their tests) do
not touch this issue. They make `uploadSpots` read Spots live from the store and refuse to empty a dataset's Spots on
the server when none are found on the device, and make the image upload reject non-2xx/timeouts and route 401s to the
shared sign-in handling. The only overlap is that `uploadSpots` is where `removedSampleSpotIdsToUpload` runs after an
upload (the reporter's workaround path); the change doesn't alter that.

## Fix plan
None needed on this branch. 
Effort: -. Risk: -.

## Verify
- [x] `npx jest src/modules/samples/getIGSNAfterDownload.test.js` passes (5/5)
- [ ] On an iPhone with 2.33.0 (1096) or later / 2.34.0: sign in, download a project from the server that has a
      sample (both a Sample Spot and a sample kept on its parent Spot), open the sample, tap Get IGSN. Expect the
      sample's strabospot.org page to open, no "Upload Project First" alert.
- [ ] Edit that sample, tap Get IGSN again: "Upload Project First" should now appear (gate still works).
- [ ] Optional: `.maestro/server/03-get-igsn-after-download.yaml` covers the same flow end to end.

## Questions for the reporter
Could you check this again on the latest version (2.33.0 build 1096 or newer, or 2.34.0)? After downloading a
project, Get IGSN should open the sample page without asking you to upload first.

## Suggested GitHub reply
Thanks for the report. This was caused by the app keeping an old "waiting to upload" list through a project
download, so downloaded samples looked like they still needed uploading. It was fixed in commit 20e28c44d, which
shipped in 2.33.0 build 1096 and is in every later release. Could you confirm it's working for you on the current
version? We'll close this once you do.
