import {createSlice} from '@reduxjs/toolkit';

import {MISSING_PROJECT_STATUS} from './connections.constants';
import {getNewUUID, isSameId} from '../../shared/helpers';

const initialConnectionsState = {
  backupFrequency: {
    save: 60,
    sync: 0,
  },
  // Datasets deleted here that changed on the server since, each as the server lists it. Their deletes aren't sent
  // until the user chooses.
  conflictedDatasetDeletes: [],
  // Datasets in conflict whole: gone from the server and not safe to delete here without asking, so the user uploads
  // them again or deletes them here too
  conflictedDatasetIds: [],
  // Datasets renamed differently on this device and on the server, each with the server's name. This device keeps its
  // own, and the server's goes up in its place, until the user chooses. [{datasetId, serverName}]
  conflictedDatasetNames: [],
  // Parts of the project changed differently on this device and on the server, found by merging the project, each with
  // its type and what it is (key, id, templateKey) and its base, device and server values. This device keeps its own
  // value, and the server's goes up in its place, until the user chooses.
  conflictedProjectParts: [],
  // Spots changed on both sides, found by merging their dataset Spot by Spot, each with the dataset it is in and the
  // server's copy as the merge found it (null once deleted there), so either can be kept without the server. Kept
  // until the user chooses, or a later merge of the dataset finds them otherwise.
  conflictedSpots: [],
  databaseEndpoint: {
    endpoint: '',
    isSelected: false,
    isVerified: false,
  },
  // Identifies this install to the server (the X-Strabo-Device header). Persisted and never reset, so it outlives
  // signing out; the one minted here only sticks on an install's first launch, since rehydration replaces it after.
  deviceId: getNewUUID(),
  // The version of image files on this device, by image id, for those whose Spot may not say it: redrawn or downloaded
  // here, or behind a Spot a sync brought. 0 is a file to throw away for the server's. See imageFileVersions.helpers.
  // Never reset, as the files outlive a project and signing out.
  imageFileVersions: {},
  // The images a sync is sending, while it sends them: how many went up and failed of the total, and how much of the
  // whole batch's bytes have gone up, as a whole percent. Null when none are going up.
  imageUploadProgress: null,
  // What the server has that this device hasn't brought in, as a check between syncs last found it (getIncomingChanges),
  // or null. Cleared by each sync that runs to its end, which brings it in.
  incomingChanges: null,
  isAutoSaving: false,
  isAutoSyncing: false,
  isForceOffline: false,
  // Spots a sync merged or brought in can have images not on this device yet. Kept until they have been looked for, as
  // the sync can stop before that, for unsaved changes or a lost connection, or images can be waiting for Wi-Fi.
  isImageDownloadNeeded: false,
  isLocalSaveNeeded: false,
  isManualSyncRequested: false,
  isOnline: {},
  isPendingImagesChanges: false,
  isProfileUploadNeeded: false,
  isProjectSyncNeeded: false,
  // A sync the user started waits for their unsaved changes, and auto sync runs it once they are saved or discarded
  isSyncAfterEditsRequested: false,
  isTransferringImages: false,
  isWifiOnlyForImages: true,
  // The name each dataset had the last time this device and the server agreed on it, by id, which tells which side
  // renamed it. One opened from the device, or synced before this was kept, has none.
  lastSyncedDatasetNames: {},
  lastSyncedDatasetTimestamps: {},
  // The project as it stood the last time this device and the server agreed on it, the base its merge tells who changed
  // what by. Null with no sync to go by: never synced, opened from the device, or from before this was kept.
  lastSyncedProject: null,
  lastSyncedProjectTimestamp: null,
  // A project synced before that the server no longer has, deleted there or lost: a MISSING_PROJECT_STATUS, or null.
  // Nothing syncs it until the user chooses to upload it again or keep it on this device only. A project never synced
  // isn't missing, just not up yet.
  missingProjectStatus: null,
  nextAutoSaveTime: null,
  nextAutoSyncTime: null,
  projectSaveStatus: null,
  // When Spots were last uploaded, so views showing what the server has can check again
  spotsUploadedTimestamp: null,
  // Datasets opened from the device and not yet checked against the server: id → modified_timestamp when opened
  uncheckedDatasetTimestamps: {},
};

