// User-facing release notes shown in the About page "What's New" modal.
//
// An ordered list (newest release first) of what shipped in each PUBLIC release. Interim rc/patch
// builds (e.g. the 2.30.x series) are not listed individually — their changes are rolled up into the
// public release that ships them (e.g. 2.31.0). The About page shows only the releases in the running
// minor version (e.g. every 2.32.x up to 2.32.1), plus, in dev builds, not-yet-shipped ones flagged
// "unreleased", with a button to RELEASES_URL for the rest. Entries from earlier minor versions are
// removed once a new one ships; their notes stay on the GitHub Releases page.
//
// Each release's highlights are organized into `groups` of related changes: {title, items}, where
// each item is {text, commit}. `text` is the user-facing blurb (the part before the first colon is
// bolded in the modal), and `commit` is the short hash of the representative commit so users can open
// it on GitHub. A feature that spans several commits just points at its main one.
//
// Two optional item fields steer the store notes built by scripts/release-notes.js (the modal ignores them):
//   - `play`: a short blurb that marks the item as a Google Play highlight. Play's 500-char cap only
//     fits a handful, so when any release in range has `play` items, only those are listed there
//     (feature releases first) and the rest fold into a "Plus more fixes" line.
//   - `platforms`: e.g. ['ios'] or ['web'] for platform-specific items; they are left out of the other
//     platform's store notes.
//   - `build`: the build number (versionCode) the item first ships in. The store notes stay cumulative, but
//     WHAT_TO_TEST.txt (TestFlight's "What to Test") lists only the items tagged with the build being made.
//
// Add a new entry to the TOP for each public release. `version` must match the string in package.json
// once that release ships. An empty `groups` array renders "No user-facing highlights".

// All git remotes redirect to StraboSpot/StraboField; commit hashes resolve there.
export const COMMIT_BASE_URL = 'https://github.com/StraboSpot/StraboField/commit/';
export const RELEASES_URL = 'https://github.com/StraboSpot/StraboField/releases';

