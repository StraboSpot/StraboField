import {useRef, useState} from 'react';
import {Platform} from 'react-native';

import {activateKeepAwake, deactivateKeepAwake} from '@sayem314/react-native-keep-awake';
import {useDispatch, useSelector} from 'react-redux';

import {
  classifyDatasetChange,
  DATASET_STATUS,
  getDatasetBase,
  mergeDatasetSpots,
  selectPendingUploadDatasetIds,
} from './syncConflicts.helpers';
import {useAutoSaveNow} from './useAutoSave';
import useUploadImages from './useUploadImages';
import {
  clearConflictedDatasetId,
  clearProjectSyncNeeded,
  setConflictedDatasetIds,
  setConflictedSpotsOfDataset,
  setLastSyncedDatasetTimestamp,
  setLastSyncedDatasetTimestamps,
  setLastSyncedProjectTimestamp,
  setLocalSaveNeeded,
  setPendingImagesChanges,
  setSpotsUploadedTimestamp,
} from '../../modules/connections/connections.slice';
import {addedStatusMessage} from '../../modules/home/home.slice';
import useImageFileVersions from '../../modules/images/useImageFileVersions';
import {stripMapboxTokenFromProject} from '../../modules/maps/custom-maps/customMaps.helpers';
import {
  addedDataset,
  addedProjectFromServer,
  deletedSpotIdFromDataset,
  mergedDatasetFromServer,
  removedDatasetDeleteUploaded,
  removedExpectedServerSpotTimestamps,
  removedSampleSpotIdsToUpload,
  removedSpotChangeUploaded,
  setIsImageTransferring,
} from '../../modules/project/projects.slice';
import useProject from '../../modules/project/useProject';
import {addedSpotsFromServer, editedOrCreatedSpots} from '../../modules/spots/spots.slice';
import {getTimestampFromId, isEmpty, isSameId, toError} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {store} from '../../store/ConfigureStore';
import useServerRequests from '../network/useServerRequests';

// What the server answers when asked for the datasets of a project it doesn't have
const PROJECT_NOT_FOUND_MESSAGE = 'Project not found';

// What the server answers when asked to move a Spot it doesn't have, e.g. "Spot 17968551276063 not found."
const isSpotNotFoundError = err => /^Spot \S+ not found/.test(toError(err).message);

// A Spot in conflict waits for the user to choose which copy to keep, so neither its change nor its move nor its
// delete goes up until then
const isSpotInConflict = spotId => store.getState().connections.conflictedSpots
  .some(conflict => isSameId(conflict.spotId, spotId));

