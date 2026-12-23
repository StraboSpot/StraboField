import {Platform} from 'react-native';

import {createSlice} from '@reduxjs/toolkit';

const initialHomeState = {
  statusMessages: [],
  geolocationTimeout: 120000,
  imageProgress: {
    imagesDownloadedCount: 0,
    neededImageIds: 0,
  },
  // Drives the ProgressBar in StatusModal while a project's offline maps are unzipped and moved into place.
  // progress is 0-1; a non-empty label means an import phase is active and the bar should be shown.
  mapImportProgress: {
    progress: 0,
    label: '',
  },
  loading: {
    modal: false,
    home: false,
  },
  messageModal: {isVisible: false, message: '', title: ''},
  modalValues: {},
  activeModal: null,
  // The next modal to show once the current one has finished dismissing (iOS two-phase switch). See setActiveModal.
  pendingModal: null,
  hiddenWarnings: {},
  isBackupModalVisible: false,
  isStatusMessagesModalVisible: false,
  // Whether the status modal was opened for a project load, which also offers that project's dataset preferences
  isProjectLoadStatus: false,
  // A project download the status modal shows as a checklist of its steps, then what it brought in, or null
  projectDownload: null,
  isProgressModalVisible: false,
  isProjectLoadSelectionModalVisible: false,
  isSyncConflictModalVisible: false,
  isSessionExpiredModalVisible: false,
  isOfflineMapModalVisible: false,
  // A custom map to save whole rather than the area on screen, or null
  offlineMapToSaveId: null,
  isImageModalVisible: false,
  isMainMenuPanelVisible: false,
  isUploadModalVisible: false,
  isUploadProgressModalVisible: false,
  shortcutSwitchPosition: {
    all: false,
    tag: false,
    geologic_units: false,
    measurement: false,
    sample: false,
    note: false,
    photo: false,
    sketch: false,
  },
  statusMessageModalTitle: '',
  // What is open with changes not yet saved, by the ids useUnsavedEdit gives them. Every sync waits for them.
  unsavedEditIds: [],
};

