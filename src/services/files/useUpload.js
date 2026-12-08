import {useRef, useState} from 'react';
import {Platform} from 'react-native';

import {activateKeepAwake, deactivateKeepAwake} from '@sayem314/react-native-keep-awake';
import {useDispatch, useSelector} from 'react-redux';

import {classifyDatasetChange, DATASET_STATUS} from './syncConflicts.helpers';
import {useAutoSaveNow} from './useAutoSave';
import useUploadImages from './useUploadImages';
import {
  addConflictedDatasetId,
  clearConflictedDatasetId,
  clearProjectSyncNeeded,
  removePendingDatasetId,
  setConflictedDatasetIds,
  setLastSyncedDatasetTimestamp,
  setLastSyncedDatasetTimestamps,
  setLastSyncedProjectTimestamp,
  setPendingImagesChanges,
  setSpotsUploadedTimestamp,
} from '../../modules/connections/connections.slice';
import {addedStatusMessage} from '../../modules/home/home.slice';
import {stripMapboxTokenFromProject} from '../../modules/maps/custom-maps/customMaps.helpers';
import {
  addedDataset,
  addedProjectFromServer,
  deletedSpotIdFromDataset,
  removedSampleSpotIdsToUpload,
  setIsImageTransferring,
} from '../../modules/project/projects.slice';
import useProject from '../../modules/project/useProject';
import {getTimestampFromId, isEmpty, toError} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {store} from '../../store/ConfigureStore';
import useServerRequests from '../network/useServerRequests';

// What the server answers when asked for the datasets of a project it doesn't have
const PROJECT_NOT_FOUND_MESSAGE = 'Project not found';

let projectUploadStatus = {};

// The server can't handle parallel dataset writes, so a manual upload and auto sync never run at once. Module scope,
// since every page with an upload modal runs its own copy of this hook.
let isManualUploadInFlight = false;

export const isManualUploadRunning = () => isManualUploadInFlight;

// Why an upload that found conflicts sent nothing, for a caller with no room to show the choices themselves
export const describeConflictsToResolve = conflictNames => `${conflictNames.join(', ')} changed on the server as`
  + ' well as on this device, so nothing was uploaded. Choose which copy to keep with Resolve Conflicts in the Backup &'
  + ' Sync Status, then upload again.';