const connectionsSlice = createSlice({
  name: 'connections',
  initialState: initialConnectionsState,
  reducers: {
    // Left as it is until a sync checks the server again, as what it was synced with is still needed if it is there
    choseUploadProjectAgain(state) {
      state.isProjectSyncNeeded = true;
      state.missingProjectStatus = MISSING_PROJECT_STATUS.UPLOAD_AGAIN;
    },
    clearConflictedDatasetId(state, action) {
      // String-coerce: ids arrive as strings (from the server check) or numbers (dataset.id).
      state.conflictedDatasetIds = state.conflictedDatasetIds.filter(
        id => String(id) !== String(action.payload),
      );
    },
    clearLocalSaveNeeded(state) {
      state.isLocalSaveNeeded = false;
    },
    clearProfileUploadNeeded(state) {
      state.isProfileUploadNeeded = false;
    },
    clearProjectSyncNeeded(state) {
      state.isProjectSyncNeeded = false;
    },
    // Images done going up, however it ended
    endedImageUpload(state) {
      state.imageUploadProgress = null;
    },
    // An image went up (true) or failed (false)
    finishedImageUpload(state, action) {
      if (state.imageUploadProgress) state.imageUploadProgress[action.payload ? 'success' : 'failed'] += 1;
    },
    keptMissingProjectOnDevice(state) {
      state.missingProjectStatus = MISSING_PROJECT_STATUS.KEPT_ON_DEVICE;
    },
    // A save keeps no sync state, and one opened may be among several looked through before one is picked, so nothing
    // syncs until the user turns auto sync back on. Then the datasets (id → modified_timestamp, the payload) are
    // checked against the server's before either replaces the other, and the project is merged with the server's and
    // pushed.
    openedProjectFromDevice(state, action) {
      connectionsSlice.caseReducers.resetSyncState(state);
      state.backupFrequency.sync = 0;
      state.isProjectSyncNeeded = true;
      state.uncheckedDatasetTimestamps = action.payload;
    },
    // A sync found the server doesn't have the project, never synced or uploaded again by the user's choice, so it
    // goes up whole. With no sync to go by, everything here counts as never uploaded, including datasets opened from
    // the device, which would otherwise count as unchanged. The project slice drops its Spot deletes and moves with it,
    // as a project sent whole has none to send.
    preparedWholeProjectUpload(state) {
      state.conflictedDatasetDeletes = [];
      state.conflictedDatasetNames = [];
      state.conflictedProjectParts = [];
      state.isProjectSyncNeeded = true;
      state.lastSyncedDatasetNames = {};
      state.lastSyncedDatasetTimestamps = {};
      state.lastSyncedProject = null;
      state.lastSyncedProjectTimestamp = null;
      state.missingProjectStatus = null;
      state.uncheckedDatasetTimestamps = {};
    },
    // The user chose which copy of these Spots to keep
    removedConflictedSpots(state, action) {
      state.conflictedSpots = state.conflictedSpots.filter(
        conflict => !action.payload.some(spotId => String(spotId) === String(conflict.spotId)));
    },
    // Sync Now, or a choice that changed only this device: auto sync runs a sync at once, with auto sync off as well
    requestedSyncNow: {
      prepare: () => ({payload: Date.now()}),
      reducer(state, action) {
        state.isManualSyncRequested = true;
        state.nextAutoSyncTime = action.payload;
      },
    },
    resetSyncState(state) {
      state.conflictedDatasetDeletes = [];
      state.conflictedDatasetIds = [];
      state.conflictedDatasetNames = [];
      state.conflictedProjectParts = [];
      state.conflictedSpots = [];
      state.incomingChanges = null;
      state.isImageDownloadNeeded = false;
      state.isLocalSaveNeeded = false;
      state.isPendingImagesChanges = false;
      state.isProjectSyncNeeded = false;
      state.isSyncAfterEditsRequested = false;
      state.lastSyncedDatasetNames = {};
      state.lastSyncedDatasetTimestamps = {};
      state.lastSyncedProject = null;
      state.lastSyncedProjectTimestamp = null;
      state.missingProjectStatus = null;
      state.uncheckedDatasetTimestamps = {};
    },
    // The user chose whether a dataset stays deleted
    resolvedDatasetDelete(state, action) {
      state.conflictedDatasetDeletes = state.conflictedDatasetDeletes.filter(({id}) => !isSameId(id, action.payload));
    },
    // The user chose which name to keep for a dataset
    resolvedDatasetName(state, action) {
      state.conflictedDatasetNames = state.conflictedDatasetNames.filter(
        conflict => !isSameId(conflict.datasetId, action.payload));
    },
    setAutoSaving(state, action) {
      state.isAutoSaving = action.payload;
    },
    setAutoSyncing(state, action) {
      state.isAutoSyncing = action.payload;
    },
    setBackupFrequency(state, action) {
      state.backupFrequency = action.payload;
    },
    setConflictedDatasetDeletes(state, action) {
      state.conflictedDatasetDeletes = action.payload;
    },
    setConflictedDatasetIds(state, action) {
      state.conflictedDatasetIds = action.payload;
    },
    setConflictedProjectParts(state, action) {
      state.conflictedProjectParts = action.payload;
    },
    // What a merge of the dataset found in conflict, in place of what an earlier one did: its Spots, [{serverSpot,
    // spotId}], and the server's name for it when that is, too
    setDatasetConflicts(state, action) {
      const {conflicts, datasetId, serverName} = action.payload;
      state.conflictedDatasetNames = [
        ...state.conflictedDatasetNames.filter(conflict => !isSameId(conflict.datasetId, datasetId)),
        ...(serverName === undefined ? [] : [{datasetId: datasetId, serverName: serverName}]),
      ];
      state.conflictedSpots = [
        ...state.conflictedSpots.filter(conflict => !isSameId(conflict.datasetId, datasetId)),
        ...conflicts.map(conflict => ({...conflict, datasetId: datasetId})),
      ];
    },
    setCustomDatabaseUrl(state, action) {
      state.databaseEndpoint.endpoint = action.payload;
    },
    setDatabaseIsSelected(state, action) {
      state.databaseEndpoint.isSelected = action.payload;
    },
    setDatabaseVerify(state, action) {
      state.databaseEndpoint.isVerified = action.payload;
    },
    setForceOffline(state, action) {
      state.isForceOffline = action.payload;
    },
    setImageDownloadNeeded(state, action) {
      state.isImageDownloadNeeded = action.payload;
    },
    setIncomingChanges(state, action) {
      state.incomingChanges = action.payload;
    },
    // This device and the server now have the same of these datasets, each given as the server has it: its timestamp and
    // name are the base a sync goes by. The bases of datasets not given stay.
    setLastSyncedDatasets(state, action) {
      action.payload.forEach(({id, modified_timestamp, name}) => {
        state.lastSyncedDatasetTimestamps[id] = modified_timestamp;
        if (name !== undefined) state.lastSyncedDatasetNames[id] = name;
        delete state.uncheckedDatasetTimestamps[id];
      });
    },
    // This device and the server now have the same project, the payload: kept whole as the base, with its timestamp
    setLastSyncedProject(state, action) {
      state.lastSyncedProject = action.payload;
      state.lastSyncedProjectTimestamp = action.payload.modified_timestamp;
    },
    setLocalSaveNeeded(state) {
      state.isLocalSaveNeeded = true;
    },
    setManualSyncRequested(state, action) {
      state.isManualSyncRequested = action.payload;
    },
    setNextAutoSaveTime(state, action) {
      state.nextAutoSaveTime = action.payload;
    },
    setNextAutoSyncTime(state, action) {
      state.nextAutoSyncTime = action.payload;
    },
    setOnlineStatus(state, action) {
      state.isOnline = action.payload;
    },
    setPendingImagesChanges(state, action) {
      state.isPendingImagesChanges = action.payload;
    },
    setProfileUploadNeeded(state) {
      state.isProfileUploadNeeded = true;
    },
    // Gone from the server, the project has no server copy to compare a dataset or Spot with, so their conflicts go
    // too. Kept, one could only be resolved by putting part of the project back without the user choosing to.
    setProjectMissingOnServer(state, action) {
      state.missingProjectStatus = action.payload ? MISSING_PROJECT_STATUS.MISSING : null;
      if (!action.payload) return;
      state.conflictedDatasetDeletes = [];
      state.conflictedDatasetIds = [];
      state.conflictedDatasetNames = [];
      state.conflictedProjectParts = [];
      state.conflictedSpots = [];
    },
    setProjectSaveStatus(state, action) {
      state.projectSaveStatus = action.payload;
    },
    setProjectSyncNeeded(state) {
      state.isProjectSyncNeeded = true;
    },
    setSpotsUploadedTimestamp(state, action) {
      state.spotsUploadedTimestamp = action.payload;
    },
    setTransferringImages(state, action) {
      state.isTransferringImages = action.payload;
    },
    setSyncAfterEditsRequested(state, action) {
      state.isSyncAfterEditsRequested = action.payload;
    },
    setWifiOnlyForImages(state, action) {
      state.isWifiOnlyForImages = action.payload;
    },
    // How many images are about to go up
    startedImageUpload(state, action) {
      state.imageUploadProgress = {failed: 0, percent: 0, success: 0, total: action.payload};
    },
    // Image id → the version of its file here, or null to drop the record
    updatedImageFileVersions(state, action) {
      Object.entries(action.payload).forEach(([imageId, version]) => {
        if (version === null) delete state.imageFileVersions[imageId];
        else state.imageFileVersions[imageId] = version;
      });
    },
    updatedImageUploadPercent(state, action) {
      if (state.imageUploadProgress) state.imageUploadProgress.percent = action.payload;
    },
  },
});

