// Outcome of the project save the web listener middleware sends to the server, for callers that can't
// use its toasts — a modal is painted over the toast layer, so toasts shown from one are never visible.
// WAITING is for a save that goes up once the user's unsaved changes elsewhere are saved or discarded.
export const PROJECT_SAVE_STATUS = {
  SAVING: 'saving',
  WAITING: 'waiting',
  SAVED: 'saved',
  ERROR: 'error',
};

// Where a project synced before stands once the server no longer has it (connections.missingProjectStatus): waiting
// for the user's choice, kept on this device only so nothing syncs it, or to be uploaded again by the next sync, whole
// if the server still hasn't got it and as before if it has
export const MISSING_PROJECT_STATUS = {
  MISSING: 'missing',
  KEPT_ON_DEVICE: 'keptOnDevice',
  UPLOAD_AGAIN: 'uploadAgain',
};

// How a sync ended (useSync's syncProject and syncProjectNow): ran to its end; didn't start, as another sync the user
// asked for, or auto sync, was running; stopped before sending anything by a dataset in conflict whole, in a sync the
// user asked for; stopped by a project the server no longer has, or one kept on this device only; left off once
// another project was opened, as what it checked belongs to the old one; or didn't start, or stopped
// before bringing something in, as something open has unsaved changes
export const SYNC_STATUS = {
  DONE: 'done',
  BUSY: 'busy',
  CONFLICTS: 'conflicts',
  MISSING_ON_SERVER: 'missingOnServer',
  KEPT_ON_DEVICE: 'keptOnDevice',
  PROJECT_CHANGED: 'projectChanged',
  UNSAVED_EDITS: 'unsavedEdits',
};

// The steps of a sync, each said to be done (syncProject's onStepDone) as it ends: sending changes, uploading images,
// bringing in changes
export const SYNC_STEP = {
  SEND: 'send',
  IMAGES: 'images',
  BRING_IN: 'bringIn',
};

// Which way a row of a sync's or a download's summary went
export const TRANSFER_DIRECTION = {RECEIVED: 'received', SENT: 'sent'};

// The steps of a project download, each said to be done (finishedProjectDownloadStep) as it ends: getting the project,
// then its datasets and Spots
export const DOWNLOAD_STEP = {
  PROJECT: 'project',
  DATASETS: 'datasets',
};
