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
  conflictedDatasetIds: [],
  isManualSyncRequested: false,
  lastSyncedDatasetTimestamps: {},
  lastSyncedProjectTimestamp: null,
  nextAutoSaveTime: null,
  nextAutoSyncTime: null,
  pendingUploadDatasetIds: [],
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
    addPendingDatasetId(state, action) {
      // Compare as strings: ids are queued from Object.keys (strings) but removed via dataset.id
      // (a number), so a strict-equality dedup/remove would mismatch and never clear the entry.
      if (!state.pendingUploadDatasetIds.some(id => String(id) === String(action.payload))) {
        state.pendingUploadDatasetIds.push(action.payload);
      }
    },
    setAutoSaving(state, action) {
      state.isAutoSaving = action.payload;
    },
    setAutoSyncing(state, action) {
      state.isAutoSyncing = action.payload;
    },
    clearAllPendingDatasetIds(state) {
      state.pendingUploadDatasetIds = [];
    },
    addConflictedDatasetId(state, action) {
      if (!state.conflictedDatasetIds.some(id => String(id) === String(action.payload))) {
        state.conflictedDatasetIds.push(action.payload);
      }
    },
    clearConflictedDatasetId(state, action) {
      // String-coerce: ids may be queued as strings (Object.keys) or numbers (dataset.id).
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
    resetSyncState(state) {
      state.conflictedDatasetIds = [];
      state.isLocalSaveNeeded = false;
      state.isPendingImagesChanges = false;
      state.isProjectSyncNeeded = false;
      state.lastSyncedDatasetTimestamps = {};
      state.lastSyncedProjectTimestamp = null;
      state.pendingUploadDatasetIds = [];
      state.uncheckedDatasetTimestamps = {};
    },
    setConflictedDatasetIds(state, action) {
      state.conflictedDatasetIds = action.payload;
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
    removePendingDatasetId(state, action) {
      // String-coerce: ids are queued from Object.keys (strings) but removed via dataset.id (number).
      state.pendingUploadDatasetIds = state.pendingUploadDatasetIds.filter(
        id => String(id) !== String(action.payload),
      );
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
    updatedProjectTransferProgress(state, action) {
      state.projectTransferProgress = action.payload;
    },
  },
});

export const {
  addConflictedDatasetId,
  addPendingDatasetId,
  clearAllPendingDatasetIds,
  clearConflictedDatasetId,
  clearLocalSaveNeeded,
  clearProfileUploadNeeded,
  clearProjectSyncNeeded,
  openedProjectFromDevice,
  removePendingDatasetId,
  resetSyncState,
  setAutoSaving,
  setAutoSyncing,
  setBackupFrequency,
  setConflictedDatasetIds,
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
  updatedProjectTransferProgress,
} = connectionsSlice.actions;

export default connectionsSlice.reducer;
