import {createSlice} from '@reduxjs/toolkit';

import {getNewUUID} from '../../shared/helpers';

const initialConnectionsState = {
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
  isAutoSaving: false,
  isAutoSyncing: false,
  isForceOffline: false,
  isLocalSaveNeeded: false,
  isOnline: {},
  isPendingImagesChanges: false,
  isProjectSyncNeeded: false,
  isProfileUploadNeeded: false,
  isTransferringImages: false,
  backupFrequency: {
    save: 60,
    sync: 0,
  },
  isWifiOnlyForImages: true,
  // Datasets that can only be kept whole, one side or the other: deleted on the server, renamed there while changed
  // here, or opened from the device with no sync to go by
  conflictedDatasetIds: [],
  // Spots changed on both sides, found by merging their dataset Spot by Spot, each with the dataset it is in and the
  // server's copy as the merge found it (null once deleted there), so either can be kept without the server. Kept
  // until the user chooses, or a later merge of the dataset finds them otherwise.
  conflictedSpots: [],
  isManualSyncRequested: false,
  lastSyncedDatasetTimestamps: {},
  lastSyncedProjectTimestamp: null,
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
    setAutoSaving(state, action) {
      state.isAutoSaving = action.payload;
    },
    setAutoSyncing(state, action) {
      state.isAutoSyncing = action.payload;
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
    clearProjectSyncNeeded(state) {
      state.isProjectSyncNeeded = false;
    },
    // A save keeps no sync state, and one opened may be among several looked through before one is picked, so nothing
    // syncs until the user turns auto sync back on. Then the datasets (id → modified_timestamp, the payload) are
    // checked against the server's before either replaces the other, and the project is pushed for the server to merge.
    openedProjectFromDevice(state, action) {
      connectionsSlice.caseReducers.resetSyncState(state);
      state.backupFrequency.sync = 0;
      state.isProjectSyncNeeded = true;
      state.uncheckedDatasetTimestamps = action.payload;
    },
    // The user chose which copy of these Spots to keep
    removedConflictedSpots(state, action) {
      state.conflictedSpots = state.conflictedSpots.filter(
        conflict => !action.payload.some(spotId => String(spotId) === String(conflict.spotId)));
    },
    resetSyncState(state) {
      state.conflictedDatasetIds = [];
      state.conflictedSpots = [];
      state.isLocalSaveNeeded = false;
      state.isPendingImagesChanges = false;
      state.isProjectSyncNeeded = false;
      state.lastSyncedDatasetTimestamps = {};
      state.lastSyncedProjectTimestamp = null;
      state.uncheckedDatasetTimestamps = {};
    },
    setConflictedDatasetIds(state, action) {
      state.conflictedDatasetIds = action.payload;
    },
    // What a merge of the dataset found in conflict, in place of what an earlier one did: [{serverSpot, spotId}]
    setConflictedSpotsOfDataset(state, action) {
      const {conflicts, datasetId} = action.payload;
      state.conflictedSpots = [
        ...state.conflictedSpots.filter(conflict => String(conflict.datasetId) !== String(datasetId)),
        ...conflicts.map(conflict => ({...conflict, datasetId: datasetId})),
      ];
    },
    setLastSyncedDatasetTimestamp(state, action) {
      const {id, timestamp} = action.payload;
      state.lastSyncedDatasetTimestamps[id] = timestamp;
      delete state.uncheckedDatasetTimestamps[id];
    },
    setLastSyncedDatasetTimestamps(state, action) {
      // Merge, not replace, so a partial update keeps the bases of datasets not in the payload.
      state.lastSyncedDatasetTimestamps = {
        ...state.lastSyncedDatasetTimestamps,
        ...action.payload,
      };
      Object.keys(action.payload).forEach(id => delete state.uncheckedDatasetTimestamps[id]);
    },
    setLastSyncedProjectTimestamp(state, action) {
      state.lastSyncedProjectTimestamp = action.payload;
    },
    setManualSyncRequested(state, action) {
      state.isManualSyncRequested = action.payload;
    },
    clearProfileUploadNeeded(state) {
      state.isProfileUploadNeeded = false;
    },
    setBackupFrequency(state, action) {
      state.backupFrequency = action.payload;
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
    setPendingImagesChanges(state, action) {
      state.isPendingImagesChanges = action.payload;
    },
    setLocalSaveNeeded(state) {
      state.isLocalSaveNeeded = true;
    },
    setProfileUploadNeeded(state) {
      state.isProfileUploadNeeded = true;
    },
    setProjectSaveStatus(state, action) {
      state.projectSaveStatus = action.payload;
    },
    setSpotsUploadedTimestamp(state, action) {
      state.spotsUploadedTimestamp = action.payload;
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
    setProjectSyncNeeded(state) {
      state.isProjectSyncNeeded = true;
    },
    setTransferringImages(state, action) {
      state.isTransferringImages = action.payload;
    },
    setWifiOnlyForImages(state, action) {
      state.isWifiOnlyForImages = action.payload;
    },
    // Image id → the version of its file here, or null to drop the record
    updatedImageFileVersions(state, action) {
      Object.entries(action.payload).forEach(([imageId, version]) => {
        if (version === null) delete state.imageFileVersions[imageId];
        else state.imageFileVersions[imageId] = version;
      });
    },
    updatedProjectTransferProgress(state, action) {
      state.projectTransferProgress = action.payload;
    },
  },
});

export const {
  clearConflictedDatasetId,
  clearLocalSaveNeeded,
  clearProfileUploadNeeded,
  clearProjectSyncNeeded,
  openedProjectFromDevice,
  removedConflictedSpots,
  resetSyncState,
  setAutoSaving,
  setAutoSyncing,
  setBackupFrequency,
  setConflictedDatasetIds,
  setConflictedSpotsOfDataset,
  setCustomDatabaseUrl,
  setDatabaseIsSelected,
  setDatabaseVerify,
  setForceOffline,
  setLastSyncedDatasetTimestamp,
  setLastSyncedDatasetTimestamps,
  setLastSyncedProjectTimestamp,
  setLocalSaveNeeded,
  setManualSyncRequested,
  setNextAutoSaveTime,
  setNextAutoSyncTime,
  setOnlineStatus,
  setProfileUploadNeeded,
  setProjectSaveStatus,
  setPendingImagesChanges,
  setProjectSyncNeeded,
  setSpotsUploadedTimestamp,
  setTransferringImages,
  setWifiOnlyForImages,
  updatedImageFileVersions,
  updatedProjectTransferProgress,
} = connectionsSlice.actions;

export default connectionsSlice.reducer;