export const {
  choseUploadProjectAgain,
  clearConflictedDatasetId,
  clearLocalSaveNeeded,
  clearProfileUploadNeeded,
  clearProjectSyncNeeded,
  endedImageUpload,
  finishedImageUpload,
  keptMissingProjectOnDevice,
  openedProjectFromDevice,
  preparedWholeProjectUpload,
  removedConflictedSpots,
  requestedSyncNow,
  resetSyncState,
  resolvedDatasetDelete,
  resolvedDatasetName,
  setAutoSaving,
  setAutoSyncing,
  setBackupFrequency,
  setConflictedDatasetDeletes,
  setConflictedDatasetIds,
  setConflictedProjectParts,
  setDatasetConflicts,
  setCustomDatabaseUrl,
  setDatabaseIsSelected,
  setDatabaseVerify,
  setForceOffline,
  setImageDownloadNeeded,
  setIncomingChanges,
  setLastSyncedDatasets,
  setLastSyncedProject,
  setLocalSaveNeeded,
  setManualSyncRequested,
  setNextAutoSaveTime,
  setNextAutoSyncTime,
  setOnlineStatus,
  setPendingImagesChanges,
  setProfileUploadNeeded,
  setProjectMissingOnServer,
  setProjectSaveStatus,
  setProjectSyncNeeded,
  setSpotsUploadedTimestamp,
  setSyncAfterEditsRequested,
  setTransferringImages,
  setWifiOnlyForImages,
  startedImageUpload,
  updatedImageFileVersions,
  updatedImageUploadPercent,
} = connectionsSlice.actions;

export default connectionsSlice.reducer;