const RELEASE_NOTES = [
  {
    version: '100.0.0',
    groups: [
      {
        title: 'Collaboration',
        items: [
          {
            text: 'Projects are grouped by sharing: the project list is now split into Unshared, Shared by Me and Shared with Me',
            commit: '24b844af4',
            play: 'Projects are grouped into Unshared, Shared by Me and Shared with Me',
          },
          {
            text: 'Read-only collaborators can look but not change: Spots, datasets, tags, memos and other project data are locked, and editing and drawing tools are hidden. Read-only data is never uploaded',
            commit: 'b2bad4b43',
            play: 'Read-only collaborators can view a shared project without changing it',
          },
          {
            text: 'Only the owner can change privacy: project privacy and governance settings are limited to the project owner, and links to strabospot.org now open in the browser',
            commit: '561d7d930',
          },
          {
            text: 'Memos are more collaborative: you can comment on a memo, see who wrote it and when, and keep a memo private. Only a memo\'s author can edit it',
            commit: '4f62c81bc',
            play: 'Comment on memos, see who wrote them, and keep them private',
          },
          {
            text: 'Samples: only the project owner can get or change an IGSN, and collaborators can\'t link samples',
            commit: '33d4fb895',
          },
        ],
      },
      {
        title: 'From the 2.34.0 beta',
        items: [
          {
            text: 'Caught up with 2.34.0 build 1106: try the reload project button in the Main Menu header, StraboExperimental links and PDFs on samples, the new cards for linked Micro and Experimental data, uploads, sending Rockd images, and the Add Rock, Measurement, Fabric and 3D Structure modals',
            build: 10020,
            commit: 'e9aecebad',
          },
        ],
      },
    ],
  },
  {
    version: '2.34.0',
    groups: [
      {
        title: 'Images',
        items: [
          {
            text: 'Project Memos on the Images page: memo images now appear on the Images page, split into Spots and Project Memos with a count for each, and Samples listed under their parent Spot',
            commit: '0c579c017',
            play: 'Images page shows Project Memos alongside Spots, with counts',
          },
          {
            text: 'Memo order: memos on the Images page sort by the order you choose',
            commit: 'd9ff1f94d',
          },
        ],
      },
      {
        title: 'Maps',
        items: [
          {
            text: 'Stacked Spots: when you tap where several Spots overlap, the picker shows each Spot over its part of the map',
            commit: 'b345e45bb',
            play: 'Picking from stacked Spots shows each Spot over its part of the map',
          },
        ],
      },
      {
        title: 'Spots & samples',
        items: [
          {
            text: 'Recent Views: opening a sample counts as viewing its parent Spot',
            commit: '71d601959',
          },
          {
            text: 'Sample filters: the IGSN and On MySESAR filters find every sample',
            commit: 'fafb89deb',
          },
          {
            text: 'Rockd: editing a Spot updates its Rockd check-in',
            commit: 'd23973e15',
            play: 'Editing a Spot updates its Rockd check-in',
          },
          {
            text: 'Rockd images: a check-in\'s photos finish sending even if you close the Rockd window partway through',
            build: 1104,
            commit: 'b212a9b11',
          },
        ],
      },
      {
        title: 'Samples',
        items: [
          {
            text: 'StraboExperimental: link a sample to your StraboExperimental experiments and view their PDFs, even offline',
            build: 1104,
            commit: 'f5eafd908',
            play: 'Link samples to StraboExperimental experiments and view their PDFs',
          },
          {
            text: 'Micro and Experimental data: linked data shows as easy-to-read cards, with PDF buttons named for their project',
            build: 1104,
            commit: 'a3cd89b23',
          },
          {
            text: 'StraboSamples page: a linked sample\'s StraboSamples page opens already signed in',
            build: 1104,
            commit: 'ba5657b57',
          },
          {
            text: 'Sample Detail: the Field tab has a back button in place of Cancel, with Save on the right',
            build: 1104,
            commit: '793dd5ffb',
          },
        ],
      },
      {
        title: 'Projects',
        items: [
          {
            text: 'Reload project: a new button in the Main Menu header replaces the project on this device with the copy on the server, after backing it up',
            build: 1104,
            commit: '64187db49',
            play: 'Reload the open project from the server from the Main Menu',
          },
          {
            text: 'Uploads: a failed upload no longer counts as done or empties a dataset\'s Spots on the server',
            build: 1104,
            commit: 'c77750a31',
          },
        ],
      },
      {
        title: 'Fixes',
        items: [
          {
            text: 'Notebook: the MORE menu stays on screen after rotating to landscape',
            build: 1104,
            commit: '214a04708',
          },
          {
            text: 'Add Rock: opening the Add Rock modal no longer crashes the app, and the Add Measurement, Add Fabric and Add 3D Structure modals open with their form ready',
            build: 1106,
            commit: 'd13e5a51b',
          },
        ],
      },
    ],
  },
  {
    version: '2.33.5',
    groups: [
      {
        title: 'Uploads',
        items: [
          {
            text: 'Safer uploads: a failed upload is no longer reported as done, and it can no longer empty a dataset\'s Spots on the server. If a dataset\'s Spots can\'t be found on the device, the upload stops with an error and leaves the server copy alone',
            commit: 'c77750a31',
            play: 'Failed uploads no longer report as done or clear a dataset\'s Spots on the server',
          },
          {
            text: 'Image uploads: an image the server didn\'t save (too large, a server error or a stalled connection) now shows an error instead of counting as uploaded, and an expired sign-in asks you to sign in again',
            commit: 'c77750a31',
          },
        ],
      },
      {
        title: 'Forms',
        items: [
          {
            text: 'Add Rock: opening the Add Rock modal no longer crashes the app, and the Add Measurement, Add Fabric and Add 3D Structure modals open with their form ready',
            commit: 'd13e5a51b',
            play: 'Fixed a crash when opening Add Rock',
          },
        ],
      },
      {
        title: 'Notebook',
        items: [
          {
            text: 'MORE menu: the More Pages menu stays on screen when you rotate the device to landscape with it open',
            commit: '214a04708',
          },
        ],
      },
    ],
  },
  {
    version: '2.33.4',
    groups: [
      {
        title: 'Samples',
        items: [
          {
            text: 'Linked samples: the IGSN button opens a sample linked to StraboSamples on its own page instead of showing "Sample not found", and asks you to upload first after linking or unlinking',
            commit: '2d2c1c139',
            play: 'Fixed "Sample not found" when opening a linked sample\'s IGSN page',
          },
          {
            text: 'Moving a link: linking a StraboSamples sample that another sample in the project already holds moves the link to the new sample, instead of leaving it stuck on "Not uploaded yet"',
            commit: '2d2c1c139',
          },
        ],
      },
    ],
  },
  {
    version: '2.33.3',
    groups: [
      {
        title: 'Stability Improvements',
        items: [
          {
            text: 'Stability Improvements. No user facing changes',
          },
        ],
      },
    ],
  },
  {
    version: '2.33.2',
    groups: [
      {
        title: 'Samples',
        items: [
          {
            text: 'Get IGSN: Get IGSN and IGSN Data open the sample on strabospot.org already signed in, instead of asking you to sign in again',
            commit: '68acb509e',
            play: 'Get IGSN opens the sample on strabospot.org already signed in',
          },
        ],
      },
    ],
  },
  {
    version: '2.33.1',
    groups: [
      {
        title: 'Fixes',
        items: [
          {
            text: 'Android launch: the app opens again on Android 11–14, where 2.33.0 closed as soon as it started',
            commit: 'aae9bbee1',
            play: 'Fixed the app closing on launch on Android 11–14',
            platforms: ['android'],
          },
          {
            text: 'Recently viewed Spots: keeps recording the Spots you open once the list is full',
            commit: 'b1ef1c451',
          },
          {
            text: 'Leftover pop-ups: a pop-up that was waiting to open when the app closed no longer reappears at the next launch',
            commit: '7d2f869f0',
          },
        ],
      },
    ],
  },
  {
    version: '2.33.0',
    groups: [
      {
        title: 'StraboSamples',
        items: [
          {
            text: 'Link to StraboSamples: link a Field sample to its StraboSamples record, comparing the two and choosing which values to keep',
            commit: '25f6b8edd',
            play: 'Link samples to StraboSamples',
          },
          {
            text: 'Linked sample details: a linked sample shows its StraboSamples data in tabs, with a button to open it online and its last-updated date',
            commit: '164cdc139',
          },
          {
            text: 'StraboMicro PDFs: linking a sample downloads its StraboMicro project PDF so the Micro tab can open it offline',
            commit: '300805b47',
          },
          {
            text: 'IGSN in the notebook: a sample\'s notebook footer has a Get IGSN button, or IGSN Data once it has one',
            commit: 'd5863a99b',
          },
        ],
      },
      {
        title: 'App updates',
        items: [
          {
            text: 'Faster fixes: app fixes can now arrive without a store update, downloading in the background and asking to restart when ready',
            commit: 'fda735cf3',
            play: 'Fixes arrive without waiting for a store update',
            platforms: ['ios', 'android'],
          },
          {
            text: 'Checks on return: the app also checks for updates when you come back to it, not only when it starts',
            commit: 'a0ccaace6',
            platforms: ['ios', 'android'],
          },
          {
            text: 'Backed up before updating: the open project is auto saved before the update prompt appears, and the prompt waits while you\'re drawing or editing a Spot on the map',
            commit: '44f9cb49d',
            platforms: ['ios', 'android'],
          },
        ],
      },
      {
        title: 'Map layers & offline maps',
        items: [
          {
            text: 'New map layers menu: each map shows a thumbnail, with its own options for a basemap or overlay switch, opacity, and centering on the map, and a custom map turns on as whichever you chose',
            commit: '3774a6e6a',
            play: 'Redesigned map layers menu with thumbnails',
          },
          {
            text: 'Offline overlays: save an overlay for offline use, not only the basemap',
            commit: 'de9ac0881',
          },
          {
            text: 'Save a whole custom map: save a custom map\'s full extent for offline use from its edit page, which also shows its offline tiles',
            commit: '90c5fec9a',
            play: 'Save overlays and whole custom maps offline',
          },
          {
            text: 'Offline map details: open a panel for each offline map showing its tiles, size, zoom levels, and location',
            commit: '128ad2f59',
          },
          {
            text: 'Preview downloads: a Preview button shows what a download covers, with a banner naming the map',
            commit: 'e5dc1e7f3',
          },
          {
            text: 'Offline viewing: downloaded custom maps can be viewed offline, even on a LAN database, and the basemap comes back after a preview',
            commit: 'c5de4cab1',
          },
        ],
      },
      {
        title: 'Drawing & map editing',
        items: [
          {
            text: 'Snap to Spots: new vertices and edits snap to the nearest vertex or edge of a nearby Spot, with an adjustable tolerance under Adding New Spots',
            commit: '108926aaa',
            play: 'Snap to Spots while drawing',
          },
          {
            text: 'Safer map edits: you\'re asked to save a map edit or interval drag before anything else can change a Spot, with Discard, Keep Editing, or Save',
            commit: '8c88ec3c1',
          },
          {
            text: 'Spot picker previews: when Spots overlap, the picker shows each one as the map draws it, with its symbol, colors and label, so you can tell them apart',
            commit: '29aedf761',
          },
        ],
      },
      {
        title: 'Notebook & forms',
        items: [
          {
            text: 'Unsaved changes prompt: leaving a notebook page with unsaved changes, by any route, asks whether to Discard, Keep Editing, or Save',
            commit: '94ddf2983',
            play: 'Never lose unsaved notebook edits',
          },
          {
            text: 'Save when changed: Save stays disabled until something on the form has changed',
            commit: 'bf8cdf355',
          },
          {
            text: 'Trace & surface features: a Trace Feature or Surface Feature section on the Overview replaces the switch, opening its form as a subpage',
            commit: '86e7b3ef7',
          },
          {
            text: 'Dismiss bar on iPhone: text fields have a Dismiss button above the keyboard to hide it',
            commit: '1eca1289a',
            platforms: ['ios'],
          },
        ],
      },
      {
        title: 'Sedimentary',
        items: [
          {
            text: 'Better sed labels: structures, diagenesis, fossils, and interpretations are labeled from the data they hold',
            commit: 'ca983bde3',
          },
        ],
      },
      {
        title: 'Backups & sync',
        items: [
          {
            text: 'Saved before sync: the open project is saved to the device before an upload or download, so recent changes can\'t be lost',
            commit: 'dfb1c6ecb',
            play: 'Project saved to the device before every sync',
          },
          {
            text: 'Manage saves: delete single saves or all of them from My Saves and Auto Saves tabs, each showing how much space it takes',
            commit: 'd54e93278',
          },
          {
            text: 'More auto saves: each project keeps its own 30 most recent auto saves, so one project no longer prunes another\'s',
            commit: 'df7a7d5be',
          },
        ],
      },
      {
        title: 'Samples & datasets',
        items: [
          {
            text: 'Samples stay with their Spot: moving a Spot moves its samples too, and a new sample is filed in its parent\'s dataset',
            commit: '0cfcfb562',
          },
        ],
      },
      {
        title: 'Fixes',
        items: [
          {
            text: 'Selecting Spots: pressing a point inside a polygon selects the point instead of asking which Spot you meant; the picker only opens when Spots truly overlap',
            commit: 'cbd9712bc',
            play: 'Smarter Spot selection on the map',
          },
          {
            text: 'Failed image uploads: an upload with failed images ends on "Uploaded With Errors!" saying how many failed, instead of "All Uploaded!"',
            commit: '9779857ed',
          },
          {
            text: 'Missing images: an image that\'s missing can be deleted from the memo or sample that holds it',
            commit: '5eccfe586',
          },
          {
            text: 'Memos keep their place: adding Spots to a memo or deleting one of its images no longer moves it to the end of the memo list',
            commit: 'ba35f7cde',
          },
          {
            text: 'Memo button: on a large screen, the memo button for a Spot with no memos opens the Memos page instead of a blank new-memo form',
            commit: 'adda2d2b7',
          },
          {
            text: 'Pressing Spots: on Android, a press picks Spots as precisely as on iOS, and a point Spot is picked only when the point itself is pressed',
            commit: 'fa3ec0dbf',
          },
          {
            text: 'No zooming out while editing: on iOS, a pinch while editing a Spot no longer zooms the map out',
            commit: '16f4c7253',
            platforms: ['ios'],
          },
          {
            text: 'Tag colors: Spots on the map change color as soon as a tag is edited or a Spot is added to one',
            commit: '5554bde08',
          },
          {
            text: 'Fewer crashes: a Spot with no name no longer crashes the Images page, and an Other Feature whose type isn\'t text no longer crashes its list',
            commit: 'df869a35e',
          },
        ],
      },
    ],
  },
];

export default RELEASE_NOTES;
