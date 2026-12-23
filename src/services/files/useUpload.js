import {useState} from 'react';

import * as Sentry from '@sentry/react-native';
import {useDispatch, useSelector} from 'react-redux';

import {getPartValue, mergeProject, mergeValue, PROJECT_PART, setPartValues} from './projectMerge.helpers';
import {mergeConflictedSpots} from './spotMerge.helpers';
import {
  compareDatasetsWithServer,
  getDatasetBase,
  isDatasetInConflict,
  mergeDatasetSpots,
  selectConflictedSpots,
} from './syncConflicts.helpers';
import {useAutoSaveNow} from './useAutoSave';
import useServerSpots from './useServerSpots';
import {
  clearConflictedDatasetId,
  clearProjectSyncNeeded,
  setConflictedDatasetDeletes,
  setConflictedDatasetIds,
  setDatasetConflicts,
  setImageDownloadNeeded,
  setLastSyncedDatasets,
  setLastSyncedProject,
  setLocalSaveNeeded,
  setSpotsUploadedTimestamp,
} from '../../modules/connections/connections.slice';
import {selectHasUnsavedEdits} from '../../modules/home/useUnsavedEdit';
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
  recordedDatasetBack,
  removedDatasetDeleteUploaded,
  removedDeletionsUploaded,
  removedExpectedServerSpots,
  removedSampleSpotIdsToUpload,
  removedSpotChangeUploaded,
  setIsImageTransferring,
} from '../../modules/project/projects.slice';
import useProject from '../../modules/project/useProject';
import {getLatestTimestamp, getSpotName} from '../../modules/spots/spots.helpers';
import {addedSpotsFromServer} from '../../modules/spots/spots.slice';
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

// A dataset as the server takes it, without its Spot ids and the images older ones still carry. A name in conflict goes
// as the server's, or this device's would be written over it before the user chooses.
const getDatasetToSend = ({images, spotIds, ...dataset}) => {
  const nameConflict = getNameConflict(dataset.id);
  return nameConflict ? {...dataset, name: nameConflict.serverName} : dataset;
};

// The dataset's name in conflict, if it is
const getNameConflict = datasetId => store.getState().connections.conflictedDatasetNames
  .find(conflict => isSameId(conflict.datasetId, datasetId));

// The server can't handle parallel dataset writes, so a sync the user starts and auto sync never run at once. Module
// scope, as every page with a sync modal runs its own copy of this hook.
let isManualSyncInFlight = false;

export const isManualSyncRunning = () => isManualSyncInFlight;

