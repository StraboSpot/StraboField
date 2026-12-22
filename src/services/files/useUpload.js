import {useState} from 'react';

import * as Sentry from '@sentry/react-native';
import {useDispatch, useSelector} from 'react-redux';

import {getPartValue, mergeValue, PROJECT_PART, setPartValues} from './projectMerge.helpers';
import {mergeConflictedSpots} from './spotMerge.helpers';
import {
  compareDatasetsWithServer,
  getDatasetBase,
  mergeDatasetSpots,
  selectConflictedSpots,
} from './syncConflicts.helpers';
import {useAutoSaveNow} from './useAutoSave';
import {
  clearConflictedDatasetId,
  clearProjectSyncNeeded,
  setDatasetConflicts,
  setLastSyncedDatasets,
  setLastSyncedProject,
  setLocalSaveNeeded,
  setSpotsUploadedTimestamp,
} from '../../modules/connections/connections.slice';
import useImageFileVersions from '../../modules/images/useImageFileVersions';
import {stripMapboxTokenFromProject} from '../../modules/maps/custom-maps/customMaps.helpers';
import {closeMapsHeldBySpots, deleteDatasetWithSamples} from '../../modules/project/datasets/useDeleteDataset';
import {
  addedDataset,
  addedProjectFromServer,
  DELETION_TYPE,
  deletedSpotIdFromDataset,
  getTagIdOfTagSpotDeletionId,
  mergedDatasetFromServer,
  normalizeProject,
  removedDatasetDeleteUploaded,
  removedDeletionsUploaded,
  removedExpectedServerSpotTimestamps,
  removedSampleSpotIdsToUpload,
  removedSpotChangeUploaded,
  setIsImageTransferring,
} from '../../modules/project/projects.slice';
import useProject from '../../modules/project/useProject';
import {getLatestTimestamp, getSpotName} from '../../modules/spots/spots.helpers';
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
const isSpotChangeHeld = spotId => selectConflictedSpots(store.getState())
  .some(conflict => isSameId(conflict.spotId, spotId));

// The most items the server takes in one request to record deletes
const MAX_DELETIONS_PER_REQUEST = 1000;

// The part of the project a delete is of (a PROJECT_PART), by DELETION_TYPE. A Spot taken out of a tag is part of the
// tag.
const DELETION_PART_TYPES = {
  [DELETION_TYPE.MEMO]: PROJECT_PART.MEMO,
  [DELETION_TYPE.TAG]: PROJECT_PART.TAG,
  [DELETION_TYPE.TAG_SPOT]: PROJECT_PART.TAG,
  [DELETION_TYPE.TEMPLATE]: PROJECT_PART.TEMPLATE,
};

// A delete of a part of the project in conflict waits for the user to choose, as the part goes up with the server's
// value until then, and choosing the server's copy puts the item back
const isDeletionHeld = (deletion, conflictedProjectParts) => {
  const partType = DELETION_PART_TYPES[deletion.type];
  const itemId = deletion.type === DELETION_TYPE.TAG_SPOT ? getTagIdOfTagSpotDeletionId(deletion.id) : deletion.id;
  return conflictedProjectParts.some(part => part.type === partType && isSameId(part.id, itemId));
};

// A dataset as the server takes it: its Spot ids go up as the Spots themselves. images is no longer written, but
// datasets stored before then still carry it. A name in conflict goes as the server's, or this device's would be
// written over it before the user chooses.
const getDatasetToSend = ({images, spotIds, ...dataset}) => {
  const nameConflict = getNameConflict(dataset.id);
  return nameConflict ? {...dataset, name: nameConflict.serverName} : dataset;
};

// The dataset's name in conflict, if it is
const getNameConflict = datasetId => store.getState().connections.conflictedDatasetNames
  .find(conflict => isSameId(conflict.datasetId, datasetId));

// The server can't handle parallel dataset writes, so a sync the user starts (the Sync modal, QA/QC, keeping this
// device's copy over a conflict) and auto sync never run at once. Module scope, since every page with a sync modal
// runs its own copy of this hook.
let isManualSyncInFlight = false;

