import {useContext, useEffect, useRef} from 'react';
import {AppState, Platform} from 'react-native';

import {Toast} from 'react-native-toast-notifications';
import {useDispatch, useSelector} from 'react-redux';

import {isAuthenticationError} from './serverRequests.helpers';
import {PROJECT_SAVE_STATUS} from '../../modules/connections/connections.constants';
import {
  setAutoSyncing,
  setConflictedDatasetIds,
  setManualSyncRequested,
  setNextAutoSyncTime,
  setPendingImagesChanges,
  setProjectSaveStatus,
} from '../../modules/connections/connections.slice';
import {MapEditContext} from '../../modules/maps/MapEditContext';
import {LeavePageContext} from '../../modules/notebook-panel/LeavePageContext';
import {setIsImageTransferring} from '../../modules/project/projects.slice';
import {toError} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import {hasChangesToSend, selectPendingUploadDatasetIds} from '../files/syncConflicts.helpers';
import useDownload, {isDownloadRunning} from '../files/useDownload';
import useUpload, {isManualUploadRunning} from '../files/useUpload';
import useUploadImages from '../files/useUploadImages';

// The web has no device to keep changes on for long, so each goes up a moment after it is made, those made together
// going up as one, and one that fails is tried again later and later, then every minute
const WEB_SYNC_DELAY_MS = 1500;
const WEB_RETRY_DELAYS_MS = [5000, 15000, 60000];
// The web also asks the server for what other devices have sent, this long after each sync, while the page is seen
const WEB_PULL_INTERVAL_MS = 30000;
// A device back in the foreground sooner than this was away for a system screen (a permission request, the camera,
// a picker) rather than left, so it doesn't sync. The web always does: a pull skipped while hidden waits for it.
const FOREGROUND_SYNC_MIN_AWAY_MS = 30000;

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
  const projectTimestamp = useSelector(state => state.project.project?.modified_timestamp);
  const syncFrequency = useSelector(state => state.connections.backupFrequency?.sync);

  const leavePage = useContext(LeavePageContext);
  const {isMapEditing} = useContext(MapEditContext);
  const {applyServerDownloads} = useDownload();
  const {classifyServerDatasets, uploadDatasetDeletes, uploadDatasetsByIds, uploadProject} = useUpload();
  const {initializeImageUpload} = useUploadImages();

  // Web only: how many syncs in a row have failed, which sets how long until the next try, and the timer for it
  const failedSyncCountRef = useRef(0);
  // Web only: how many syncs in a row left a dataset unsent, which sets how long until the next
  const unsentSyncCountRef = useRef(0);
  // Web only: whether the save failing now has been reported, so it is said once however many tries it takes
  const isFailureReportedRef = useRef(false);
  const webPullTimerRef = useRef(null);
  const webSyncTimerRef = useRef(null);
  const isSyncingRef = useRef(false);
  // A Sync Now asked for while a sync runs, kept to run once that one ends
  const isSyncNowWaitingRef = useRef(false);
  const prevOnlineRef = useRef(false);
  // When the app last left the foreground, or null while it is in it
  const leftForegroundAtRef = useRef(null);
  // The functions trySync calls carry the login they were made with, which signing in again changes on its own, so
  // the listener and the timer call the latest trySync rather than the one they started with
  const trySyncRef = useRef(null);
  const pullFromServerRef = useRef(null);

  /* Derived Variables */

  const isWeb = Platform.OS === 'web';

  /* Internal Functions */

  const SYNC_INTERVAL_MS = syncFrequency * 60 * 1000;

  // Web only: the next sync, in place of any already waiting
  const scheduleWebSync = (delay) => {
    clearTimeout(webSyncTimerRef.current);
    webSyncTimerRef.current = setTimeout(() => trySyncRef.current(), delay);
  };

  // Web only: the next pull, in place of any already waiting
  const scheduleWebPull = () => {
    clearTimeout(webPullTimerRef.current);
    webPullTimerRef.current = setTimeout(() => pullFromServerRef.current(), WEB_PULL_INTERVAL_MS);
  };

  // Web only: a hidden page waits until it is seen again, which syncs as it is. A notebook page with changes not yet
  // saved waits too: saved after a pull, they would go up as the newer copy over what the pull brought to the Spot,
  // where saved first, the sync merges them with the server's copy and a Spot changed on both waits for the user.
  const pullFromServer = () => {
    if (AppState.currentState !== 'active') return;
    if (leavePage?.hasUnsavedPageChanges()) scheduleWebPull();
    else trySync();
  };

  // Web only: a failed save is kept and tried again, so it says so once, when saving first fails, rather than on each
  // try. A pull with nothing to save fails quietly and is tried at the next. A refused login has already signed out to
  // the screen that links back to strabospot.org.
  const reportWebSyncFailure = (err) => {
    if (isFailureReportedRef.current || !hasChangesToSend(store.getState())) return;
    isFailureReportedRef.current = true;
    const message = isAuthenticationError(err) ? 'Your login has expired' : toError(err).message;
    // An error's message may or may not end a sentence, and the next one follows it
    const reason = /[.!?]$/.test(message) ? message : message + '.';
    Toast.show(`Changes not saved yet. ${reason} They will be saved when the server can be reached.`,
      {duration: 6000, placement: 'bottom', type: 'danger'});
  };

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
    // The web syncs whenever it has changes, as its only way to save them to the server
    if (!isOnline || !projectId || (!isWeb && !syncFrequency && !isManualSync) || isBusy) {
      // A skipped Sync Now is dropped rather than left to make a later automatic sync act as a manual one
      if (isManualSync) dispatch(setManualSyncRequested(false));
      // Waiting on the web for whatever is busy to end; offline, coming back online syncs
      if (isWeb && isOnline && isBusy) scheduleWebSync(WEB_SYNC_DELAY_MS);
      return;
    }
    isSyncingRef.current = true;
    // This sync pulls, and the next pull is counted from when it ends
    clearTimeout(webPullTimerRef.current);
    let isSynced = false;
    let hasUnsentDatasets = false;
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
      // stays only if found again, as a later upload the server took can have settled it. Conflicts show in the status
      // bar and in Backup & Sync Status, whose Resolve Conflicts opens them. Sync Now is pressed there, so opening them
      // here as well would cover the button with what it opens.
      dispatch(setConflictedDatasetIds(conflictIds));
      const pushableIds = selectPendingUploadDatasetIds(store.getState()).filter(id => !conflictIds.includes(id));

      // Push the project when we have local project edits or datasets to push (a dataset push bumps the
      // project). uploadProject applies the server's merged response back as the new base. When we don't
      // push, applyServerDownloads pulls the server's project (below) if it holds the newer copy.
      const shouldPushProject = isProjectSyncNeeded || pushableIds.length > 0;
      // Each upload records its base or clears its sync-needed flag on success, and flags a conflict on rejection.
      // If the project upload fails, datasets and images are intentionally skipped (one shared try).
      if (shouldPushProject) await uploadProject();
      // A web dialog that changed the project waits to hear the save is done, as it can't see the toasts
      if (shouldPushProject && isWeb) dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.SAVED));
      if (pushableIds.length) await uploadDatasetsByIds(pushableIds);
      // Turned down, as the server's copy changed since it was checked, or edited again while it went up
      hasUnsentDatasets = selectPendingUploadDatasetIds(store.getState()).some(id => pushableIds.includes(id));
      await uploadDatasetDeletes();
      // Upload images when something pushed or a prior attempt left some pending (retries
      // transient failures). Respect wifi-only since images are large/numerous.
      if ((shouldPushProject || isPendingImagesChanges) && !isWeb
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
      isSynced = true;
      console.log('Auto sync complete.');
    }
    catch (err) {
      console.error('Auto sync failed:', err);
      if (isWeb) {
        failedSyncCountRef.current += 1;
        if (store.getState().connections.projectSaveStatus === PROJECT_SAVE_STATUS.SAVING) {
          dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.ERROR));
        }
        reportWebSyncFailure(err);
      }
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
      if (isSynced) {
        failedSyncCountRef.current = 0;
        isFailureReportedRef.current = false;
      }
      // What failed on the web is tried again later and later. A change made while it ran has a sync waiting already.
      else if (isWeb && failedSyncCountRef.current && hasChangesToSend(store.getState())) {
        const retryCount = Math.min(failedSyncCountRef.current, WEB_RETRY_DELAYS_MS.length);
        scheduleWebSync(WEB_RETRY_DELAYS_MS[retryCount - 1]);
      }
      // A dataset left unsent on the web goes up with a sync of its own soon after, which merges it with the server's
      // copy first. Each time in a row waits longer, in case the server's copy keeps changing.
      unsentSyncCountRef.current = isWeb && isSynced && hasUnsentDatasets ? unsentSyncCountRef.current + 1 : 0;
      if (unsentSyncCountRef.current) {
        scheduleWebSync(unsentSyncCountRef.current === 1 ? WEB_SYNC_DELAY_MS
          : WEB_RETRY_DELAYS_MS[Math.min(unsentSyncCountRef.current - 1, WEB_RETRY_DELAYS_MS.length) - 1]);
      }
      if (isWeb) scheduleWebPull();
    }
  };
  trySyncRef.current = trySync;
  pullFromServerRef.current = pullFromServer;

  /* Side Effects */

  // Web only: each change goes up a moment after it is made, those made together going up as one. A change counts as
  // the project's timestamp moving with something to sync, which a load doesn't flag. An interval drag holds the
  // timestamp back until it is saved.
  useEffect(() => {
    if (!isWeb || !isProjectSyncNeeded) return;
    if (store.getState().connections.projectSaveStatus !== PROJECT_SAVE_STATUS.SAVING) {
      dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.SAVING));
    }
    scheduleWebSync(WEB_SYNC_DELAY_MS);
  }, [isProjectSyncNeeded, projectTimestamp]);

  // Web only: a project downloaded as the page opens was synced by the download, so its first pull waits a full interval
  useEffect(() => {
    if (isWeb && projectId) scheduleWebPull();
  }, [projectId]);

  useEffect(() => () => {
    clearTimeout(webPullTimerRef.current);
    clearTimeout(webSyncTimerRef.current);
  }, []);

  // Web only: closing the tab or leaving the page while changes are still to go up asks first, as they may not be found
  // again: the next page opened can be another project, which downloads over them. The browser words the question.
  // Changes going up count as still to go up until the server has them, so a sync with nothing to send never asks.
  useEffect(() => {
    if (!isWeb) return;
    const warnOfUnsentChanges = (event) => {
      if (!hasChangesToSend(store.getState())) return;
      event.preventDefault();
      event.returnValue = '';  // Older browsers ask only when this is set
    };
    window.addEventListener('beforeunload', warnOfUnsentChanges);
    return () => window.removeEventListener('beforeunload', warnOfUnsentChanges);
  }, []);

  // Sync on reconnect
  useEffect(() => {
    if (!prevOnlineRef.current && isOnline) trySync();
    prevOnlineRef.current = isOnline;
  }, [isOnline]);

  // Sync when app comes to foreground, unless a device was away only briefly. Timed from the first state away, as iOS
  // passes through 'inactive' on its way to 'background'.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (appState) => {
      if (appState !== 'active') {
        leftForegroundAtRef.current ??= Date.now();
        return;
      }
      const leftAt = leftForegroundAtRef.current;
      leftForegroundAtRef.current = null;
      if (isWeb || leftAt === null || Date.now() - leftAt >= FOREGROUND_SYNC_MIN_AWAY_MS) trySyncRef.current();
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
