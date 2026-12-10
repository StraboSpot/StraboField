import {useContext, useEffect, useRef} from 'react';
import {AppState, Platform} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {
  setAutoSyncing,
  setConflictedDatasetIds,
  setManualSyncRequested,
  setNextAutoSyncTime,
  setPendingImagesChanges,
} from '../../modules/connections/connections.slice';
import {MapEditContext} from '../../modules/maps/MapEditContext';
import {setIsImageTransferring} from '../../modules/project/projects.slice';
import {store} from '../../store/ConfigureStore';
import {selectPendingUploadDatasetIds} from '../files/syncConflicts.helpers';
import useDownload, {isDownloadRunning} from '../files/useDownload';
import useUpload, {isManualUploadRunning} from '../files/useUpload';
import useUploadImages from '../files/useUploadImages';

const useAutoSync = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const connectionType = useSelector(state => state.connections.isOnline?.type);
  const isOnline = useSelector(state => state.connections.isOnline?.isConnected);
  const isPendingImagesChanges = useSelector(state => state.connections.isPendingImagesChanges);
  const isProjectSyncNeeded = useSelector(state => state.connections.isProjectSyncNeeded);
  const isWifiOnlyForImages = useSelector(state => state.connections.isWifiOnlyForImages);
  const nextAutoSyncTime = useSelector(state => state.connections.nextAutoSyncTime);
  const projectId = useSelector(state => state.project.project?.id);
  const syncFrequency = useSelector(state => state.connections.backupFrequency?.sync);

  const {isMapEditing} = useContext(MapEditContext);
  const {applyServerDownloads} = useDownload();
  const {classifyServerDatasets, uploadDatasetsByIds, uploadProject} = useUpload();
  const {initializeImageUpload} = useUploadImages();

  const isSyncingRef = useRef(false);
  // A Sync Now asked for while a sync runs, kept to run once that one ends
  const isSyncNowWaitingRef = useRef(false);
  const prevOnlineRef = useRef(false);
  // The functions trySync calls carry the login they were made with, which signing in again changes on its own, so
  // the listener and the timer call the latest trySync rather than the one they started with
  const trySyncRef = useRef(null);

  /* Internal Functions */

  const SYNC_INTERVAL_MS = syncFrequency * 60 * 1000;

  const trySync = async () => {
    // Capture live: this cycle may have been triggered by the user pressing "Sync Now", which works with auto sync off
    const isManualSync = store.getState().connections.isManualSyncRequested;
    // Asked for while a sync runs, as with Sync Now pressed during an automatic one, or the conflict screen closed while
    // one that started after a choice runs: what it is to send can have changed after that sync began, so it runs
    // once that one ends rather than being dropped
    if (isManualSync && isSyncingRef.current) {
      isSyncNowWaitingRef.current = true;
      return;
    }
    // Waits out a map edit or interval drag. A map edit saves whole copies of its Spots taken when it began, so a Spot
    // pulled meanwhile would be written over on Save. A drag moves its Spots live but holds back their dataset
    // timestamps until Save, and Cancel puts them back unrecorded, so a push mid-drag could send canceled positions.
    const isBusy = isSyncingRef.current || isDownloadRunning() || isManualUploadRunning() || isMapEditing();
    if (!isOnline || !projectId || (!syncFrequency && !isManualSync) || isBusy) {
      // A skipped Sync Now is dropped rather than left to make a later automatic sync act as a manual one
      if (isManualSync) dispatch(setManualSyncRequested(false));
      return;
    }
    isSyncingRef.current = true;
    const isSameProjectOpen = () => store.getState().project.project?.id === projectId;
    try {
      dispatch(setAutoSyncing(true));
      // Classify datasets before pushing so we never clobber something changed on both sides: one changed on both is
      // merged Spot by Spot, a Spot changed on both waits for the user, and the rest pull safely. The project needs no
      // such check - the server merges project-level data (tags, memos, templates) and returns the merged copy, so a
      // project push never conflicts.
      const {conflictIds, mergedIds, toPull} = await classifyServerDatasets();
      // A project opened, imported or deleted meanwhile ends the cycle, since what was checked belongs to the old one
      if (!isSameProjectOpen()) return;
      // What the server was just checked against is the whole of what is in conflict now. A conflict recorded before
      // stays only if found again, as a later upload the server took can have settled it.
      dispatch(setConflictedDatasetIds(conflictIds));
      const pushableIds = selectPendingUploadDatasetIds(store.getState()).filter(id => !conflictIds.includes(id));

      // Push the project when we have local project edits or datasets to push (a dataset push bumps the
      // project). uploadProject applies the server's merged response back as the new base. When we don't
      // push, applyServerDownloads pulls the server's project (below) if it holds the newer copy.
      const shouldPushProject = isProjectSyncNeeded || pushableIds.length > 0;
      // Each upload records its base or clears its sync-needed flag on success, and flags a conflict on rejection.
      // If the project upload fails, datasets and images are intentionally skipped (one shared try).
      if (shouldPushProject) await uploadProject();
      if (pushableIds.length) await uploadDatasetsByIds(pushableIds);
      // Upload images when something pushed or a prior attempt left some pending (retries
      // transient failures). Respect wifi-only since images are large/numerous.
      if ((shouldPushProject || isPendingImagesChanges) && Platform.OS !== 'web'
        && (connectionType === 'wifi' || !isWifiOnlyForImages)) {
        try {
          const imagesStatus = await initializeImageUpload();
          dispatch(setPendingImagesChanges((imagesStatus?.failed || 0) > 0));
        }
        catch (err) {
          console.error('Auto image upload failed:', err);
          dispatch(setPendingImagesChanges(true));
        }
        finally {
          // initializeImageUpload() owns the connections transferring flag (sets it only when there
          // are images to upload, and clears it). The projects-slice flag is still the caller's to clear.
          dispatch(setIsImageTransferring(false));
        }
      }
      // Pull safe dataset changes; apply the server's (merged) project unless we just pushed it -
      // applyServerDownloads pulls the project when the server holds the newer copy and no local edit is
      // pending.
      await applyServerDownloads(toPull, {applyProject: !shouldPushProject, hasMergedSpots: mergedIds.length > 0});
      if (!isSameProjectOpen()) return;
      // Merge in any dataset conflicts a mid-cycle push rejection flagged (uploadDataset).
      const liveConflictIds = store.getState().connections.conflictedDatasetIds.map(String);
      const allConflictIds = [...new Set([...conflictIds, ...liveConflictIds])];
      // Conflicts show in the status bar and in Backup & Sync Status, whose Resolve Conflicts opens them. Sync Now is
      // pressed there, so opening them here as well would cover the button with what it opens.
      dispatch(setConflictedDatasetIds(allConflictIds));
      console.log('Auto sync complete.');
    }
    catch (err) {
      console.error('Auto sync failed:', err);
    }
    finally {
      if (isManualSync) dispatch(setManualSyncRequested(false));
      dispatch(setAutoSyncing(false));
      isSyncingRef.current = false;
      if (isSyncNowWaitingRef.current) {
        isSyncNowWaitingRef.current = false;
        dispatch(setManualSyncRequested(true));
        trySyncRef.current();
      }
    }
  };
  trySyncRef.current = trySync;

  /* Side Effects */

  // Sync on reconnect
  useEffect(() => {
    if (!prevOnlineRef.current && isOnline) trySync();
    prevOnlineRef.current = isOnline;
  }, [isOnline]);

  // Sync when app comes to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') trySyncRef.current();
    });
    return () => sub.remove();
  }, []);

  // Initialize or clear schedule when frequency or online status changes
  useEffect(() => {
    dispatch(setNextAutoSyncTime(isOnline && SYNC_INTERVAL_MS ? Date.now() + SYNC_INTERVAL_MS : null));
  }, [isOnline, syncFrequency]);

  // Fire sync when scheduled time arrives, then reschedule
  useEffect(() => {
    if (!nextAutoSyncTime) return;
    const delay = Math.max(0, nextAutoSyncTime - Date.now());
    const timer = setTimeout(async () => {
      await trySyncRef.current();
      dispatch(setNextAutoSyncTime(isOnline && SYNC_INTERVAL_MS ? Date.now() + SYNC_INTERVAL_MS : null));
    }, delay);
    return () => clearTimeout(timer);
  }, [nextAutoSyncTime]);
};

export default useAutoSync;