// createSlice combines reducers, actions, and constants
const homeSlice = createSlice({
  name: 'home',
  initialState: initialHomeState,
  reducers: {
    // The project download reducers do nothing when no download is shown, such as one that fails before its modal opens
    addedProjectDownloadWarning(state, action) {
      state.projectDownload?.warnings.push(action.payload);
    },
    addedStatusMessage(state, action) {
      state.statusMessages.push(action.payload);
    },
    clearedStatusMessages(state) {
      state.statusMessages = [];
    },
    // Only hide. The modal stays mounted through its fade-out, and clearing the text here blanks the header and
    // body for the ~270ms the animation runs. openedMessageModal always sets all three fields, so leaving the old
    // text in place can't leak to the next caller.
    closedMessageModal(state) {
      state.messageModal.isVisible = false;
    },
    failedProjectDownload(state, action) {
      if (state.projectDownload) state.projectDownload.errorMessage = action.payload;
    },
    finishedProjectDownload(state, action) {
      if (state.projectDownload) state.projectDownload.result = action.payload;
    },
    finishedProjectDownloadDataset(state, action) {
      state.projectDownload?.doneDatasetIds.push(action.payload);
    },
    finishedProjectDownloadStep(state, action) {
      state.projectDownload?.doneStepKeys.push(action.payload);
    },
    openedMessageModal(state, action) {
      const {message, title} = action.payload;
      state.messageModal = {isVisible: true, message, title};
    },
    openedOfflineMapsModalForMap(state, action) {
      state.isOfflineMapModalVisible = true;
      state.offlineMapToSaveId = action.payload;
    },
    // A project load is under way from the moment its status modal opens. A download passes {isDownload: true}.
    openedProjectLoadStatusModal(state, action) {
      state.isStatusMessagesModalVisible = true;
      state.isProjectLoadStatus = true;
      state.loading.modal = true;
      state.projectDownload = action.payload?.isDownload
        ? {datasets: [], doneDatasetIds: [], doneStepKeys: [], errorMessage: '', isWaitingForSync: false, result: null,
          warnings: []}
        : null;
    },
    removedLastStatusMessage(state) {
      state.statusMessages = state.statusMessages.slice(0, -1);
    },
    resetMapImportProgress(state) {
      state.mapImportProgress = {progress: 0, label: ''};
    },
    resetHiddenWarnings(state) {
      state.hiddenWarnings = {};
    },
    resetHomeState() {
      return initialHomeState;
    },
    setIsBackupModalVisible(state, action) {
      state.isBackupModalVisible = action.payload;
    },
    setIsWarningHidden(state, action) {
      const {key, isHidden} = action.payload;
      state.hiddenWarnings[key] = isHidden;
    },
    setGeolocationTimeout(state, action) {
      state.geolocationTimeout = action.payload;
    },
    setIsMainMenuPanelVisible(state, action) {
      state.isMainMenuPanelVisible = action.payload;
    },
    setIsOfflineMapsModalVisible(state, action) {
      state.isOfflineMapModalVisible = action.payload;
      // A map picked to save is for that one opening
      if (!action.payload) state.offlineMapToSaveId = null;
    },
    setIsProgressModalVisible(state, action) {
      state.isProgressModalVisible = action.payload;
    },
    setIsProjectDownloadWaitingForSync(state, action) {
      if (state.projectDownload) state.projectDownload.isWaitingForSync = action.payload;
    },
    // The datasets ({id, name}) a download gets the Spots of, in the order it gets them
    setProjectDownloadDatasets(state, action) {
      if (state.projectDownload) state.projectDownload.datasets = action.payload;
    },
    setIsProjectLoadSelectionModalVisible(state, action) {
      state.isProjectLoadSelectionModalVisible = action.payload;
    },
    setIsSessionExpiredModalVisible(state, action) {
      state.isSessionExpiredModalVisible = action.payload;
    },
    // Any other opening is not a project load. Closing leaves it, so the modal doesn't change as it fades out.
    setIsStatusMessagesModalVisible(state, action) {
      if (action.payload) {
        state.isProjectLoadStatus = false;
        state.projectDownload = null;
      }
      state.isStatusMessagesModalVisible = action.payload;
    },
    setIsSyncConflictModalVisible(state, action) {
      state.isSyncConflictModalVisible = action.payload;
    },
    setIsUploadModalVisible(state, action) {
      state.isUploadModalVisible = action.payload;
    },
    setMapImportProgress(state, action) {
      state.mapImportProgress = {...state.mapImportProgress, ...action.payload};
    },
    setLoadingStatus(state, action) {
      const {bool, view} = action.payload;
      state.loading[view] = bool;
    },
    setModalValues(state, action) {
      state.modalValues = action.payload;
    },
    // iOS presents every RN <Modal> as a native UIViewController transition. Swapping one modal for another in a
    // single commit runs a present and a dismiss concurrently, which trips UIViewControllerHierarchyInconsistency
    // (a fatal crash, Sentry STRABOSPOT-2-6JN) or silently drops the incoming modal. Two-phase it on iOS: dismiss the
    // current modal now and stash the next key in pendingModal, then let applyPendingModal show it once the dismiss
    // transition has finished (driven centrally in ModalsContainer, with ModalWrapper's onDismiss as a fast path).
    // Other platforms have no such race, so they swap directly.
    setActiveModal(state, action) {
      const next = action.payload.modal;
      if (Platform.OS === 'ios' && next && state.activeModal && next !== state.activeModal) {
        state.pendingModal = next;
        state.activeModal = null;
      }
      else {
        state.pendingModal = null;
        state.activeModal = next;
      }
    },
    // Show the modal queued by a two-phase switch, once the outgoing modal has dismissed. A no-op when nothing is
    // queued, so it is safe to fire from both the transition timer and onDismiss.
    applyPendingModal(state) {
      if (state.pendingModal == null) return;
      state.activeModal = state.pendingModal;
      state.pendingModal = null;
    },
    setShortcutSwitchPositions(state, action) {
      // A payload carrying a value sets the switch to it; one without still toggles, so a caller that
      // wants everything off does not have to know which switches are currently on
      const {switchName, value} = action.payload;
      const nextValue = value ?? !state.shortcutSwitchPosition[switchName];
      state.shortcutSwitchPosition[switchName] = nextValue;
      if (switchName === 'all') {
        Object.keys(state.shortcutSwitchPosition).forEach(
          key => (state.shortcutSwitchPosition[key] = state.shortcutSwitchPosition.all));
      }
      else state.shortcutSwitchPosition.all = false;
    },
    setStatusMessageModalTitle(state, action) {
      state.statusMessageModalTitle = action.payload;
    },
    setUnsavedEdit(state, action) {
      const {id, isUnsaved} = action.payload;
      state.unsavedEditIds = state.unsavedEditIds.filter(editId => editId !== id);
      if (isUnsaved) state.unsavedEditIds.push(id);
    },
  },
});

export const {
  addedProjectDownloadWarning,
  addedStatusMessage,
  applyPendingModal,
  clearedStatusMessages,
  closedMessageModal,
  failedProjectDownload,
  finishedProjectDownload,
  finishedProjectDownloadDataset,
  finishedProjectDownloadStep,
  openedMessageModal,
  openedOfflineMapsModalForMap,
  openedProjectLoadStatusModal,
  removedLastStatusMessage,
  resetHiddenWarnings,
  resetHomeState,
  resetMapImportProgress,
  setIsBackupModalVisible,
  setGeolocationTimeout,
  setIsMainMenuPanelVisible,
  setIsOfflineMapsModalVisible,
  setIsProgressModalVisible,
  setIsProjectDownloadWaitingForSync,
  setIsProjectLoadSelectionModalVisible,
  setProjectDownloadDatasets,
  setIsSessionExpiredModalVisible,
  setIsStatusMessagesModalVisible,
  setIsSyncConflictModalVisible,
  setIsUploadModalVisible,
  setIsWarningHidden,
  setIsWarningMessagesModalVisible,
  setLoadingStatus,
  setMapImportProgress,
  setModalValues,
  setActiveModal,
  setShortcutSwitchPositions,
  setStatusMessageModalTitle,
  setUnsavedEdit,
} = homeSlice.actions;

export default homeSlice.reducer;