// A dataset as the server takes it: its Spot ids go up as the Spots themselves. images is no longer written, but
// datasets stored before then still carry it.
const getDatasetToSend = ({images, spotIds, ...dataset}) => dataset;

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
  const {keepDeviceImageFiles} = useImageFileVersions();
  const {
    addDatasetToProject,
    deleteDataset,
    deleteDatasetSpot,
    getDatasets,
    getDatasetSpots,
    moveSpotToDataset,
    updateDataset,
    updateProfile,
    updateProject,
    updateProjectDatasetsSpots,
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

  const uploadDataset = async (dataset, projectId, spotOptions) => {
    try {
      setUploadStatusMessage(`Uploading dataset ${dataset.name}...`);
      const resJSON = await updateDataset(getDatasetToSend(dataset));
      if (resJSON.modified_on_server) {
        console.log(dataset.name + ': Dataset that was uploaded:', resJSON);
        await addDatasetToProject(projectId, dataset.id);
        setUploadStatusMessage(`Finished uploading dataset ${dataset.name}...`);
        await uploadSpots(dataset, projectId, spotOptions);
        if (!isProjectStillOpen(projectId)) return;
        // Server stores our timestamp verbatim, so it now has this copy - record it as the new base. An edit made while
        // this was going up changed the timestamp, so the dataset still has changes to upload.
        dispatch(setLastSyncedDatasetTimestamp({id: dataset.id, timestamp: dataset.modified_timestamp}));
      }
      // The server turns down a copy no newer than its own: saved from elsewhere since the sync checked it, as when
      // another device synced meanwhile. Nothing is lost: this device's changes stay to go up, and the next sync
      // merges them with the server's copy Spot by Spot, asking the user only about a Spot changed on both. A full
      // upload sends unchanged datasets too, which the server turns down the same way, with nothing to merge.
      else setUploadStatusMessage(`Dataset ${dataset.name} changed on the server meanwhile, so it goes up next sync.`);
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Dataset Properties...', err);
      throw toError(err);
    }
  };

  // The Spots moved into the dataset since the last upload. They go up before its Spots do: a Spot sent under its new
  // dataset while the server still has it in the old one ends up in both.
  const uploadMovesInto = async (dataset, projectId) => {
    const moves = store.getState().project.movedSpotsToUpload.filter(move => isSameId(move.datasetId, dataset.id)
      && !isSpotInConflict(move.spotId));
    for (const move of moves) {
      if (!isProjectStillOpen(projectId)) return;
      // The server gives the Spot the timestamp sent, so it is the Spot's own: a later one would have the server turn
      // down the Spot when it goes up next, as an older copy
      const spotTimestamp = spotsRef.current[move.spotId]?.properties.modified_timestamp ?? dataset.modified_timestamp;
      try {
        await moveSpotToDataset(move.spotId, dataset.id, spotTimestamp);
      }
      catch (err) {
        // Made and moved since the last upload, so not on the server yet: it goes up with this dataset's Spots
        if (!isSpotNotFoundError(err)) throw err;
      }
      dispatch(removedSpotChangeUploaded(move));
    }
  };

  // The Spots deleted from the dataset since the last upload. Each is sent with the project and the dataset, whose
  // timestamps the server sets to the ones sent.
  const uploadDeletesFrom = async (dataset, projectId) => {
    const deletes = store.getState().project.deletedSpotsToUpload.filter(
      deleted => isSameId(deleted.datasetId, dataset.id) && !isSpotInConflict(deleted.spotId));
    for (const deleted of deletes) {
      if (!isProjectStillOpen(projectId)) return;
      await deleteDatasetSpot({
        datasets: [getDatasetToSend(dataset)],
        project: stripMapboxTokenFromProject(store.getState().project.project),
        spotId: deleted.spotId,
      });
      dispatch(removedSpotChangeUploaded({...deleted, isDelete: true}));
    }
  };

  // The server adds or updates the Spots sent and leaves the dataset's others as they are, so Spots added on another
  // device stay. What was deleted or moved here goes up on its own, as an upload has nothing to send for it.
  const uploadSpots = async (dataset, projectId, {isSendingAllSpots = false} = {}) => {
    let datasetSpots;
    if (dataset.spotIds) {
      const idsSet = new Set(dataset.spotIds);
      // Only the Spots changed since the server last had them: those the project's record holds, and, changed before
      // the app kept one, those changed since the dataset was last synced. A dataset never synced sends them all, as
      // does one put back on the server after it was deleted there (isSendingAllSpots).
      const {connections, project: {expectedServerTimestamps}} = store.getState();
      const base = getDatasetBase(connections, dataset.id);
      const isChanged = spot => isSendingAllSpots || base == null
        || spot.properties.id in expectedServerTimestamps.spots || spot.properties.modified_timestamp > base;
      datasetSpots = Object.values(spotsRef.current).filter(spot => idsSet.has(spot.properties.id) && isChanged(spot)
        && !isSpotInConflict(spot.properties.id));
      datasetSpots.forEach(spotValue => checkValidDateTime(spotValue));
    }
    try {
      await uploadMovesInto(dataset, projectId);
      if (!isProjectStillOpen(projectId)) return;
      if (isEmpty(datasetSpots)) setUploadStatusMessage('There are no spots to upload.');
      else {
        const spotCollection = {
          type: 'FeatureCollection',
          features: Object.values(datasetSpots),
        };
        console.log(dataset.name + ': Uploading Spots...', spotCollection);
        setUploadStatusMessage(`Uploading ${dataset.name} spots...`);
        // The whole project goes too: one sent without some fields loses them on the server
        const project = stripMapboxTokenFromProject(store.getState().project.project);
        await updateProjectDatasetsSpots(
          {project: {...project, datasets: [{...getDatasetToSend(dataset), spots: spotCollection}]}});
        // A Spot edited again while it was going up still has changes the server has not seen
        const liveSpots = store.getState().spot.spots;
        const uploadedSpotIds = datasetSpots
          .filter(spot => liveSpots[spot.properties.id]?.properties.modified_timestamp
            === spot.properties.modified_timestamp)
          .map(spot => spot.properties.id);
        dispatch(removedSampleSpotIdsToUpload(uploadedSpotIds));
        dispatch(removedExpectedServerSpotTimestamps(uploadedSpotIds));
        dispatch(setSpotsUploadedTimestamp(Date.now()));
        setUploadStatusMessage(`Finished uploading ${dataset.name} spots.`);
      }
      await uploadDeletesFrom(dataset, projectId);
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

  // Resolve a conflict by keeping the device's copy. Uploads go Spot by Spot and send only what changed here, so the
  // server's copy is merged in first: its Spots changed only there are taken, and this device's copy of each changed
  // on both sides is kept and sent. Otherwise this device would never get those, as the server then holds this copy's
  // timestamp. Deleted there, the dataset goes back up whole. Re-adding the dataset as a new object counts as a
  // change, so propagateModifiedTimestamps stamps it with the current time and the server takes it over its newer
  // copy. The project is stamped and flagged for sync too, so push it as well, or that flag lingers as a phantom
  // "pending sync". The server can still turn the copy down, when its own carries a later time, and then the conflict
  // stays.
  const keepDeviceConflict = async (datasetId) => {
    if (!store.getState().project.datasets[datasetId]) return;
    const busyMessage = startManualUpload();
    if (busyMessage) throw Error(busyMessage);
    try {
      const {project: projectState, user: liveUser} = store.getState();
      let res;
      try {
        res = await getDatasets(projectState.project.id, liveUser.encoded_login);
      }
      catch (err) {
        // The whole project is gone from the server, so this dataset is too
        if (toError(err).message !== PROJECT_NOT_FOUND_MESSAGE) throw err;
      }
      const serverDataset = (res?.datasets || []).find(serverCopy => isSameId(serverCopy.id, datasetId));
      if (serverDataset) await mergeServerDataset(serverDataset, liveUser.encoded_login, {isKeepingDevice: true});
      // Put back whole, so none of its Spots is in conflict with a server copy any more
      else dispatch(setConflictedSpotsOfDataset({conflicts: [], datasetId: datasetId}));
      const dataset = store.getState().project.datasets[datasetId];
      if (!dataset) return;  // Deleted here meanwhile
      dispatch(addedDataset({...dataset}));
      const stampedTimestamp = store.getState().project.datasets[datasetId].modified_timestamp;
      await uploadDatasetsByIds([datasetId], {isSendingAllSpots: !serverDataset});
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

  // Merges the server's copy of a dataset changed on both sides into this one, Spot by Spot (mergeDatasetSpots). Spots
  // changed only there are taken, and those changed only here stay to go up. A Spot changed on both stays as it is
  // here, recorded in conflict with the server's copy for the user to choose between. Returns false, merging nothing,
  // when the dataset's name differs, as nothing records which side renamed it, so it can only be kept whole. The
  // server's copy then becomes the base, as this one now has everything it had. isKeepingDevice, when the user kept
  // this device's copy over a conflict, merges all the same, with this device's copy of each Spot changed on both
  // sides, which is recorded as changed since the server's and stamped now, so the server takes it over its own.
  const mergeServerDataset = async (serverDataset, encodedLogin, {isKeepingDevice = false} = {}) => {
    const featureCollection = await getDatasetSpots(serverDataset.id, encodedLogin);
    // Read once the server has answered, so a change made meanwhile is counted
    const {connections, project: projectState, spot: spotState} = store.getState();
    const id = String(serverDataset.id);
    const localDataset = projectState.datasets[id];
    if (!localDataset) return true;  // Deleted here meanwhile, which the next sync sends
    // The name is the one field of a dataset's own that is edited
    if (!isKeepingDevice && 'name' in serverDataset && serverDataset.name !== localDataset.name) return false;
    const serverSpots = featureCollection?.features || [];
    const {conflictSpotIds, newRecords, spotIds, spotsToTake} = mergeDatasetSpots({
      // Kept over a conflict, it can be one opened from the device or from before bases were kept. With no sync to go
      // by (the time a copy was opened says nothing of what the server had), which side changed what is unknown, so
      // every Spot here counts as changed and this device's copy wins each.
      base: connections.lastSyncedDatasetTimestamps[id] ?? (isKeepingDevice ? -Infinity : undefined),
      deletedSpotIds: projectState.deletedSpotsToUpload.filter(deleted => isSameId(deleted.datasetId, id))
        .map(deleted => deleted.spotId),
      expectedTimestamps: projectState.expectedServerTimestamps.spots,
      localSpotIds: localDataset.spotIds || [],
      movedSpots: projectState.movedSpotsToUpload,
      serverSpots: serverSpots,
      spots: spotState.spots,
      // Kept over a conflict, these are this device's like every other Spot in conflict
      unresolvedSpotIds: connections.conflictedSpots.filter(conflict => isSameId(conflict.datasetId, id))
        .map(conflict => conflict.spotId),
    });
    const getServerSpot = spotId => serverSpots.find(spot => isSameId(spot.properties.id, spotId)) ?? null;
    const keptDeviceRecords = isKeepingDevice ? Object.fromEntries(conflictSpotIds.map(spotId => (
      [spotId, getServerSpot(spotId)?.properties.modified_timestamp ?? null]))) : {};
    // Each by the id as the Spot holds it, as the merge gives them as strings
    const conflicts = isKeepingDevice ? [] : conflictSpotIds.map((spotId) => {
      const serverSpot = getServerSpot(spotId);
      return {serverSpot: serverSpot, spotId: (spotState.spots[spotId] ?? serverSpot)?.properties.id ?? spotId};
    });
    dispatch(setConflictedSpotsOfDataset({conflicts: conflicts, datasetId: localDataset.id}));
    dispatch(addedSpotsFromServer(spotsToTake));
    dispatch(mergedDatasetFromServer({
      id: localDataset.id,
      modified_timestamp: Math.max(localDataset.modified_timestamp, serverDataset.modified_timestamp + 1),
      newRecords: {...newRecords, ...keptDeviceRecords},
      spotIds: spotIds,
    }));
    const keptDeviceSpots = Object.keys(keptDeviceRecords).map(spotId => spotState.spots[spotId]).filter(Boolean);
    if (!isEmpty(keptDeviceSpots)) dispatch(editedOrCreatedSpots(keptDeviceSpots));
    // Their image files go up over the server's too
    if (isKeepingDevice) keepDeviceImageFiles(keptDeviceSpots, conflictSpotIds.map(getServerSpot).filter(Boolean));
    dispatch(setLastSyncedDatasetTimestamps({[id]: serverDataset.modified_timestamp}));
    // Loads don't flag a device save (listenerMiddleware), but this lands in the open project
    dispatch(setLocalSaveNeeded());
    return true;
  };

  // Fetch the server datasets and route each one via classifyDatasetChange (see syncConflicts.helpers). One changed on
  // both sides is merged Spot by Spot, and a conflict only when that can't be done. Read live from the store, login
  // included, so a stale closure can't misjudge or send a login since replaced. Returns the ids of the datasets in
  // conflict and of those merged, and the server's copies of those to pull.
  const classifyServerDatasets = async () => {
    const {project: projectState, user: liveUser} = store.getState();
    if (!liveUser.encoded_login || isEmpty(projectState.project)) return {conflictIds: [], mergedIds: [], toPull: []};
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
    const liveState = store.getState();
    const {connections, project: {datasets: localDatasets}} = liveState;
    const livePendingIds = selectPendingUploadDatasetIds(liveState);
    const baseTimestamps = connections.lastSyncedDatasetTimestamps;
    const {deletedDatasetIdsToUpload} = liveState.project;
    const isDeletedHere = id => deletedDatasetIdsToUpload.some(deletedId => isSameId(deletedId, id));
    const conflictIds = [];
    const toMerge = [];
    const toPull = [];
    // Not yet checked and found still to be what the server has, so that is their base from now on
    const checkedBaseTimestamps = {};
    serverDatasets.forEach((serverDataset) => {
      const id = String(serverDataset.id);
      const localDataset = localDatasets[id];
      // Its delete goes up with this sync, so nothing of it is brought back down
      if (!localDataset && isDeletedHere(id)) return;
      // Here with no base from a sync: opened from the device, or the app updated from a build that kept none. The copy
      // opened, or with none the copy here, stands in for the base and counts as an edit the server may not have, so
      // any other copy there is a conflict rather than pulled over it. One deleted here since has no copy to keep.
      const isUnchecked = !!localDataset && baseTimestamps[id] == null;
      const base = getDatasetBase(connections, id);
      // A Spot still in conflict is this device's copy until the user chooses, so the dataset holding it is merged
      // rather than pulled over it, even with nothing else to upload
      const hasSpotInConflict = connections.conflictedSpots.some(conflict => isSameId(conflict.datasetId, id));
      const status = classifyDatasetChange({
        serverTimestamp: serverDataset.modified_timestamp,
        base: isUnchecked ? base ?? localDataset.modified_timestamp : base,
        isPendingLocalEdit: isUnchecked || hasSpotInConflict || livePendingIds.includes(id),
      });
      // One not yet checked has no base to tell what changed on which side, so it stays whole for the user
      if (status === DATASET_STATUS.CONFLICT && isUnchecked) conflictIds.push(id);
      else if (status === DATASET_STATUS.CONFLICT) toMerge.push(serverDataset);
      else if (status === DATASET_STATUS.PULL) toPull.push(serverDataset);
      else if (isUnchecked) checkedBaseTimestamps[id] = serverDataset.modified_timestamp;
    });
    if (!isEmpty(checkedBaseTimestamps)) dispatch(setLastSyncedDatasetTimestamps(checkedBaseTimestamps));
    // A dataset deleted here that the server doesn't have, never uploaded or deleted there too, has no delete to send
    const serverHasDataset = id => serverDatasets.some(serverDataset => isSameId(serverDataset.id, id));
    deletedDatasetIdsToUpload.filter(id => !serverHasDataset(id))
      .forEach(id => dispatch(removedDatasetDeleteUploaded(id)));
    // Edited here since it was last synced, and no longer on the server, so deleted there: a conflict too, or uploading
    // the edit would put it back without asking. One never synced (no base) is new here instead, and one the server
    // has no project for leaves nothing to tell from.
    if (res) {
      const serverDatasetIds = new Set(serverDatasets.map(serverDataset => String(serverDataset.id)));
      livePendingIds
        .filter(id => !serverDatasetIds.has(id) && localDatasets[id] && baseTimestamps[id] != null)
        .forEach(id => conflictIds.push(id));
    }
    const mergedIds = [];
    for (const serverDataset of toMerge) {
      // A project opened meanwhile has none of these datasets, so there is nothing left to merge them into
      if (store.getState().project.project?.id !== projectState.project.id) break;
      if (await mergeServerDataset(serverDataset, liveUser.encoded_login)) mergedIds.push(String(serverDataset.id));
      else conflictIds.push(String(serverDataset.id));
    }
    return {conflictIds, mergedIds, toPull};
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
      await uploadDatasetDeletes();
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
  const uploadDatasetsSequentially = async (datasets, label, spotOptions) => {
    if (!datasets.length) {
      console.log('No Datasets Found.');
      return true;
    }
    setUploadStatusMessage(`Uploading ${datasets.length} ${label}datasets...\n`);
    // A project opened, imported or deleted meanwhile stops the rest from going up under the old one
    const projectId = store.getState().project.project?.id;
    // A move sets both datasets' timestamps on the server to the Spot's, so the datasets Spots moved into go first. The
    // ones they left then go up after the move and set their own again, rather than being taken back to the Spot's.
    const {movedSpotsToUpload} = store.getState().project;
    const isMovedInto = dataset => movedSpotsToUpload.some(move => isSameId(move.datasetId, dataset.id));
    const datasetsInOrder = [...datasets.filter(isMovedInto), ...datasets.filter(dataset => !isMovedInto(dataset))];
    for (const dataset of datasetsInOrder) {
      if (!isProjectStillOpen(projectId)) throw Error('The open project changed while its datasets were uploading.');
      await uploadDataset(dataset, projectId, spotOptions);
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
  const uploadDatasetsByIds = (datasetIds, spotOptions) => {
    const liveDatasets = store.getState().project.datasets;
    return uploadDatasetsSequentially(datasetIds.map(id => liveDatasets[id]).filter(Boolean), 'modified ', spotOptions);
  };

  // The datasets deleted here, which the server deletes only when asked to. Sent after the datasets are uploaded, as a
  // Spot moved out of one goes up with the dataset it moved to: deleting the dataset there first would delete it too.
  // classifyServerDatasets leaves only those the server still has.
  const uploadDatasetDeletes = async () => {
    const projectId = store.getState().project.project?.id;
    for (const datasetId of store.getState().project.deletedDatasetIdsToUpload) {
      if (!isProjectStillOpen(projectId)) return;
      await deleteDataset(datasetId);
      dispatch(removedDatasetDeleteUploaded(datasetId));
    }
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
    uploadDatasetDeletes,
    uploadDatasets,
    uploadDatasetsByIds,
    uploadFromWeb,
    uploadProfile,
    uploadProject,
    uploadStatusMessage,
  };
};

export default useUpload;
