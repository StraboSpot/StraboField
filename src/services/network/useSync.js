import {Platform} from 'react-native';

import {activateKeepAwake, deactivateKeepAwake} from '@sayem314/react-native-keep-awake';
import {useDispatch} from 'react-redux';

import useServerRequests from './useServerRequests';
import {MISSING_PROJECT_STATUS, SYNC_STATUS, SYNC_STEP} from '../../modules/connections/connections.constants';
import {
  preparedWholeProjectUpload,
  setConflictedDatasetIds,
  setIncomingChanges,
  setPendingImagesChanges,
  setProjectMissingOnServer,
} from '../../modules/connections/connections.slice';
import {selectHasUnsavedEdits} from '../../modules/home/useUnsavedEdit';
import {setIsImageTransferring} from '../../modules/project/projects.slice';
import {isSameId} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import {
  getIncomingChanges,
  isDatasetInConflict,
  isSpotInConflict,
  selectConflictCount,
  selectIsProjectKeptOnDevice,
  selectIsProjectMissingOnServer,
  selectPendingUploadDatasetIds,
  wasProjectSynced,
} from '../files/syncConflicts.helpers';
import useDownload, {isDownloadRunning} from '../files/useDownload';
import useUpload, {isManualSyncRunning} from '../files/useUpload';
import useUploadImages from '../files/useUploadImages';

// How many times one sync sends a project that keeps changing on the server
const MAX_PROJECT_TRIES = 3;

// How many syncs have started, so a check for incoming changes can tell one ran while it asked the server
let syncStartCount = 0;

// Whether a sync, automatic or one the user asked for, or a download is running
const isSyncOrDownloadRunning = () => store.getState().connections.isAutoSyncing || isManualSyncRunning()
  || isDownloadRunning();

