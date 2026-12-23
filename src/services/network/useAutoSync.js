import {useEffect, useRef, useState} from 'react';
import {AppState, Platform} from 'react-native';

import {Toast} from 'react-native-toast-notifications';
import {useDispatch, useSelector} from 'react-redux';

import {isAuthenticationError} from './serverRequests.helpers';
import useSync from './useSync';
import {PROJECT_SAVE_STATUS, SYNC_STATUS} from '../../modules/connections/connections.constants';
import {
  setAutoSyncing,
  setManualSyncRequested,
  setNextAutoSyncTime,
  setProjectSaveStatus,
  setSyncAfterEditsRequested,
} from '../../modules/connections/connections.slice';
import useIsConnectionAvailable from '../../modules/connections/useConnectionStatus';
import {selectHasUnsavedEdits} from '../../modules/home/useUnsavedEdit';
import {toError} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import {hasChangesToSend} from '../files/syncConflicts.helpers';
import {isDownloadRunning} from '../files/useDownload';
import {isManualSyncRunning} from '../files/useUpload';

// The web has no device to keep changes on for long, so each goes up a moment after it is made, those made together
// going up as one, and one that fails is tried again later and later, then every minute
const WEB_SYNC_DELAY_MS = 1500;
const WEB_RETRY_DELAYS_MS = [5000, 15000, 60000];
// The web also asks the server for what other devices have sent, this long after each sync, while the page is seen
const WEB_PULL_INTERVAL_MS = 30000;
// A device back in the foreground sooner than this was away for a system screen (a permission request, the camera,
// a picker) rather than left, so it doesn't sync. The web always does: a pull skipped while hidden waits for it.
const FOREGROUND_SYNC_MIN_AWAY_MS = 30000;
// A device asks the server this often whether it has changes to bring in, auto sync on or off, so the status bar can
// say so between syncs. The web brings them in every 30 seconds instead.
const INCOMING_CHECK_INTERVAL_MS = 5 * 60 * 1000;