export const isManualSyncRunning = () => isManualSyncInFlight;

const useUpload = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const user = useSelector(state => state.user);

  const {autoSaveNow} = useAutoSaveNow();
  const {keepDeviceImageFiles} = useImageFileVersions();
  const {checkValidDateTime} = useProject();
  const {
    addDatasetToProject,
    deleteDataset,
    deleteDatasetSpot,
    getDatasets,
    getDatasetSpots,
    getProjectDeletionTypes,
    moveSpotToDataset,
    recordProjectDeletions,
    updateDataset,
    updateProfile,
    updateProject,
    updateProjectDatasetsSpots,
    uploadWebImage,
  } = useServerRequests();

  /* Local State */

  // Why the backup saved before an upload failed, for the sync modal to warn of
  const [backupStatusMessage, setBackupStatusMessage] = useState('');

  /* Internal Functions */

  // Deleted on the server and unchanged here, so deleted here as the user's delete would, with the Spots, datasets and
  // map as they are now. The server no longer has it, so its delete has nothing to go up for.
  const deleteDatasetGoneFromServer = (datasetId) => {
    const {map, project: {datasets}, spot: {spots}} = store.getState();
    deleteDatasetWithSamples({dataset: datasets[datasetId], datasets: datasets, spots: spots}, dispatch,
      spotsToDelete => closeMapsHeldBySpots(spotsToDelete, map, dispatch));
    dispatch(removedDatasetDeleteUploaded(datasetId));
  };

  // The live project as every request that sends it whole sends it, the project's own upload and each dataset's Spot
  // saves and deletes alike: the server takes the copy sent over its own, so each part in conflict goes with the
  // server's value, or the server's would be written over before the user chooses, and the conflict would go unnoticed
  // once both sides read the same. Without the Mapbox token too, which a project loaded before custom maps stopped
  // storing it still carries.
  const getProjectToSend = () => setPartValues(stripMapboxTokenFromProject(store.getState().project.project),
    store.getState().connections.conflictedProjectParts, 'server');

  // projectId is the project an upload started with. Once another is open, the upload's results must not touch it.
  const isProjectStillOpen = projectId => store.getState().project.project?.id === projectId;

  // Merges the server's copy of a dataset into this one, Spot by Spot (mergeDatasetSpots): one changed on both sides,
  // or opened from the device and not yet checked. Spots changed only there are taken, and those changed only here stay
  // to go up. A Spot changed on both is merged feature by feature (mergeSpot) and goes up as changed since the server's
  // copy. One with a feature changed on both, or that can't be merged, stays as it is here, recorded in conflict with
  // the server's copy for the user to choose between. So does a name changed on both, while one changed on one side
  // only is taken from that side. The server's copy then becomes the base, as this one now has everything it had.
  // isKeepingDevice, when the user kept this device's copy over a conflict, merges all the same, with this device's
  // copy of each Spot changed on both sides, which is recorded as changed since the server's and stamped later, so the
  // server takes it over its own. isServerChangeTaken says whether the merge took a Spot or the name from the server or
  // dropped a Spot the server no longer has, and mergedSpotNames which Spots now hold changes from both sides.
  const mergeServerDataset = async (serverDataset, encodedLogin, {isKeepingDevice = false} = {}) => {
    const featureCollection = await getDatasetSpots(serverDataset.id, encodedLogin);
    // Read once the server has answered, so a change made meanwhile is counted
    const {connections, project: projectState, spot: spotState} = store.getState();
    const id = String(serverDataset.id);
    const localDataset = projectState.datasets[id];
    // Deleted here meanwhile, which the next sync sends
    if (!localDataset) return {isServerChangeTaken: false, mergedSpotNames: []};
    // The name is the one field of a dataset's own that is edited. One found in conflict before stays so while the two
    // differ: the server has had its own name in place of this device's since, so this one reads as a change here.
    const baseName = connections.lastSyncedDatasetNames[id];
    const nameMerge = isKeepingDevice || serverDataset.name === undefined ? {value: localDataset.name} : mergeValue({
      base: baseName,
      device: localDataset.name,
      isBaseKnown: baseName !== undefined && !getNameConflict(id),
      server: serverDataset.name,
    });
    const serverSpots = featureCollection?.features || [];
    const {conflictSpotIds, isServerChangeTaken, newRecords, spotIds, spotsToTake} = mergeDatasetSpots({
      // Kept over a conflict, it can be one opened from the device or from before bases were kept. With no sync to go
      // by (the time a copy was opened says nothing of what the server had), which side changed what is unknown, so
      // every Spot here counts as changed and this device's copy wins each. Otherwise, with no base, each Spot that
      // differs is the user's to choose.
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
    const serverSpotsById = new Map(serverSpots.map(spot => [String(spot.properties.id), spot]));
    const getServerSpot = spotId => serverSpotsById.get(String(spotId)) ?? null;
    const keptDeviceSpotIds = isKeepingDevice ? conflictSpotIds : [];
    const {conflicts, mergedSpots, serverCopies} = mergeConflictedSpots({
      // Each by the id as the Spot holds it, as the merge gives them as strings
      conflicts: isKeepingDevice ? [] : conflictSpotIds.map((spotId) => {
        const serverSpot = getServerSpot(spotId);
        return {datasetId: localDataset.id, serverSpot: serverSpot,
          spotId: (spotState.spots[spotId] ?? serverSpot)?.properties.id ?? spotId};
      }),
      now: Date.now(),
      otherSpots: [...spotsToTake, ...conflictSpotIds.map(getServerSpot).filter(Boolean)],
      project: {...projectState, datasets: {...projectState.datasets, [id]: {...localDataset, spotIds: spotIds}}},
      spot: spotState,
    });
    const changedSpotIds = [
      ...Object.keys(newRecords), ...keptDeviceSpotIds, ...mergedSpots.map(spot => spot.properties.id)];
    dispatch(setDatasetConflicts({
      conflicts: conflicts,
      datasetId: localDataset.id,
      serverName: nameMerge.isConflict ? serverDataset.name : undefined,
    }));
    dispatch(addedSpotsFromServer([...spotsToTake, ...serverCopies, ...mergedSpots]));
    dispatch(removedExpectedServerSpotTimestamps(serverCopies.map(spot => spot.properties.id)));
    dispatch(mergedDatasetFromServer({
      changedSpots: changedSpotIds.map(spotId => ({serverSpot: getServerSpot(spotId), spotId: spotId})),
      id: localDataset.id,
      // No earlier than its Spots, as after any change to one
      modified_timestamp: Math.max(localDataset.modified_timestamp, serverDataset.modified_timestamp + 1,
        getLatestTimestamp(mergedSpots)),
      name: nameMerge.value,
      spotIds: spotIds,
    }));
    if (isKeepingDevice) {
      const keptDeviceSpots = keptDeviceSpotIds.map(spotId => spotState.spots[spotId]).filter(Boolean);
      const replacedServerSpots = keptDeviceSpotIds.map(getServerSpot).filter(Boolean);
      if (!isEmpty(keptDeviceSpots)) {
        dispatch(editedOrCreatedSpots(keptDeviceSpots,
          {laterThan: getLatestTimestamp([...keptDeviceSpots, ...replacedServerSpots])}));
      }
      // Their image files go up over the server's too
      keepDeviceImageFiles(keptDeviceSpots, replacedServerSpots);
    }
    dispatch(setLastSyncedDatasets([serverDataset]));
    // Loads don't flag a device save (listenerMiddleware), but this lands in the open project
    dispatch(setLocalSaveNeeded());
    return {
      isServerChangeTaken: isServerChangeTaken || serverCopies.length > 0 || mergedSpots.length > 0
        || nameMerge.value !== localDataset.name,
      mergedSpotNames: mergedSpots.map(getSpotName),
    };
  };

  // Returns whether any of its Spots, Spot moves or Spot deletes went up
  const uploadDataset = async (dataset, projectId, spotOptions) => {
    try {
      const datasetToSend = getDatasetToSend(dataset);
      const resJSON = await updateDataset(datasetToSend);
      if (resJSON.modified_on_server) {
        console.log(dataset.name + ': Dataset that was uploaded:', resJSON);
        await addDatasetToProject(projectId, dataset.id);
        const isSpotChangeSent = await uploadSpots(dataset, projectId, spotOptions);
        if (!isProjectStillOpen(projectId)) return false;
        // Server stores our timestamp verbatim, so it now has this copy - record it as the new base. An edit made while
        // this was going up changed the timestamp, so the dataset still has changes to upload.
        dispatch(setLastSyncedDatasets([datasetToSend]));
        return isSpotChangeSent;
      }
      // The server turns down a copy no newer than its own: saved from elsewhere since the sync checked it, as when
      // another device synced meanwhile. Nothing is lost: this device's changes stay to go up, and the next sync
      // merges them with the server's copy Spot by Spot, asking the user only about a Spot changed on both. A full
      // upload sends unchanged datasets too, which the server turns down the same way, with nothing to merge.
      console.log(`Dataset ${dataset.name} changed on the server meanwhile, so it goes up next sync.`);
      return false;
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Dataset Properties...', err);
      throw toError(err);
    }
  };

  // Upload the given datasets sequentially (server can't handle parallel dataset writes). Returns the ids, as strings,
  // of those that sent any of their Spots, Spot moves or Spot deletes.
  const uploadDatasetsSequentially = async (datasets, spotOptions) => {
    if (!datasets.length) {
      console.log('No Datasets Found.');
      return [];
    }
    // A project opened, imported or deleted meanwhile stops the rest from going up under the old one
    const projectId = store.getState().project.project?.id;
    // A move sets both datasets' timestamps on the server to the Spot's, so the datasets Spots moved into go first. The
    // ones they left then go up after the move and set their own again, rather than being taken back to the Spot's.
    const datasetsToSend = await withoutDatasetsChangedOnServer(datasets, projectId);
    const {movedSpotsToUpload} = store.getState().project;
    const isMovedInto = dataset => movedSpotsToUpload.some(move => isSameId(move.datasetId, dataset.id));
    const datasetsInOrder = [
      ...datasetsToSend.filter(isMovedInto), ...datasetsToSend.filter(dataset => !isMovedInto(dataset))];
    const spotChangeSentIds = [];
    for (const dataset of datasetsInOrder) {
      if (!isProjectStillOpen(projectId)) throw Error('The open project changed while its datasets were uploading.');
      if (await uploadDataset(dataset, projectId, spotOptions)) spotChangeSentIds.push(String(dataset.id));
    }
    console.log('Completed uploading datasets!');
    return spotChangeSentIds;
  };

  // The Spots deleted from the dataset since the last upload. Each is sent with the project and the dataset, whose
  // timestamps the server sets to the ones sent. Returns whether there were any to send.
  const uploadDeletesFrom = async (dataset, projectId) => {
    const deletes = store.getState().project.deletedSpotsToUpload.filter(
      deleted => isSameId(deleted.datasetId, dataset.id) && !isSpotChangeHeld(deleted.spotId));
    for (const deleted of deletes) {
      if (!isProjectStillOpen(projectId)) return false;
      await deleteDatasetSpot({
        datasets: [getDatasetToSend(dataset)],
        project: getProjectToSend(),
        spotId: deleted.spotId,
      });
      dispatch(removedSpotChangeUploaded({...deleted, isDelete: true}));
    }
    return deletes.length > 0;
  };

  // The Spots moved into the dataset since the last upload. They go up before its Spots do: a Spot sent under its new
  // dataset while the server still has it in the old one ends up in both. Returns whether there were any to send.
  const uploadMovesInto = async (dataset, projectId) => {
    const moves = store.getState().project.movedSpotsToUpload.filter(move => isSameId(move.datasetId, dataset.id)
      && !isSpotChangeHeld(move.spotId));
    for (const move of moves) {
      if (!isProjectStillOpen(projectId)) return false;
      // The server gives the Spot the timestamp sent, so it is the Spot's own: a later one would have the server turn
      // down the Spot when it goes up next, as an older copy
      const spotTimestamp = store.getState().spot.spots[move.spotId]?.properties.modified_timestamp ?? dataset.modified_timestamp;
      try {
        await moveSpotToDataset(move.spotId, dataset.id, spotTimestamp);
      }
      catch (err) {
        // Made and moved since the last upload, so not on the server yet: it goes up with this dataset's Spots
        if (!isSpotNotFoundError(err)) throw err;
      }
      dispatch(removedSpotChangeUploaded(move));
    }
    return moves.length > 0;
  };

  // The server adds or updates the Spots sent and leaves the dataset's others as they are, so Spots added on another
  // device stay. What was deleted or moved here goes up on its own, as an upload has nothing to send for it. Returns
  // whether any Spot, Spot move or Spot delete went up.
  const uploadSpots = async (dataset, projectId, {isSendingAllSpots = false, sampleSpotIds = new Set()} = {}) => {
    let datasetSpots;
    if (dataset.spotIds) {
      // Read live, not from the last render, whose copy can belong to the project open before. Matched as strings,
      // since a numeric id can arrive as one.
      const idsSet = new Set(dataset.spotIds.map(String));
      // Only the Spots changed since the server last had them: those the project's record holds, and, changed before
      // the app kept one, those changed since the dataset was last synced. A dataset never synced sends them all, as
      // does one put back on the server after it was deleted there (isSendingAllSpots). The samples the sync says
      // aren't on strabospot.org yet (sampleSpotIds, ids as strings) go too, as after opening a save they can look
      // unchanged.
      const {connections, project: {expectedServerTimestamps}} = store.getState();
      const base = getDatasetBase(connections, dataset.id);
      const isChanged = spot => isSendingAllSpots || base == null
        || spot.properties.id in expectedServerTimestamps.spots || spot.properties.modified_timestamp > base
        || sampleSpotIds.has(String(spot.properties.id));
      datasetSpots = Object.values(store.getState().spot.spots).filter(spot => idsSet.has(String(spot.properties.id)) && isChanged(spot)
        && !isSpotChangeHeld(spot.properties.id));
      datasetSpots.forEach(spotValue => checkValidDateTime(spotValue));
    }
    try {
      const isMoveSent = await uploadMovesInto(dataset, projectId);
      if (!isProjectStillOpen(projectId)) return isMoveSent;
      if (!isEmpty(datasetSpots)) {
        const spotCollection = {
          type: 'FeatureCollection',
          features: Object.values(datasetSpots),
        };
        console.log(dataset.name + ': Uploading Spots...', spotCollection);
        // The whole project goes too: one sent without some fields loses them on the server
        await updateProjectDatasetsSpots(
          {project: {...getProjectToSend(), datasets: [{...getDatasetToSend(dataset), spots: spotCollection}]}});
        // A Spot edited again while it was going up still has changes the server has not seen
        const liveSpots = store.getState().spot.spots;
        const uploadedSpotIds = datasetSpots
          .filter(spot => liveSpots[spot.properties.id]?.properties.modified_timestamp
            === spot.properties.modified_timestamp)
          .map(spot => spot.properties.id);
        dispatch(removedSampleSpotIdsToUpload(uploadedSpotIds));
        dispatch(removedExpectedServerSpotTimestamps(uploadedSpotIds));
        dispatch(setSpotsUploadedTimestamp(Date.now()));
      }
      const isDeleteSent = await uploadDeletesFrom(dataset, projectId);
      return isMoveSent || !isEmpty(datasetSpots) || isDeleteSent;
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Project Spots.', err);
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

  // The datasets the server still has as the sync's check found them. Another device can have synced since, and the
  // server then turns down any Spot of this device's older than its own without saying so, which would pass for saved.
  // One it changed is left for the next sync to merge. Asked once, before any is sent, as moving a Spot changes the
  // timestamps of both its datasets there.
  const withoutDatasetsChangedOnServer = async (datasets, projectId) => {
    const serverDatasets = await getServerDatasets(projectId, store.getState().user.encoded_login) || [];
    const {connections} = store.getState();
    return datasets.filter((dataset) => {
      const base = getDatasetBase(connections, dataset.id);
      const serverDataset = serverDatasets.find(serverCopy => isSameId(serverCopy.id, dataset.id));
      const isUnchanged = !serverDataset || base == null || serverDataset.modified_timestamp === base;
      if (!isUnchanged) console.log(`Dataset ${dataset.name} changed on the server meanwhile, so it goes up next sync.`);
      return isUnchanged;
    });
  };

  /* Exported Functions */

  // Fetch the server datasets and carry out what compareDatasetsWithServer (syncConflicts.helpers) says to do with
  // each. One changed on both sides is merged Spot by Spot, and one gone from the server can be a conflict. Read live
  // from the store, login included, so a stale closure can't misjudge or send a login since replaced. Returns the ids
  // of the datasets in conflict and of those merged, the names of the Spots merged from both sides, the server's copies
  // of the datasets to pull, and whether the server has the project at all.
  const classifyServerDatasets = async () => {
    const {project: projectState, user: liveUser} = store.getState();
    if (!liveUser.encoded_login || isEmpty(projectState.project)) {
      return {
        conflictIds: [], isProjectOnServer: true, mergedIds: [], mergedReceivedIds: [], mergedSpotNames: [], toPull: [],
      };
    }
    // Only the server saying so counts: an empty reply is no sign the project has gone. A project not yet uploaded
    // isn't on the server, so nothing there can have changed. Its upload creates it.
    const serverReply = await getServerDatasets(projectState.project.id, liveUser.encoded_login);
    // Read once the server has answered, so an edit made while it was asked is counted
    const {checkedDatasets, goneConflictIds, goneDeleteIds, settledDeleteIds, toMerge, toPull}
      = compareDatasetsWithServer(store.getState(), serverReply || [], {
        // An empty reply lists none, so it says nothing of which datasets the server has
        isDatasetListReceived: Array.isArray(serverReply),
        projectId: projectState.project.id,
      });
    if (!isEmpty(checkedDatasets)) dispatch(setLastSyncedDatasets(checkedDatasets));
    settledDeleteIds.forEach(datasetId => dispatch(removedDatasetDeleteUploaded(datasetId)));
    goneDeleteIds.forEach(deleteDatasetGoneFromServer);
    const mergedIds = [];
    const mergedReceivedIds = [];  // Merged and took something from the server, for the sync's summary
    const mergedSpotNames = [];
    for (const serverDataset of toMerge) {
      // A project opened meanwhile has none of these datasets, so there is nothing left to merge them into
      if (store.getState().project.project?.id !== projectState.project.id) break;
      const id = String(serverDataset.id);
      const {isServerChangeTaken, mergedSpotNames: names}
        = await mergeServerDataset(serverDataset, liveUser.encoded_login);
      mergedSpotNames.push(...names);
      mergedIds.push(id);
      if (isServerChangeTaken) mergedReceivedIds.push(id);
    }
    return {
      conflictIds: goneConflictIds,
      isProjectOnServer: serverReply !== null,
      mergedIds,
      mergedReceivedIds,
      mergedSpotNames,
      toPull,
    };
  };

  const endManualSync = () => {
    isManualSyncInFlight = false;
  };

  // The server's datasets of a project, as it lists them: undefined when it answers with nothing, which says nothing of
  // what it has, and null when it has no such project, not uploaded yet or gone from it
  const getServerDatasets = async (projectId, encodedLogin) => {
    try {
      return (await getDatasets(projectId, encodedLogin))?.datasets;
    }
    catch (err) {
      if (toError(err).message !== PROJECT_NOT_FOUND_MESSAGE) throw err;
      return null;
    }
  };

  // Resolve a conflict by keeping the device's copy of a dataset deleted on the server, which goes back up whole. Put
  // back there since the conflict was found, the server's copy is merged in first, as uploads go Spot by Spot and send
  // only what changed here: its Spots changed only there are taken, and this device's copy of each changed on both
  // sides is kept and sent. Otherwise this device would never get those, as the server then holds this copy's
  // timestamp. Re-adding the dataset as a new object counts as a change, so propagateModifiedTimestamps stamps it with
  // the current time and the server takes it over its newer copy. The project is stamped and flagged for sync too, so
  // push it as well, or that flag lingers as a phantom "pending sync". The server can still turn the copy down, when
  // its own carries a later time, and then the conflict stays.
  const keepDeviceConflict = async (datasetId) => {
    if (!store.getState().project.datasets[datasetId]) return;
    const busyMessage = startManualSync();
    if (busyMessage) throw Error(busyMessage);
    try {
      const {project: projectState, user: liveUser} = store.getState();
      // With the whole project gone from the server, this dataset is too
      const serverDatasets = await getServerDatasets(projectState.project.id, liveUser.encoded_login) || [];
      const serverDataset = serverDatasets.find(serverCopy => isSameId(serverCopy.id, datasetId));
      if (serverDataset) await mergeServerDataset(serverDataset, liveUser.encoded_login, {isKeepingDevice: true});
      // Put back whole, so none of its Spots is in conflict with a server copy any more
      else dispatch(setDatasetConflicts({conflicts: [], datasetId: datasetId}));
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
      await uploadDeletions();
      await uploadProject();
    }
    finally {
      endManualSync();
    }
  };

  // Returns why a manual sync can't start, or nothing once it has started. endManualSync ends it.
  const startManualSync = () => {
    if (isManualSyncInFlight) return 'Please wait for the current sync to finish before starting another.';
    if (store.getState().connections.isAutoSyncing) {
      return 'A sync with the server is running. Please wait for it to finish, then try again.';
    }
    isManualSyncInFlight = true;
    return undefined;
  };

  // The datasets deleted here, which the server deletes only when asked to. Sent after the datasets are uploaded, as a
  // Spot moved out of one goes up with the dataset it moved to: deleting the dataset there first would delete it too.
  // classifyServerDatasets leaves only those the server still has.
  const uploadDatasetDeletes = async () => {
    const projectId = store.getState().project.project?.id;
    for (const {datasetId, deletedTimestamp} of store.getState().project.deletedDatasetsToUpload) {
      if (!isProjectStillOpen(projectId)) return;
      await deleteDataset(datasetId, deletedTimestamp);
      dispatch(removedDatasetDeleteUploaded(datasetId));
    }
  };

  // Upload only the datasets whose IDs are in the provided list. Read live from the store: an async
  // caller can close over a stale `projectDatasets` snapshot, sending an out-of-date timestamp the
  // server rejects as not-newer (modified_on_server: false), which wastes a sync cycle.
  const uploadDatasetsByIds = (datasetIds, spotOptions) => {
    const liveDatasets = store.getState().project.datasets;
    return uploadDatasetsSequentially(datasetIds.map(id => liveDatasets[id]).filter(Boolean), spotOptions);
  };

  // The deletes made here and those undone, for the server to record. Called before the project goes up, as the server
  // keeps what an upload leaves out, so the reply would bring back what was deleted here, and again once the datasets
  // are up, for the Spots their uploads deleted. A delete of a part of the project in conflict waits. One of a kind the
  // server doesn't record is let go: the project's reply brings the item back, and a delete kept for a server that
  // records it later would take the item from a user who has since gone back to it. One the server refuses, as a
  // template deleted by someone other than the project's owner, is let go too, as it would only be refused again. Any
  // other failure leaves them all to go with the next sync, without holding up the rest of this one.
  const uploadDeletions = async () => {
    const {connections, project: {deletionsToUpload, project, restoredDeletionsToUpload}} = store.getState();
    const projectId = project?.id;
    const hasAnyToSend = !isEmpty(restoredDeletionsToUpload)
      || deletionsToUpload.some(deletion => !isDeletionHeld(deletion, connections.conflictedProjectParts));
    if (!projectId || !hasAnyToSend) return;
    try {
      const types = await getProjectDeletionTypes(projectId);
      if (!isProjectStillOpen(projectId)) return;
      const isNotRecordedType = item => !types.includes(item.type);
      const live = store.getState().project;
      dispatch(removedDeletionsUploaded({deletions: live.deletionsToUpload.filter(isNotRecordedType),
        restored: live.restoredDeletionsToUpload.filter(isNotRecordedType)}));
      while (isProjectStillOpen(projectId)) {
        const {connections: {conflictedProjectParts}, project: projectState} = store.getState();
        const restored = projectState.restoredDeletionsToUpload.slice(0, MAX_DELETIONS_PER_REQUEST);
        const deletions = projectState.deletionsToUpload
          .filter(deletion => !isDeletionHeld(deletion, conflictedProjectParts))
          .slice(0, MAX_DELETIONS_PER_REQUEST - restored.length);
        if (isEmpty(deletions) && isEmpty(restored)) return;
        const res = await recordProjectDeletions(projectId, {deletions: deletions, restored: restored});
        // A 400 answers with what was wrong rather than failing
        if (res?.Error) {
          Sentry.captureMessage(`ERROR recording deletes: ${res.Error}`);
          return;
        }
        if (!isEmpty(res?.refused)) console.log('The server refused to record these deletes:', res.refused);
        if (!isProjectStillOpen(projectId)) return;
        dispatch(removedDeletionsUploaded({deletions: deletions, restored: restored}));
      }
    }
    catch (err) {
      // Not on the server yet, as when it goes up whole, a server that records no deletes, or a lost connection
      console.log('The deletes made here were not recorded on the server, so they go with the next sync.', err);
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
    // Said only when it failed, as a warning: a saved backup is what every sync does
    const {hasFailed} = await autoSaveNow();
    if (hasFailed) setBackupStatusMessage('Could not save a backup of the current project to the device.');
    // Read live from the store: an async caller (e.g. trySync) can close over a stale `project`
    // snapshot, which would make uploadedTimestamp mismatch the live store and never clear the flag.
    const liveProject = stripMapboxTokenFromProject(store.getState().project.project);
    const {conflictedProjectParts} = store.getState().connections;
    const projectToSend = getProjectToSend();
    console.log(`Uploading ${liveProject.description.project_name} Properties...`);
    // console.log('Uploading Project JSON', JSON.stringify(projectToSend));
    const uploadedTimestamp = liveProject.modified_timestamp;
    const uploadProjectResponse = await updateProject(projectToSend);
    console.log('Response Project JSON', JSON.stringify(uploadProjectResponse));

    // The server stores the copy it is sent, adding back any tags and memos it had that the copy left out, and replies
    // with what it stored. Apply that back as the new base, unless a newer local edit landed mid-flight (already
    // flagged for sync, retries next cycle), or a different project was opened, in which case don't clobber it. A part
    // in conflict keeps this device's value here, and the base the server's, so the next merge still finds it.
    const isUploadedCopyStillOpen = isProjectStillOpen(liveProject.id)
      && store.getState().project.project.modified_timestamp === uploadedTimestamp;
    if (!isEmpty(uploadProjectResponse) && isUploadedCopyStillOpen) {
      const serverProject = normalizeProject(uploadProjectResponse);
      const deviceParts = conflictedProjectParts.map(part => ({...part, device: getPartValue(liveProject, part)}));
      dispatch(addedProjectFromServer(setPartValues(serverProject, deviceParts, 'device')));
      dispatch(clearProjectSyncNeeded());
      dispatch(setLastSyncedProject(serverProject));
    }
    return true;
  };

  return {
    backupStatusMessage,
    classifyServerDatasets,
    endManualSync,
    getServerDatasets,
    keepDeviceConflict,
    startManualSync,
    uploadDatasetDeletes,
    uploadDatasetsByIds,
    uploadDeletions,
    uploadFromWeb,
    uploadProfile,
    uploadProject,
  };
};

export default useUpload;