const useUpload = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const spots = useSelector(state => state.spot.spots);
  const user = useSelector(state => state.user);

  const spotsRef = useRef(spots);
  spotsRef.current = spots;

  const {autoSaveNow} = useAutoSaveNow();
  const {checkValidDateTime} = useProject();
  const {
    addDatasetToProject,
    deleteAllSpotsInDataset,
    getDatasets,
    updateDataset,
    updateDatasetSpots,
    updateProfile,
    updateProject,
    uploadWebImage,
  } = useServerRequests();
  const {initializeImageUpload} = useUploadImages();

  /* Local State */

  // Kept apart from uploadStatusMessage, which each upload step replaces
  const [backupStatusMessage, setBackupStatusMessage] = useState('');
  const [uploadStatusMessage, setUploadStatusMessage] = useState('');

  /* Internal Functions */

  // projectId is the project an upload started with. Once another is open, the upload's results must not touch it.
  const isProjectStillOpen = projectId => store.getState().project.project?.id === projectId;

  const uploadDataset = async (dataset, projectId) => {
    try {
      setUploadStatusMessage(`Uploading dataset ${dataset.name}...`);
      let datasetCopy = JSON.parse(JSON.stringify(dataset));
      delete datasetCopy.spotIds;
      delete datasetCopy.images;  // No longer written, but datasets stored before then still carry it
      const resJSON = await updateDataset(datasetCopy);
      if (resJSON.modified_on_server) {
        console.log(dataset.name + ': Dataset that was uploaded:', resJSON);
        await addDatasetToProject(projectId, dataset.id);
        setUploadStatusMessage(`Finished uploading dataset ${dataset.name}...`);
        await uploadSpots(dataset);
        if (!isProjectStillOpen(projectId)) return;
        // An edit made while this was going up changed the timestamp and still has to go up, so it stays queued
        const liveDataset = store.getState().project.datasets[dataset.id];
        if (liveDataset && liveDataset.modified_timestamp !== dataset.modified_timestamp) {
          console.log(dataset.name + ': Edited during upload, keeping it queued for the next sync.');
        }
        else dispatch(removePendingDatasetId(dataset.id));
        // Server stores our timestamp verbatim, so it now has this copy - record it as the new base.
        dispatch(setLastSyncedDatasetTimestamp({id: dataset.id, timestamp: dataset.modified_timestamp}));
      }
      else {
        // Server didn't take our copy (its copy is >= ours). Only a real conflict when we actually had a
        // pending local edit for this dataset - otherwise this is a benign no-op (a full push re-uploads
        // every dataset, including unchanged ones, which the server correctly reports as not-newer).
        setUploadStatusMessage(`Dataset ${dataset.name} has a newer copy on the server; needs conflict resolution.`);
        const pendingIds = store.getState().connections.pendingUploadDatasetIds.map(String);
        const isPendingLocalEdit = isProjectStillOpen(projectId) && pendingIds.includes(String(dataset.id));
        if (isPendingLocalEdit) dispatch(addConflictedDatasetId(dataset.id));
      }
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Dataset Properties...', err);
      throw toError(err);
    }
  };

  // Upload Spots
  const uploadSpots = async (dataset) => {
    let datasetSpots;
    if (dataset.spotIds) {
      const idsSet = new Set(dataset.spotIds);
      datasetSpots = Object.values(spotsRef.current).filter(spot => idsSet.has(spot.properties.id));
      datasetSpots.forEach(spotValue => checkValidDateTime(spotValue));
    }
    try {
      if (isEmpty(datasetSpots)) {
        setUploadStatusMessage('There are no spots to upload.');
        await deleteAllSpotsInDataset(dataset.id);
      }
      else {
        const spotCollection = {
          type: 'FeatureCollection',
          features: Object.values(datasetSpots),
        };
        console.log(dataset.name + ': Uploading Spots...', spotCollection);
        setUploadStatusMessage(`Uploading ${dataset.name} spots...`);
        await updateDatasetSpots(dataset.id, spotCollection);
        // A Spot edited again while it was going up still has changes the server has not seen
        const liveSpots = store.getState().spot.spots;
        const uploadedSpotIds = datasetSpots
          .filter(spot => liveSpots[spot.properties.id]?.properties.modified_timestamp
            === spot.properties.modified_timestamp)
          .map(spot => spot.properties.id);
        dispatch(removedSampleSpotIdsToUpload(uploadedSpotIds));
        dispatch(setSpotsUploadedTimestamp(Date.now()));
        setUploadStatusMessage(`Finished uploading ${dataset.name} spots.`);
      }
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Project Spots.', err);
      setUploadStatusMessage(`${dataset.name}: Error Uploading Spots.\n\n ${err}\n`);
      // The server rejects a spot that belongs to two datasets; drop it from this one and let the user retry.
      const errMsg = typeof err === 'string' ? err : (err?.message ?? String(err));
      if (errMsg.startsWith('Spot(s) already exist in another dataset')) {
        const spotId = parseInt(errMsg.split(')')[1].split('(')[1].split(')')[0], 10);
        dispatch(deletedSpotIdFromDataset({datasetId: dataset.id, spotId: spotId}));
        alert('Fixed Spot in Another Dataset Error',
          'Spot removed from ' + dataset.name + '. Please try uploading again.');
      }
      throw toError(err);
    }
  };

  /* Exported Functions */

  // Returns why a manual upload can't start, or nothing once it has started. endManualUpload ends it.
  const startManualUpload = () => {
    if (isManualUploadInFlight) return 'Please wait for the current upload to finish before starting another.';
    if (store.getState().connections.isAutoSyncing) {
      return 'A sync with the server is running. Please wait for it to finish, then try again.';
    }
    isManualUploadInFlight = true;
    return undefined;
  };

  const endManualUpload = () => {
    isManualUploadInFlight = false;
  };

  // Resolve a conflict by keeping the device's copy. Re-adding the dataset as a new object counts as a change, so
  // propagateModifiedTimestamps stamps it with the current time and the server takes it over its newer copy. The
  // project is stamped and flagged for sync too, so push it as well, or that flag lingers as a phantom "pending sync".
  // The server can still turn the copy down, when its own carries a later time, and then the conflict stays.
  const keepDeviceConflict = async (datasetId) => {
    const dataset = store.getState().project.datasets[datasetId];
    if (!dataset) return;
    const busyMessage = startManualUpload();
    if (busyMessage) throw Error(busyMessage);
    try {
      dispatch(addedDataset({...dataset}));
      const stampedTimestamp = store.getState().project.datasets[datasetId].modified_timestamp;
      await uploadDatasetsByIds([datasetId]);
      // Recorded as the base only when the server took this copy
      if (store.getState().connections.lastSyncedDatasetTimestamps[datasetId] !== stampedTimestamp) {
        throw Error(`The server still has a newer copy of ${dataset.name}, so this device's copy was not uploaded.`
          + ' Check that this device\'s date and time are right, then try again.');
      }
      dispatch(clearConflictedDatasetId(datasetId));
      await uploadProject();
    }
    finally {
      endManualUpload();
    }
  };

  // Fetch the server datasets and route each one via classifyDatasetChange (see syncConflicts.helpers). Read live from
  // the store, login included, so a stale closure can't misjudge or send a login since replaced.
  const classifyServerDatasets = async () => {
    const {project: projectState, user: liveUser} = store.getState();
    if (!liveUser.encoded_login || isEmpty(projectState.project)) return {conflictIds: [], toPull: []};
    let res;
    try {
      res = await getDatasets(projectState.project.id, liveUser.encoded_login);
    }
    catch (err) {
      // A project not yet uploaded isn't on the server, so nothing there can have changed. Its upload creates it.
      if (toError(err).message !== PROJECT_NOT_FOUND_MESSAGE) throw err;
    }
    const serverDatasets = res?.datasets || [];
    // Read again once the server has answered, so an edit made while it was asked is counted
    const {connections, project: {datasets: localDatasets}} = store.getState();
    const livePendingIds = connections.pendingUploadDatasetIds.map(String);
    const baseTimestamps = connections.lastSyncedDatasetTimestamps;
    const conflictIds = [];
    const toPull = [];
    // Opened from the device and found still to be what the server has, so that is their base from now on
    const checkedBaseTimestamps = {};
    serverDatasets.forEach((serverDataset) => {
      // Opened from the device and not yet checked: the opened copy stands in for the base, and counts as an edit
      // the server may not have, so any other copy there is a conflict. One deleted here since has no copy to keep.
      const openedTimestamp = localDatasets[serverDataset.id]
        ? connections.uncheckedDatasetTimestamps[serverDataset.id] : undefined;
      const {status} = classifyDatasetChange({
        serverTimestamp: serverDataset.modified_timestamp,
        base: openedTimestamp ?? baseTimestamps[serverDataset.id],
        localTimestamp: localDatasets[serverDataset.id]?.modified_timestamp,
        isPendingLocalEdit: openedTimestamp != null || livePendingIds.includes(String(serverDataset.id)),
      });
      if (status === DATASET_STATUS.CONFLICT) conflictIds.push(String(serverDataset.id));
      else if (status === DATASET_STATUS.PULL) toPull.push(serverDataset);
      else if (openedTimestamp != null) checkedBaseTimestamps[serverDataset.id] = serverDataset.modified_timestamp;
    });
    if (!isEmpty(checkedBaseTimestamps)) dispatch(setLastSyncedDatasetTimestamps(checkedBaseTimestamps));
    // Edited here since it was last synced, and no longer on the server, so deleted there: a conflict too, or uploading
    // the edit would put it back without asking. One never synced (no base) is new here instead, and one the server
    // has no project for leaves nothing to tell from.
    if (res) {
      const serverDatasetIds = new Set(serverDatasets.map(serverDataset => String(serverDataset.id)));
      livePendingIds
        .filter(id => !serverDatasetIds.has(id) && localDatasets[id] && baseTimestamps[id] != null)
        .forEach(id => conflictIds.push(id));
    }
    return {conflictIds, toPull};
  };

  // Asks the server which datasets it changed since this device last synced them, the same check auto sync makes. One
  // changed here too is recorded as a conflict. Returns the ids of every dataset in conflict, and of those changed
  // only on the server, which are older here: an upload leaves them for the next sync to bring down. A conflict left
  // recorded for a dataset since deleted here is not counted, as with no copy here to keep it could never be resolved.
  const checkServerDatasets = async () => {
    const {conflictIds, toPull} = await classifyServerDatasets();
    // The whole of what is in conflict now, as auto sync records it: one recorded before stays only if found again
    dispatch(setConflictedDatasetIds(conflictIds));
    const {datasets} = store.getState().project;
    return {
      conflictIds: conflictIds.filter(id => datasets[id]),
      pullIds: toPull.map(dataset => String(dataset.id)),
    };
  };

  const initializeUpload = async () => {
    const busyMessage = startManualUpload();
    if (busyMessage) throw Error(busyMessage);
    activateKeepAwake();
    try {
      console.log('Initializing Upload...');
      // Nothing goes up while a dataset is in conflict, so that the user decides which copy is kept first
      const {conflictIds, pullIds} = await checkServerDatasets();
      if (conflictIds.length) {
        const {datasets} = store.getState().project;
        throw Error(describeConflictsToResolve(conflictIds.map(id => datasets[id]?.name || id)));
      }
      await uploadProject();
      await uploadDatasets(pullIds);
      if (Platform.OS !== 'web') {
        const imageStatus = await initializeImageUpload();
        projectUploadStatus = {...projectUploadStatus, images: imageStatus};
        // Clear the pending flag unless some images failed, so the status icon stops showing
        // "Pending Image Upload" after a successful manual upload (mirrors the auto-sync path).
        dispatch(setPendingImagesChanges((imageStatus?.failed || 0) > 0));
        dispatch(setIsImageTransferring(false));
      }
      return projectUploadStatus;
    }
    catch (err) {
      dispatch(addedStatusMessage(`\nUpload Failed!\n\n ${err}`));
      console.error('Upload Failed!', err);
      throw toError(err);
    }
    finally {
      // Release the wake lock on every path. A throw here used to skip it, leaving the screen awake indefinitely.
      deactivateKeepAwake();
      endManualUpload();
    }
  };

  // Upload the given datasets sequentially (server can't handle parallel dataset writes)
  const uploadDatasetsSequentially = async (datasets, label) => {
    if (!datasets.length) {
      console.log('No Datasets Found.');
      return true;
    }
    setUploadStatusMessage(`Uploading ${datasets.length} ${label}datasets...\n`);
    // A project opened, imported or deleted meanwhile stops the rest from going up under the old one
    const projectId = store.getState().project.project?.id;
    for (const dataset of datasets) {
      if (!isProjectStillOpen(projectId)) throw Error('The open project changed while its datasets were uploading.');
      await uploadDataset(dataset, projectId);
    }
    projectUploadStatus = {...projectUploadStatus, datasets: 'uploaded'};
    console.log('Completed uploading datasets!');
    setUploadStatusMessage(
      `Finished uploading ${datasets.length} ${label}Dataset${datasets.length === 1 ? '!' : 's!'}\n`);
    return true;
  };

  // Upload all datasets in the project but those checkServerDatasets found changed only on the server. One in conflict
  // is left alone too, in case it turned up after the check.
  const uploadDatasets = (pullIds = []) => {
    const skippedIds = [...store.getState().connections.conflictedDatasetIds.map(String), ...pullIds];
    const datasets = Object.values(store.getState().project.datasets);
    return uploadDatasetsSequentially(datasets.filter(dataset => !skippedIds.includes(String(dataset.id))), '');
  };

  // Upload only the datasets whose IDs are in the provided list. Read live from the store: an async
  // caller can close over a stale `projectDatasets` snapshot, sending an out-of-date timestamp the
  // server rejects as not-newer (modified_on_server: false), which wastes a sync cycle.
  const uploadDatasetsByIds = (datasetIds) => {
    const liveDatasets = store.getState().project.datasets;
    return uploadDatasetsSequentially(datasetIds.map(id => liveDatasets[id]).filter(Boolean), 'modified ');
  };

  const uploadFromWeb = async (imageId, imageFile) => {
    try {
      dispatch(setIsImageTransferring(true));
      let formData = new FormData();
      formData.append('name', imageFile.name);
      formData.append('image_file', imageFile);
      formData.append('id', imageId);
      formData.append('modified_timestamp', getTimestampFromId(imageId));  // A new image, made when its id was

      const res = await uploadWebImage(formData, user.encoded_login);
      console.log('Image Upload Res', res);
      return res;
    }
    catch (err) {
      console.error('Error Uploading Image:', err);
      dispatch(setIsImageTransferring(false));
      throw err;
    }
  };

  const uploadProfile = async (userValues) => {
    try {
      // The server echoes default_manual_measurement back as an integer (1/0); normalize to a real boolean so the
      // JSON payload sends true/false rather than the numeric value that came down on the last download.
      const userValuesToUpload = 'default_manual_measurement' in userValues
        ? {...userValues, default_manual_measurement: Boolean(userValues.default_manual_measurement)}
        : userValues;
      console.log('Uploading Profile...', userValuesToUpload);
      await updateProfile(userValuesToUpload);
    }
    catch (err) {
      console.error('Error uploading profile:', err);
      throw Error('Error uploading profile:', err);
    }
  };

  // Upload Project Properties
  const uploadProject = async () => {
    // Every upload starts here, so save to the device first
    setBackupStatusMessage('');
    setUploadStatusMessage('Saving the project to the device...');
    const {hasFailed, hasSaved} = await autoSaveNow();
    if (hasSaved) setBackupStatusMessage('Saved a backup of the current project to the device.');
    if (hasFailed) setBackupStatusMessage('Could not save a backup of the current project to the device.');
    // Read live from the store: an async caller (e.g. trySync) can close over a stale `project`
    // snapshot, which would make uploadedTimestamp mismatch the live store and never clear the flag.
    // Strip on the way out too: a project loaded before custom maps stopped storing the token still carries it.
    const liveProject = stripMapboxTokenFromProject(store.getState().project.project);
    console.log(`Uploading ${liveProject.description.project_name} Properties...`);
    setUploadStatusMessage(`Uploading ${liveProject.description.project_name} Properties...`);
    console.log('Uploading Project JSON', JSON.stringify(liveProject));
    const uploadedTimestamp = liveProject.modified_timestamp;
    const uploadProjectResponse = await updateProject(liveProject);
    console.log('Response Project JSON', JSON.stringify(uploadProjectResponse));

    // The server merges project-level data (tags, memos, templates) with its own copy and returns the
    // merged, authoritative project - so a project push never conflicts. Apply the merged response back as
    // the new base, unless a newer local edit landed mid-flight (already flagged for sync, retries next
    // cycle), or a different project was opened, in which case don't clobber it.
    const isUploadedCopyStillOpen = isProjectStillOpen(liveProject.id)
      && store.getState().project.project.modified_timestamp === uploadedTimestamp;
    if (!isEmpty(uploadProjectResponse) && isUploadedCopyStillOpen) {
      dispatch(addedProjectFromServer(uploadProjectResponse));
      dispatch(clearProjectSyncNeeded());
      // Local now matches the server's merged copy - record its timestamp as the new base.
      dispatch(setLastSyncedProjectTimestamp(uploadProjectResponse.modified_timestamp));
    }
    setUploadStatusMessage(`Finished uploading ${liveProject.description.project_name} Properties.`);
    return true;
  };

  return {
    backupStatusMessage,
    checkServerDatasets,
    classifyServerDatasets,
    endManualUpload,
    initializeUpload,
    keepDeviceConflict,
    startManualUpload,
    uploadDatasets,
    uploadDatasetsByIds,
    uploadFromWeb,
    uploadProfile,
    uploadProject,
    uploadStatusMessage,
  };
};

export default useUpload;