const useUpload = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const user = useSelector(state => state.user);

  const {autoSaveNow} = useAutoSaveNow();
  const {checkValidDateTime} = useProject();
  const {
    addDatasetToProject,
    deleteDataset,
    deleteDatasetSpot,
    getDatasets,
    getProjectDeletionTypes,
    moveSpotToDataset,
    recordProjectDeletions,
    updateDataset,
    updateProfile,
    updateProject,
    updateProjectDatasetsSpots,
    uploadWebImage,
  } = useServerRequests();
  const {getServerSpots} = useServerSpots();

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
    dispatch(removedDatasetDeleteUploaded({datasetId: datasetId, isDeletedByServer: true}));
  };

  // The live project to send. The server takes the copy sent over its own, so each part in conflict goes with the
  // server's value, or it would be written over before the user chooses.
  const getProjectToSend = () => setPartValues(stripMapboxTokenFromProject(store.getState().project.project),
    store.getState().connections.conflictedProjectParts, 'server');

  // The project as a Spot save or delete names it: only its id and the timestamp the server has, which leaves the
  // server's copy alone. A custom server can be from before it took one that short, and would lose every field left out,
  // so it gets back the copy it last had. The project's own changes go up with uploadProject.
  const getProjectToSendWithSpots = () => {
    const {databaseEndpoint, lastSyncedProject} = store.getState().connections;
    if (!lastSyncedProject) return getProjectToSend();
    if (databaseEndpoint.isSelected) return lastSyncedProject;
    return {id: lastSyncedProject.id, modified_timestamp: lastSyncedProject.modified_timestamp};
  };

  // projectId is the project an upload started with. Once another is open, the upload's results must not touch it.
  const isProjectStillOpen = projectId => store.getState().project.project?.id === projectId;

  // Merges the server's copy of a dataset into this one: Spots by mergeDatasetSpots, then those changed on both sides
  // feature by feature. What both sides changed, the name included, stays as it is here, in conflict for the user.
  const mergeServerDataset = async (serverDataset, encodedLogin) => {
    const serverSpots = await getServerSpots(serverDataset.id, encodedLogin);
    if (selectHasUnsavedEdits(store.getState())) return {isHeld: true};
    // Read once the server has answered, so a change made meanwhile is counted
    const {connections, project: projectState, spot: spotState} = store.getState();
    const id = String(serverDataset.id);
    const localDataset = projectState.datasets[id];
    // Deleted here meanwhile, which the next sync sends
    if (!localDataset) return {isServerChangeTaken: false, mergedSpotNames: []};
    // The name is the one field of a dataset's own that is edited. One found in conflict before stays so while the two
    // differ: the server has had its own name in place of this device's since, so this one reads as a change here.
    const baseName = connections.lastSyncedDatasetNames[id];
    const nameMerge = serverDataset.name === undefined ? {value: localDataset.name} : mergeValue({
      base: baseName,
      device: localDataset.name,
      isBaseKnown: baseName !== undefined && !getNameConflict(id),
      server: serverDataset.name,
    });
    const {conflictSpotIds, isServerChangeTaken, newRecords, spotIds, spotsToTake} = mergeDatasetSpots({
      // None for one opened from the device or from before bases were kept, so each Spot that differs is the user's to
      // choose: when a copy was opened says nothing of what the server had
      base: connections.lastSyncedDatasetTimestamps[id],
      deletedSpotIds: projectState.deletedSpotsToUpload.filter(deleted => isSameId(deleted.datasetId, id))
        .map(deleted => deleted.spotId),
      expectedCopies: projectState.expectedServerCopies.spots,
      localSpotIds: localDataset.spotIds || [],
      movedSpots: projectState.movedSpotsToUpload,
      serverSpots: serverSpots,
      spots: spotState.spots,
      unresolvedSpotIds: connections.conflictedSpots.filter(conflict => isSameId(conflict.datasetId, id))
        .map(conflict => conflict.spotId),
    });
    const serverSpotsById = new Map(serverSpots.map(spot => [String(spot.properties.id), spot]));
    const getServerSpot = spotId => serverSpotsById.get(String(spotId)) ?? null;
    const {conflicts, mergedSpots, serverCopies} = mergeConflictedSpots({
      // Each by the id as the Spot holds it, as the merge gives them as strings
      conflicts: conflictSpotIds.map((spotId) => {
        const serverSpot = getServerSpot(spotId);
        return {datasetId: localDataset.id, serverSpot: serverSpot,
          spotId: (spotState.spots[spotId] ?? serverSpot)?.properties.id ?? spotId};
      }),
      now: Date.now(),
      otherSpots: [...spotsToTake, ...conflictSpotIds.map(getServerSpot).filter(Boolean)],
      project: {...projectState, datasets: {...projectState.datasets, [id]: {...localDataset, spotIds: spotIds}}},
      spot: spotState,
    });
    const changedSpotIds = [...Object.keys(newRecords), ...mergedSpots.map(spot => spot.properties.id)];
    dispatch(setDatasetConflicts({
      conflicts: conflicts,
      datasetId: localDataset.id,
      serverName: nameMerge.isConflict ? serverDataset.name : undefined,
    }));
    dispatch(addedSpotsFromServer([...spotsToTake, ...serverCopies, ...mergedSpots]));
    dispatch(removedExpectedServerSpots(serverCopies.map(spot => spot.properties.id)));
    dispatch(mergedDatasetFromServer({
      changedSpots: changedSpotIds.map(spotId => ({serverSpot: getServerSpot(spotId), spotId: spotId})),
      id: localDataset.id,
      // No earlier than its Spots, as after any change to one
      modified_timestamp: Math.max(localDataset.modified_timestamp, serverDataset.modified_timestamp + 1,
        getLatestTimestamp(mergedSpots)),
      name: nameMerge.value,
      spotIds: spotIds,
    }));
    dispatch(setLastSyncedDatasets([serverDataset]));
    dispatch(setImageDownloadNeeded(true));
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
        const {isSpotChangeSent, isSpotRefused} = await uploadSpots(dataset, projectId, spotOptions);
        if (!isProjectStillOpen(projectId)) return false;
        // With the base left as it was, the next sync finds the dataset changed on both sides and merges it
        if (isSpotRefused) return isSpotChangeSent;
        // Server stores our timestamp verbatim, so it now has this copy - record it as the new base. An edit made while
        // this was going up changed the timestamp, so the dataset still has changes to upload.
        dispatch(setLastSyncedDatasets([datasetToSend]));
        return isSpotChangeSent;
      }
      // Deleted on another device after this copy last changed, as one in a save opened from the device can have been.
      // It waits for the user, as any dataset gone from the server does.
      if (resJSON.refused?.some(({code}) => code === 'deleted')) {
        const {conflictedDatasetIds} = store.getState().connections;
        if (isProjectStillOpen(projectId) && !isDatasetInConflict(conflictedDatasetIds, dataset.id)) {
          dispatch(setConflictedDatasetIds([...conflictedDatasetIds, String(dataset.id)]));
        }
        return false;
      }
      // The server turns down a copy no newer than its own. Nothing is lost, as the next sync merges the two.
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
        project: getProjectToSendWithSpots(),
        spotId: deleted.spotId,
      });
      dispatch(removedSpotChangeUploaded({...deleted, isDelete: true}));
    }
    return deletes.length > 0;
  };

  // The Spots moved into the dataset since the last upload. They go up before its Spots do: a Spot sent under its new
  // dataset while the server still has it in the old one ends up in both. A move changes the timestamp of the dataset
  // left there too, so for one deleted here and to be deleted there (deleteIdsToSend) that is its base from then on, or
  // a sync that ends before deleting it would leave it looking changed on the server. Returns whether there were any to
  // send.
  const uploadMovesInto = async (dataset, projectId, deleteIdsToSend) => {
    const moves = store.getState().project.movedSpotsToUpload.filter(move => isSameId(move.datasetId, dataset.id)
      && !isSpotChangeHeld(move.spotId));
    for (const move of moves) {
      if (!isProjectStillOpen(projectId)) return false;
      // The server gives the Spot the timestamp sent, so it is the Spot's own: a later one would have the server turn
      // down the Spot when it goes up next, as an older copy
      const spotTimestamp = store.getState().spot.spots[move.spotId]?.properties.modified_timestamp ?? dataset.modified_timestamp;
      try {
        await moveSpotToDataset(move.spotId, dataset.id, spotTimestamp);
        if (deleteIdsToSend.some(id => isSameId(id, move.fromDatasetId))) {
          dispatch(setLastSyncedDatasets([{id: move.fromDatasetId, modified_timestamp: spotTimestamp}]));
        }
      }
      catch (err) {
        // Made and moved since the last upload, so not on the server yet: it goes up with this dataset's Spots
        if (!isSpotNotFoundError(err)) throw err;
      }
      dispatch(removedSpotChangeUploaded(move));
    }
    return moves.length > 0;
  };

  // The server leaves the dataset's other Spots as they are, so deletes and moves are sent on their own. Returns
  // whether anything went up (isSpotChangeSent) and whether the server refused a Spot (isSpotRefused), as it does one
  // changed or deleted there since the sync's check. One refused still has its change to send.
  const uploadSpots = async (dataset, projectId,
    {deleteIdsToSend = [], isSendingAllSpots = false, sampleSpotIds = new Set()} = {}) => {
    let datasetSpots;
    let isSpotRefused = false;
    let isSpotSent = false;
    if (dataset.spotIds) {
      // Read live, not from the last render, whose copy can belong to the project open before. Matched as strings,
      // since a numeric id can arrive as one.
      const idsSet = new Set(dataset.spotIds.map(String));
      // Only the Spots changed since the server last had them, or all of a dataset it doesn't have (isSendingAllSpots).
      // The samples not on strabospot.org yet (sampleSpotIds) go too, as after opening a save they can look unchanged.
      const {connections, project: {expectedServerCopies}} = store.getState();
      const base = getDatasetBase(connections, dataset.id);
      const isChanged = spot => isSendingAllSpots || base == null
        || spot.properties.id in expectedServerCopies.spots || spot.properties.modified_timestamp > base
        || sampleSpotIds.has(String(spot.properties.id));
      datasetSpots = Object.values(store.getState().spot.spots).filter(spot => idsSet.has(String(spot.properties.id)) && isChanged(spot)
        && !isSpotChangeHeld(spot.properties.id));
      datasetSpots.forEach(spotValue => checkValidDateTime(spotValue));
    }
    try {
      const isMoveSent = await uploadMovesInto(dataset, projectId, deleteIdsToSend);
      if (!isProjectStillOpen(projectId)) return {isSpotChangeSent: isMoveSent, isSpotRefused: isSpotRefused};
      if (!isEmpty(datasetSpots)) {
        const spotCollection = {
          type: 'FeatureCollection',
          features: Object.values(datasetSpots),
        };
        console.log(dataset.name + ': Uploading Spots...', spotCollection);
        const res = await updateProjectDatasetsSpots({project: {...getProjectToSendWithSpots(),
          datasets: [{...getDatasetToSend(dataset), spots: spotCollection}]}});
        const refusedSpots = (res?.refused ?? []).filter(({type}) => type === 'spot');
        if (!isEmpty(refusedSpots)) console.log(dataset.name + ': Spots the server refused:', refusedSpots);
        const sentSpots = datasetSpots.filter(
          spot => !refusedSpots.some(({id}) => isSameId(id, spot.properties.id)));
        isSpotRefused = !isEmpty(refusedSpots);
        isSpotSent = !isEmpty(sentSpots);
        // A Spot edited again while it was going up still has changes the server has not seen
        const liveSpots = store.getState().spot.spots;
        const uploadedSpotIds = sentSpots
          .filter(spot => liveSpots[spot.properties.id]?.properties.modified_timestamp
            === spot.properties.modified_timestamp)
          .map(spot => spot.properties.id);
        dispatch(removedSampleSpotIdsToUpload(uploadedSpotIds));
        dispatch(removedExpectedServerSpots(uploadedSpotIds));
        if (isSpotSent) dispatch(setSpotsUploadedTimestamp(Date.now()));
      }
      const isDeleteSent = await uploadDeletesFrom(dataset, projectId);
      return {isSpotChangeSent: isMoveSent || isSpotSent || isDeleteSent, isSpotRefused: isSpotRefused};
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

  // Leaves out datasets another device changed since the sync's check, for the next sync to merge: the server turns
  // down an older Spot without saying so. Asked once, before any is sent, as moving a Spot changes both its datasets
  // there.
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

  // Asks the server for its datasets and does with each what compareDatasetsWithServer says. Reads the store live, as a
  // stale closure could misjudge one or send a login since replaced. Something open can have been edited since the sync
  // began, and saved after this it would go over what came in, so it stops before changing anything here (isHeld).
  const classifyServerDatasets = async () => {
    const {project: projectState, user: liveUser} = store.getState();
    if (!liveUser.encoded_login || isEmpty(projectState.project)) {
      return {
        conflictIds: [], deleteIdsToSend: [], goneDeleteIds: [], isProjectOnServer: true, mergedIds: [],
        mergedReceivedIds: [], mergedSpotNames: [], toPull: [],
      };
    }
    // Only the server saying so counts: an empty reply is no sign the project has gone. A project not yet uploaded
    // isn't on the server, so nothing there can have changed. Its upload creates it.
    const serverReply = await getServerDatasets(projectState.project.id, liveUser.encoded_login);
    // Read once the server has answered, so an edit made while it was asked is counted
    const {
      checkedDatasets, deleteConflicts, deleteIdsToSend, goneConflictIds, goneDeleteIds, settledDeleteIds, toMerge, toPull,
    } = compareDatasetsWithServer(store.getState(), serverReply || [], {
      // An empty reply lists none, so it says nothing of which datasets the server has
      isDatasetListReceived: Array.isArray(serverReply),
      projectId: projectState.project.id,
    });
    if (!isEmpty(checkedDatasets)) dispatch(setLastSyncedDatasets(checkedDatasets));
    // An empty reply doesn't say whether the server still has a dataset deleted here, so its delete waits
    if (serverReply !== undefined) {
      dispatch(setConflictedDatasetDeletes(deleteConflicts));
      settledDeleteIds.forEach(datasetId => dispatch(removedDatasetDeleteUploaded({datasetId: datasetId})));
    }
    const mergedIds = [];
    const mergedReceivedIds = [];  // Merged and took something from the server, for the sync's summary
    const mergedSpotNames = [];
    for (const serverDataset of toMerge) {
      // A project opened meanwhile has none of these datasets, so there is nothing left to merge them into
      if (store.getState().project.project?.id !== projectState.project.id) break;
      const id = String(serverDataset.id);
      const {isHeld, isServerChangeTaken, mergedSpotNames: names}
        = await mergeServerDataset(serverDataset, liveUser.encoded_login);
      if (isHeld) return {isHeld: true};
      mergedSpotNames.push(...names);
      mergedIds.push(id);
      if (isServerChangeTaken) mergedReceivedIds.push(id);
    }
    return {
      conflictIds: goneConflictIds,
      deleteIdsToSend,
      goneDeleteIds,
      isProjectOnServer: serverReply !== null,
      mergedIds,
      mergedReceivedIds,
      mergedSpotNames,
      serverDatasets: serverReply,
      toPull,
    };
  };

  // Deletes the datasets the server no longer has (serverDatasets is its list, from classifyServerDatasets). Called once
  // the project is merged with the server's: it takes their Spots out of the tags and memos, which would pass for
  // changes the user made to them. They are worked out again, as one can have been edited since, which then stays.
  // Something open and unsaved holds it, as it does a merge (isHeld).
  const deleteDatasetsGoneFromServer = (serverDatasets) => {
    const state = store.getState();
    const {goneDeleteIds} = compareDatasetsWithServer(state, serverDatasets || [],
      {isDatasetListReceived: Array.isArray(serverDatasets), projectId: state.project.project?.id});
    if (!isEmpty(goneDeleteIds) && selectHasUnsavedEdits(state)) return {isHeld: true};
    goneDeleteIds.forEach(deleteDatasetGoneFromServer);
    return {deletedDatasetNames: goneDeleteIds.map(id => state.project.datasets[id].name)};  // As they were before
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

  // Uploads a dataset the server no longer has again, whole. Added again as a new object, which stamps it, and the
  // project goes up too, as it is stamped with it. The conflict stays if the server turns the copy down.
  const uploadDatasetAgain = async (datasetId) => {
    if (!store.getState().project.datasets[datasetId]) return;
    const busyMessage = startManualSync();
    if (busyMessage) throw Error(busyMessage);
    try {
      if (await settleIfBackOnServer(datasetId)) return;
      // The server forgets the delete first, or it would refuse this copy when this device's clock is behind
      dispatch(recordedDatasetBack(datasetId));
      await uploadDeletions();
      // Sent whole, so none of its Spots is in conflict with a server copy any more
      dispatch(setDatasetConflicts({conflicts: [], datasetId: datasetId}));
      const dataset = store.getState().project.datasets[datasetId];
      if (!dataset) return;  // Deleted here meanwhile
      dispatch(addedDataset({...dataset}));
      const stampedTimestamp = store.getState().project.datasets[datasetId].modified_timestamp;
      await uploadDatasetsByIds([datasetId], {isSendingAllSpots: true});
      // Recorded as the base only when the server took this copy
      if (store.getState().connections.lastSyncedDatasetTimestamps[datasetId] !== stampedTimestamp) {
        throw Error(`The server still has a newer copy of ${dataset.name}, so this device's copy was not uploaded.`
          + ' Check that this device\'s date and time are right, then try again.');
      }
      dispatch(clearConflictedDatasetId(datasetId));
      await uploadDeletions();
      // Refused if the server's copy changed since the last sync, it goes up with the next one, merged first
      await uploadProject({expectedTimestamp: store.getState().connections.lastSyncedProjectTimestamp});
    }
    finally {
      endManualSync();
    }
  };

  // Whether a dataset deleted on the server has been put back there since. The next sync then merges the two, so its
  // conflict is cleared.
  const settleIfBackOnServer = async (datasetId) => {
    const {project: projectState, user: liveUser} = store.getState();
    const serverDatasets = await getServerDatasets(projectState.project.id, liveUser.encoded_login) || [];
    const isBackOnServer = serverDatasets.some(serverDataset => isSameId(serverDataset.id, datasetId));
    if (isBackOnServer) dispatch(clearConflictedDatasetId(datasetId));
    return isBackOnServer;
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

  // Sent after the datasets are uploaded: a Spot moved out of a deleted one goes up with the dataset it moved to, and
  // deleting its old one there first would delete it too. Only those the server check found unchanged there
  // (deleteIdsToSend): one deleted here since waits for the next sync to check it. All wait while a Spot move does, as
  // the Spot can still be in one of them there.
  const uploadDatasetDeletes = async (datasetIds) => {
    if (!isEmpty(store.getState().project.movedSpotsToUpload)) return;
    const projectId = store.getState().project.project?.id;
    for (const datasetId of datasetIds) {
      if (!isProjectStillOpen(projectId)) return;
      await deleteDataset(datasetId);
      dispatch(removedDatasetDeleteUploaded({datasetId: datasetId}));
    }
  };

  // Read live from the store, as the server rejects a stale snapshot's timestamp as not newer
  const uploadDatasetsByIds = (datasetIds, spotOptions) => {
    const liveDatasets = store.getState().project.datasets;
    return uploadDatasetsSequentially(datasetIds.map(id => liveDatasets[id]).filter(Boolean), spotOptions);
  };

  // The deletes made here and those undone, for the server to record. Called before the project goes up, or its reply
  // brings back what was deleted here, and again after the datasets, for the Spots and datasets deleted there. One in
  // conflict waits, and one the server can't record or refuses is let go rather than kept to try again.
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

  // Sends the project's own fields. expectedTimestamp is that of the server's copy this one was merged with: if that has
  // changed since, the server refuses this one. Returns whether it did, for the caller to merge and send again.
  const uploadProject = async ({expectedTimestamp} = {}) => {
    // Every upload starts here, so save to the device first
    setBackupStatusMessage('');
    // Said only when it failed, as a warning: a saved backup is what every sync does
    const {hasFailed} = await autoSaveNow();
    if (hasFailed) setBackupStatusMessage('Could not save a backup of the current project to the device.');
    // Read live from the store: an async caller (e.g. trySync) can close over a stale `project`
    // snapshot, which would look edited since and never clear the flag.
    const projectAtUpload = store.getState().project.project;
    const liveProject = stripMapboxTokenFromProject(projectAtUpload);
    const {conflictedProjectParts} = store.getState().connections;
    const projectToSend = getProjectToSend();
    console.log(`Uploading ${liveProject.description.project_name} Properties...`);
    // console.log('Uploading Project JSON', JSON.stringify(projectToSend));
    let uploadProjectResponse = await updateProject(projectToSend, expectedTimestamp);
    // With the check, the server also refuses a timestamp over a day ahead, from a device with a wrong clock. Its
    // changes still have to go up, and a project already stamped so could never be corrected, so it goes without.
    if (uploadProjectResponse?.code === 'future') uploadProjectResponse = await updateProject(projectToSend);
    console.log('Response Project JSON', JSON.stringify(uploadProjectResponse));
    if (uploadProjectResponse?.code === 'changed') return true;
    if (uploadProjectResponse?.Error) throw Error(uploadProjectResponse.Error);

    // The reply, which adds back tags and memos the copy left out, is the new base, unless another project was opened.
    // A part in conflict keeps this device's value here and the server's in the base.
    if (isEmpty(uploadProjectResponse) || !isProjectStillOpen(liveProject.id)) return false;
    const serverProject = normalizeProject(uploadProjectResponse);
    const projectNow = store.getState().project.project;
    if (projectNow === projectAtUpload) {
      const deviceParts = conflictedProjectParts.map(part => ({...part, device: getPartValue(liveProject, part)}));
      dispatch(addedProjectFromServer(setPartValues(serverProject, deviceParts, 'device')));
      dispatch(clearProjectSyncNeeded());
    }
    // Edited while it went up, it keeps the edits, still to go up, beside what the server added to the copy sent
    else {
      const {project: merged} = mergeProject({base: projectToSend, device: projectNow, server: serverProject});
      dispatch(addedProjectFromServer({...merged,
        modified_timestamp: Math.max(projectNow.modified_timestamp, serverProject.modified_timestamp + 1)}));
    }
    dispatch(setLastSyncedProject(serverProject));
    return false;
  };

  return {
    backupStatusMessage,
    classifyServerDatasets,
    deleteDatasetsGoneFromServer,
    endManualSync,
    getServerDatasets,
    settleIfBackOnServer,
    startManualSync,
    uploadDatasetAgain,
    uploadDatasetDeletes,
    uploadDatasetsByIds,
    uploadDeletions,
    uploadFromWeb,
    uploadProfile,
    uploadProject,
  };
};

export default useUpload;