// One sync with the server, the same whether auto sync, Sync Now or the Sync button starts it. The progress of its
// image upload is in the connections slice (imageUploadProgress), so any page can show it whichever started the sync.
const useSync = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const {applyServerDownloads, mergeServerProject} = useDownload();
  const {getMyProjects} = useServerRequests();
  const {
    backupStatusMessage,
    classifyServerDatasets,
    deleteDatasetsGoneFromServer,
    endManualSync,
    getServerDatasets,
    startManualSync,
    uploadDatasetDeletes,
    uploadDatasetsByIds,
    uploadDeletions,
    uploadProject,
  } = useUpload();
  const {initializeImageUpload} = useUploadImages();

  /* Internal Functions */

  // The samples still listed as not on strabospot.org, as ids held as strings, and the datasets holding them. Their
  // Spots can look unchanged, as after opening a save, so a sync the user asks for, as for Get IGSN, sends them with
  // their datasets. One in conflict waits for the user. Auto sync leaves them, or one that can't go up would send its
  // dataset on every sync.
  const getUnsentSamples = () => {
    const {connections, project} = store.getState();
    const spotIds = new Set(project.sampleSpotIdsToUpload.filter(spotId => !isSpotInConflict(connections, spotId))
      .map(String));
    const datasetIds = Object.values(project.datasets)
      .filter(dataset => dataset.spotIds?.some(spotId => spotIds.has(String(spotId))))
      .map(dataset => String(dataset.id));
    return {datasetIds: datasetIds, spotIds: spotIds};
  };

  /* Exported Functions */

  // Between syncs, finds what the server has that this device hasn't brought in, from the timestamps of its datasets
  // and its project, and records it for the status bar (connections.incomingChanges). It only reads: nothing is merged,
  // brought in or sent. The project's timestamp comes from the list of the user's projects, a row each, rather than the
  // whole project with its tags, memos and notes; the two give the same value. A sync or a download brings it in, so
  // it doesn't start during one, and drops what it found if one ran while it asked.
  const checkForIncomingChanges = async () => {
    const state = store.getState();
    const projectId = state.project.project?.id;
    const encodedLogin = state.user.encoded_login;
    // A project the server no longer has, or kept on this device only, has nothing to bring in
    const isNotSynced = selectIsProjectKeptOnDevice(state) || selectIsProjectMissingOnServer(state);
    if (!encodedLogin || !projectId || isNotSynced || isSyncOrDownloadRunning()) return;
    const startCount = syncStartCount;
    const [serverDatasets, myProjects] = await Promise.all(
      [getServerDatasets(projectId, encodedLogin), getMyProjects()]);
    if (syncStartCount !== startCount || isSyncOrDownloadRunning() || store.getState().project.project?.id !== projectId) {
      return;
    }
    // Not uploaded yet, so there is nothing there to bring in, or an empty reply, which says nothing of what is there
    if (!serverDatasets) {
      dispatch(setIncomingChanges(null));
      return;
    }
    const serverProject = myProjects?.projects?.find(project => isSameId(project.id, projectId));
    dispatch(setIncomingChanges(getIncomingChanges(store.getState(), {
      serverDatasets: serverDatasets,
      serverProjectTimestamp: serverProject?.modified_timestamp,
    })));
  };

  // Datasets are checked against the server before anything goes up, so nothing changed on both sides is written over:
  // one changed on both is merged Spot by Spot, a Spot changed on both feature by feature, a feature changed on both
  // waits for the user with its Spot, and the rest are brought down. The project is merged field by field the same way
  // before it goes up, as the server takes whatever copy it is sent whole. A project synced before that the server no
  // longer has sends nothing until the user chooses what to do with it, and one the user kept on this device only isn't
  // synced at all (missingProjectStatus). isUserStarted, for the Sync button and QA/QC, stops before sending anything
  // while a dataset is in conflict whole, so the user chooses first, and sends and gets images whatever the Wi-Fi only
  // setting, since the user asked for this sync now. onProjectSent is called once the project is up, and onStepDone
  // with each of its steps (a SYNC_STEP) as it ends. Returns how it ended (a SYNC_STATUS) and, once it ran to its end,
  // whether a dataset was turned down as changed on the server meanwhile, how the image upload went, what of the
  // changes made here was sent and what was brought in, the names of the Spots merged from both sides and of the
  // datasets deleted here as the server had deleted them, and how many choices it left the user
  // (selectConflictCount). It stops with UNSAVED_EDITS where it would bring something in under something open edited
  // since it began, sending nothing that the server's copy was still to be merged into.
  const syncProject = async ({isUserStarted = false, onProjectSent, onStepDone} = {}) => {
    syncStartCount += 1;
    const projectId = store.getState().project.project?.id;
    const isSameProjectOpen = () => store.getState().project.project?.id === projectId;
    if (selectIsProjectKeptOnDevice(store.getState())) return {status: SYNC_STATUS.KEPT_ON_DEVICE};
    // Read before the server check, which can change the project by merging what it finds
    const hasProjectChanges = store.getState().connections.isProjectSyncNeeded;
    const {
      conflictIds, deleteIdsToSend, goneDeleteIds, isHeld, isProjectOnServer, mergedIds, mergedReceivedIds,
      mergedSpotNames, serverDatasets, toPull,
    } = await classifyServerDatasets();
    if (!isSameProjectOpen()) return {status: SYNC_STATUS.PROJECT_CHANGED};
    if (isHeld) return {status: SYNC_STATUS.UNSAVED_EDITS};
    // Deleted on the server, or lost there: putting it back could undo a delete made on purpose, and sending only what
    // changed here would leave part of it, so neither happens without the user. One never synced goes up whole.
    // The user choosing to upload it again lets it go up as one never synced.
    const {connections: checkedConnections} = store.getState();
    const isUploadAgainChosen = checkedConnections.missingProjectStatus === MISSING_PROJECT_STATUS.UPLOAD_AGAIN;
    const isProjectMissing = !isProjectOnServer && !isUploadAgainChosen && wasProjectSynced(checkedConnections);
    // Never on the server, so all of it goes up. One opened from the device records each dataset as opened, which
    // would leave the datasets unchanged since then off the server for good. What it was synced with is let go only
    // now the server is found not to have it: found there after all, it syncs as before, merged Spot by Spot.
    if (!isProjectOnServer && !isProjectMissing) dispatch(preparedWholeProjectUpload());
    // Found again, as after a restore on the server, it syncs as before
    dispatch(setProjectMissingOnServer(isProjectMissing));
    if (isProjectMissing) return {status: SYNC_STATUS.MISSING_ON_SERVER};
    // What the server was just checked against is the whole of what is in conflict now. A conflict recorded before
    // stays only if found again, as a later upload the server took can have settled it.
    dispatch(setConflictedDatasetIds(conflictIds));
    // One deleted here since has no copy to keep, so it could never be resolved
    const hasLiveConflicts = conflictIds.some(id => store.getState().project.datasets[id]);
    if (isUserStarted && hasLiveConflicts) return {status: SYNC_STATUS.CONFLICTS};
    // Merged before anything goes up, so what goes up has the server's changes in it. Not on the server, it goes up
    // whole.
    let projectMerge = isProjectOnServer ? await mergeServerProject() : {isSendNeeded: true};
    if (!isSameProjectOpen()) return {status: SYNC_STATUS.PROJECT_CHANGED};
    if (projectMerge.isHeld) return {status: SYNC_STATUS.UNSAVED_EDITS};
    const {deletedDatasetNames, isHeld: isDeleteHeld} = deleteDatasetsGoneFromServer(serverDatasets);
    if (isDeleteHeld) return {status: SYNC_STATUS.UNSAVED_EDITS};

    const unsentSamples = isUserStarted ? getUnsentSamples() : {datasetIds: [], spotIds: new Set()};
    const pendingIds = selectPendingUploadDatasetIds(store.getState());
    const pushableIds = [...new Set([...pendingIds, ...unsentSamples.datasetIds])]
      // One gone from the server but edited since it was checked waits too, for the next sync to ask about
      .filter(id => !conflictIds.includes(id) && !goneDeleteIds.includes(id));
    // Up with changes made here, with what the merge left the server lacking, or with a dataset push, as only this moves
    // the project's timestamp there. uploadProject records what the server then has as the new base.
    const shouldPushProject = store.getState().connections.isProjectSyncNeeded || projectMerge.isSendNeeded
      || pushableIds.length > 0;
    // Recorded before the project goes up, or its reply brings back what was deleted here. They go whether or not it
    // does: one held by a conflict, or one that failed to go up, changes nothing that would send it.
    await uploadDeletions();
    // Each upload records its base or clears its sync-needed flag on success. A failed project upload ends the sync.
    if (shouldPushProject) {
      // Refused when the server's copy changed since it was merged, so it is merged again before another try
      let tryCount = 1;
      while (await uploadProject({expectedTimestamp: projectMerge.serverTimestamp})) {
        if (tryCount === MAX_PROJECT_TRIES) throw Error('The project kept changing on the server, so it wasn\'t sent.');
        tryCount += 1;
        projectMerge = await mergeServerProject();
        if (!isSameProjectOpen()) return {status: SYNC_STATUS.PROJECT_CHANGED};
        if (projectMerge.isHeld) return {status: SYNC_STATUS.UNSAVED_EDITS};
      }
      onProjectSent?.();
    }
    const spotChangeSentIds = pushableIds.length
      ? await uploadDatasetsByIds(pushableIds, {deleteIdsToSend, sampleSpotIds: unsentSamples.spotIds}) : [];
    // Turned down, as the server's copy changed since it was checked, or edited again while it went up
    const unsentIds = selectPendingUploadDatasetIds(store.getState()).filter(id => pushableIds.includes(id));
    // A merge moves a dataset's timestamp past the server's, so it goes up even with nothing of its own changed here,
    // as when its only change is a Spot held in conflict. It counts as sent only if one of its Spots went up.
    const sentIds = pushableIds.filter(id => !unsentIds.includes(id)
      && (!mergedIds.includes(id) || spotChangeSentIds.includes(id)));
    await uploadDatasetDeletes(deleteIdsToSend);
    // The Spots the datasets' uploads deleted, and the datasets just deleted
    await uploadDeletions();
    onStepDone?.(SYNC_STEP.SEND);

    // Images go up when something was pushed or an earlier try left some, or always when the user asked, as the check
    // finds any the server is missing. Wi-Fi only is kept to otherwise, since images are large and many.
    const {connections} = store.getState();
    const isImageUploadDue = isUserStarted || shouldPushProject || connections.isPendingImagesChanges;
    const isImageNetworkAllowed = isUserStarted || connections.isOnline?.type === 'wifi'
      || !connections.isWifiOnlyForImages;
    let imageStatus;
    let imageError;
    if (Platform.OS !== 'web' && isImageUploadDue && isImageNetworkAllowed) {
      try {
        imageStatus = await initializeImageUpload();
        // Images stay pending only if some failed, so the status icon clears after a successful upload
        dispatch(setPendingImagesChanges((imageStatus?.failed || 0) > 0));
      }
      catch (err) {
        console.error('Image upload failed:', err);
        imageError = err;
        dispatch(setPendingImagesChanges(true));
      }
      finally {
        // initializeImageUpload owns the connections transferring flag; the projects-slice one is the caller's
        dispatch(setIsImageTransferring(false));
      }
    }
    onStepDone?.(SYNC_STEP.IMAGES);

    // Bring down what changed only on the server, and the images of Spots merged from it. The project's changes came in
    // with its merge.
    const downloads = await applyServerDownloads(toPull, {isWifiOnlyIgnored: isUserStarted});
    if (downloads?.isHeld) return {status: SYNC_STATUS.UNSAVED_EDITS};
    // Refused if the server's copy changed since the last upload, it goes up with the next sync, merged first
    if (downloads?.areLinksRestored && isSameProjectOpen()) {
      await uploadDeletions();
      await uploadProject({expectedTimestamp: store.getState().connections.lastSyncedProjectTimestamp});
    }
    onStepDone?.(SYNC_STEP.BRING_IN);
    // Brought in, all but what waits for the user, which shows as a conflict
    if (isSameProjectOpen()) dispatch(setIncomingChanges(null));
    return {
      deletedDatasetNames: deletedDatasetNames,
      // One refused as deleted on the server waits for the user, so another sync wouldn't send it
      hasUnsentDatasets: unsentIds.some(
        id => !isDatasetInConflict(store.getState().connections.conflictedDatasetIds, id)),
      imageError: imageError,
      imageStatus: imageStatus,
      // Only for changes made here: one pushed just because a dataset went up has nothing of the user's to report
      isProjectSent: shouldPushProject && hasProjectChanges,
      mergedSpotNames: mergedSpotNames,
      // Merged ones count only if they took something from the server, not when they found only Spots in conflict
      receivedDatasetIds: [...toPull.map(serverDataset => String(serverDataset.id)), ...mergedReceivedIds],
      sentDatasetIds: sentIds,
      conflictCount: selectConflictCount(store.getState()),
      status: isSameProjectOpen() ? SYNC_STATUS.DONE : SYNC_STATUS.PROJECT_CHANGED,
    };
  };

  // A sync the user asked for, as syncProject with isUserStarted. It holds the manual sync lock, so it never runs
  // beside another (the server can't take parallel dataset writes), and keeps the screen awake, releasing both however
  // it ends. Without syncing, it returns BUSY with a busyMessage when another sync the user asked for is running, or
  // auto sync is. Nor does it sync while something open has unsaved changes, which it says with UNSAVED_EDITS.
  const syncProjectNow = async (options) => {
    if (selectHasUnsavedEdits(store.getState())) return {status: SYNC_STATUS.UNSAVED_EDITS};
    const busyMessage = startManualSync();
    if (busyMessage) return {busyMessage: busyMessage, status: SYNC_STATUS.BUSY};
    activateKeepAwake();
    try {
      return await syncProject({...options, isUserStarted: true});
    }
    finally {
      endManualSync();
      deactivateKeepAwake();
    }
  };

  return {
    backupStatusMessage,
    checkForIncomingChanges,
    syncProject,
    syncProjectNow,
  };
};

export default useSync;