const useAutoSync = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  // A network with no Internet behind it, like a field hotspot with no uplink, counts as offline: syncing there fails
  const isOnline = useIsConnectionAvailable();
  const hasUnsavedEdits = useSelector(selectHasUnsavedEdits);
  const isProjectSyncNeeded = useSelector(state => state.connections.isProjectSyncNeeded);
  const isSyncAfterEditsRequested = useSelector(state => state.connections.isSyncAfterEditsRequested);
  const nextAutoSyncTime = useSelector(state => state.connections.nextAutoSyncTime);
  const projectId = useSelector(state => state.project.project?.id);
  const projectTimestamp = useSelector(state => state.project.project?.modified_timestamp);
  const syncFrequency = useSelector(state => state.connections.backupFrequency?.sync);

  const {checkForIncomingChanges, syncProject} = useSync();

  // Web only: how many syncs in a row have failed, which sets how long until the next try, and the timer for it
  const failedSyncCountRef = useRef(0);
  // Web only: how many syncs in a row left a dataset unsent, which sets how long until the next
  const unsentSyncCountRef = useRef(0);
  // Web only: whether the save failing now has been reported, so it is said once however many tries it takes
  const isFailureReportedRef = useRef(false);
  // Web only: whether the project being gone from the server has been said, so it is once
  const isMissingReportedRef = useRef(false);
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
  const checkIncomingRef = useRef(null);

  // A sync came due, or was stopped, while something open had unsaved changes, so it runs once they are saved or discarded
  const [isSyncHeld, setIsSyncHeld] = useState(false);

  /* Derived Variables */

  const isWeb = Platform.OS === 'web';

  /* Internal Functions */

  // A device keeps its changes safe on itself, so unlike the web it doesn't need each one on the server at once: it
  // syncs on the frequency the user picks, sparing battery and data on the weak or metered connections of the field,
  // and also on coming back online or to the foreground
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

  // Waits for unsaved changes to be saved or discarded. A web dialog waiting for its save can't be left waiting on changes
  // somewhere behind it, so it is told.
  const holdSync = () => {
    setIsSyncHeld(true);
    const isSaveWaiting = store.getState().connections.projectSaveStatus === PROJECT_SAVE_STATUS.SAVING;
    if (isWeb && isSaveWaiting) dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.WAITING));
  };

  // Web only: a hidden page waits until it is seen again, which syncs as it is
  const pullFromServer = () => {
    if (AppState.currentState === 'active') trySync();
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

  // Web only: a project the server no longer has saves nothing there until the user uploads it again or leaves it
  // deleted, so the user is told once while changes wait
  const reportWebProjectMissing = () => {
    if (isMissingReportedRef.current || !hasChangesToSend(store.getState())) return;
    isMissingReportedRef.current = true;
    Toast.show('Changes not saved. This project is no longer on the server. Choose what to do with Resolve Conflicts'
      + ' in the Backup & Sync Status.', {duration: 6000, placement: 'bottom', type: 'danger'});
  };

  // Device only: whether the server has changes to bring in, for the status bar. Not while the app is away.
  const checkIncoming = async () => {
    if (isWeb || !isOnline || !projectId || AppState.currentState !== 'active') return;
    try {
      await checkForIncomingChanges();
    }
    catch (err) {
      // Asked again at the next check, and the next sync finds the same
      console.log('Check for incoming changes failed:', err);
    }
  };

  const trySync = async () => {
    // Capture live: this cycle may have been triggered by the user pressing "Sync Now", which works with auto sync off
    // or by the end of the unsaved changes a sync the user started was waiting for
    const {isManualSyncRequested, isSyncAfterEditsRequested: isUserStarted} = store.getState().connections;
    const isManualSync = isManualSyncRequested || isUserStarted;
    // Asked for while a sync runs, as with Sync Now pressed during an automatic one, or the conflict screen closed
    // while one that started after a choice runs: what it is to send can have changed after that sync began, so it
    // runs once that one ends rather than being dropped
    if (isManualSync && isSyncingRef.current) {
      isSyncNowWaitingRef.current = true;
      return;
    }
    const isBusy = isSyncingRef.current || isDownloadRunning() || isManualSyncRunning();
    // The web syncs whenever it has changes, as its only way to save them to the server
    if (!isOnline || !projectId || (!isWeb && !syncFrequency && !isManualSync) || isBusy) {
      // A skipped Sync Now is dropped rather than left to make a later automatic sync act as a manual one
      if (isManualSync) dispatch(setManualSyncRequested(false));
      // Waiting on the web for whatever is busy to end; offline, coming back online syncs
      if (isWeb && isOnline && isBusy) scheduleWebSync(WEB_SYNC_DELAY_MS);
      return;
    }
    // Waits for unsaved changes, whoever asked for it: saved after a sync, they would go up as the newer copy over what
    // it brought in, where saved first, the sync merges them with the server's. An interval drag moves its Spots live,
    // and Cancel puts them back unrecorded, so a push during one could send canceled positions.
    if (selectHasUnsavedEdits(store.getState())) return holdSync();
    if (isUserStarted) dispatch(setSyncAfterEditsRequested(false));
    isSyncingRef.current = true;
    // This sync pulls, and the next pull is counted from when it ends
    clearTimeout(webPullTimerRef.current);
    let isSynced = false;
    // Stopped before bringing something in, as something open was edited since it began
    let isStoppedByEdits = false;
    // Nothing reached the server: the sync failed, or the server no longer has the project
    let isSaveFailed = false;
    let hasUnsentDatasets = false;
    try {
      dispatch(setAutoSyncing(true));
      // Conflicts it finds show in the status bar and in Backup & Sync Status, whose Resolve Conflicts opens them. Sync
      // Now is pressed there, so opening them here as well would cover the button with what it opens.
      const result = await syncProject({
        // One the user started that waited sends images on any connection, as it would have then
        isUserStarted: isUserStarted,
        // A web dialog that changed the project waits to hear the save is done, as it can't see the toasts
        onProjectSent: () => isWeb && dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.SAVED)),
      });
      // A project opened, imported or deleted meanwhile ends the cycle, since what was checked belongs to the old one
      if (result.status === SYNC_STATUS.PROJECT_CHANGED) return;
      isStoppedByEdits = result.status === SYNC_STATUS.UNSAVED_EDITS;
      if (isStoppedByEdits) return holdSync();
      const isProjectMissing = result.status === SYNC_STATUS.MISSING_ON_SERVER;
      isSaveFailed = isProjectMissing;
      if (isWeb && isProjectMissing) reportWebProjectMissing();
      if (!isProjectMissing) isMissingReportedRef.current = false;
      hasUnsentDatasets = result.hasUnsentDatasets;
      isSynced = true;
      console.log('Auto sync complete.');
    }
    catch (err) {
      console.error('Auto sync failed:', err);
      isSaveFailed = true;
      if (isWeb) {
        failedSyncCountRef.current += 1;
        reportWebSyncFailure(err);
      }
    }
    finally {
      // A web dialog waiting for its save hears it failed rather than waiting for good. Only when this sync couldn't
      // save: one that did has said so already (onProjectSent), and a change made meanwhile waits for its own sync.
      const isSaveWaiting = store.getState().connections.projectSaveStatus === PROJECT_SAVE_STATUS.SAVING;
      if (isWeb && isSaveFailed && isSaveWaiting) dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.ERROR));
      // One stopped by edits is still asked for, and runs again after them
      if (isManualSync) dispatch(setManualSyncRequested(isStoppedByEdits));
      if (isUserStarted && isStoppedByEdits) dispatch(setSyncAfterEditsRequested(true));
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
  checkIncomingRef.current = checkIncoming;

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

  // Web only: a project downloaded as the page opens was synced by the download, so its first pull waits a full
  // interval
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

  // Runs the sync that waited for unsaved changes once the last of them is saved or discarded, which can be before the
  // sync they stopped has ended. The web runs it with the sync of the change just saved.
  useEffect(() => {
    if (hasUnsavedEdits || !(isSyncHeld || isSyncAfterEditsRequested)) return;
    setIsSyncHeld(false);
    if (isWeb) scheduleWebSync(WEB_SYNC_DELAY_MS);
    else trySync();
  }, [hasUnsavedEdits, isSyncAfterEditsRequested, isSyncHeld]);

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
      if (isWeb || leftAt === null || Date.now() - leftAt >= FOREGROUND_SYNC_MIN_AWAY_MS) {
        trySyncRef.current();
        // A sync that started has it in hand, so this asks only with none running, as with auto sync off
        checkIncomingRef.current();
      }
    });
    return () => sub.remove();
  }, []);

  // Device only: asks the server whether it has changes to bring in once online with a project open, and every few
  // minutes after, unless auto sync brings them in as often. Declared after the reconnect sync, so a sync that starts
  // on reconnecting has it in hand.
  useEffect(() => {
    if (isWeb || !isOnline || !projectId) return;
    checkIncomingRef.current();
    if (SYNC_INTERVAL_MS && SYNC_INTERVAL_MS <= INCOMING_CHECK_INTERVAL_MS) return;
    const timer = setInterval(() => checkIncomingRef.current(), INCOMING_CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isOnline, projectId, syncFrequency]);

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
