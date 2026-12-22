// Pure sync-conflict detection rules, extracted from useDownload so the timestamp comparison logic can
// be reasoned about and tested in isolation. These functions take raw values (no store / network / RNFS
// access) and return a classification; the hooks own the I/O and dispatching.

import {createSelector} from '@reduxjs/toolkit';

import {MISSING_PROJECT_STATUS} from '../../modules/connections/connections.constants';
import {getTimestampFromId, isEmpty, isSameId} from '../../shared/helpers';

export const DATASET_STATUS = {IN_SYNC: 'in-sync', CONFLICT: 'conflict', PULL: 'pull'};

// Each dataset's modified_timestamp by its id, as the sync keeps them. Takes the datasets object of the project slice.
export const getDatasetTimestamps = datasets => Object.fromEntries(
  Object.values(datasets).filter(dataset => !isEmpty(dataset)).map(dataset => [dataset.id, dataset.modified_timestamp]));

// The server's timestamp for a dataset as this device last had it: recorded at its last sync, or, opened from the
// device and not yet checked, the one it was opened with
export const getDatasetBase = (connections, datasetId) => (
  connections.lastSyncedDatasetTimestamps[datasetId] ?? connections.uncheckedDatasetTimestamps[datasetId]);

// The ids, as strings, of the datasets with changes the server doesn't have. The server keeps the timestamp it is sent,
// so one has them while its modified_timestamp is other than its base, and one with no base has never been uploaded.
export const selectPendingUploadDatasetIds = createSelector(
  [state => state.project.datasets, state => state.connections],
  (datasets, connections) => Object.entries(getDatasetTimestamps(datasets))
    .filter(([id, timestamp]) => timestamp !== getDatasetBase(connections, id))
    .map(([id]) => id),
);

// Whether the server no longer has a project synced before, which waits for the user to choose what to do with it
export const selectIsProjectMissingOnServer = state => (
  state.connections.missingProjectStatus === MISSING_PROJECT_STATUS.MISSING);

// Whether the user chose to keep a project the server no longer has on this device only, so nothing syncs it
export const selectIsProjectKeptOnDevice = state => (
  state.connections.missingProjectStatus === MISSING_PROJECT_STATUS.KEPT_ON_DEVICE);

// Whether the project has changes still to go up that a sync can send: not those of a dataset in conflict, which wait
// for the user, nor any of a project kept on this device only, which nothing sends
export const hasChangesToSend = (state) => {
  const {conflictedDatasetIds, isProjectSyncNeeded} = state.connections;
  if (selectIsProjectKeptOnDevice(state)) return false;
  return isProjectSyncNeeded || state.project.deletedDatasetsToUpload.length > 0
    || selectPendingUploadDatasetIds(state).some(id => !isDatasetInConflict(conflictedDatasetIds, id));
};

// Whether anything here is not on the server yet: changes to send, or ones in conflict waiting for the user
export const hasUnsentChanges = state => hasChangesToSend(state) || selectConflictCount(state) > 0;

// Whether a dataset can only be kept whole, one side or the other, and waits for the user to choose. Takes the
// connections slice's conflictedDatasetIds.
export const isDatasetInConflict = (conflictedDatasetIds, datasetId) => conflictedDatasetIds
  .some(conflictedId => isSameId(conflictedId, datasetId));

// Whether a dataset was deleted here and its delete is still to go up. Takes the project slice's
// deletedDatasetsToUpload.
export const isDatasetDeletedHere = (deletedDatasetsToUpload, datasetId) => deletedDatasetsToUpload
  .some(deleted => isSameId(deleted.datasetId, datasetId));

// The ids of the datasets here, as strings, synced before and no longer on the server: deleted there, or left out of a
// version restored there. One never synced was never there to go.
export const getDatasetIdsGoneFromServer = (localDatasets, serverDatasets, lastSyncedDatasetTimestamps) => {
  const serverIds = new Set(serverDatasets.map(serverDataset => String(serverDataset.id)));
  return Object.keys(localDatasets).filter(id => !serverIds.has(id) && lastSyncedDatasetTimestamps[id] != null);
};

// Whether a Spot changed here and on the server waits for the user to choose a copy
export const isSpotInConflict = (connections, spotId) => connections.conflictedSpots
  .some(conflict => isSameId(conflict.spotId, spotId));

// Whether the project or a dataset has changes for a sync to send, for the status to show. A project kept on this
// device only has none, as nothing will send them.
export const selectIsUploadPending = state => !selectIsProjectKeptOnDevice(state)
  && (state.connections.isProjectSyncNeeded || selectPendingUploadDatasetIds(state).length > 0);

// Whether the server has had this project: a sync recorded what it had of it or of a dataset. One opened from the
// device keeps no such record, so it counts as never synced.
export const wasProjectSynced = connections => connections.lastSyncedProjectTimestamp != null
  || Object.keys(connections.lastSyncedDatasetTimestamps).length > 0;

// Route one server dataset: one whose server copy has moved off its base (none, when not on this device) is a conflict
// with a pending local edit and a safe pull without one; otherwise it's in sync. Comparing to the base, rather than a
// plain > check, catches both edit orderings and tolerates clock skew.
export const classifyDatasetChange = ({serverTimestamp, base, isPendingLocalEdit}) => {
  if (base != null && serverTimestamp === base) return DATASET_STATUS.IN_SYNC;
  return isPendingLocalEdit ? DATASET_STATUS.CONFLICT : DATASET_STATUS.PULL;
};

// What the server has that this device hasn't brought in yet, told from timestamps alone, as the sync's own check tells
// it: the names of the datasets added, changed or deleted there since the last sync, or null when there is nothing. A
// dataset in conflict whole shows as a conflict already, and the delete of one deleted here goes up with the next
// sync, so neither counts. Any change on the server moves the project's timestamp, a Spot's too, so a project changed
// there with no dataset named had only its own record changed.
export const getIncomingChanges = (state, {serverDatasets, serverProjectTimestamp}) => {
  const {connections, project: {datasets: localDatasets, deletedDatasetsToUpload, project}} = state;
  const isCounted = id => !isDatasetInConflict(connections.conflictedDatasetIds, id)
    && !isDatasetDeletedHere(deletedDatasetsToUpload, id);
  // With no base, as from a build that kept none, the copy here stands in for it, as in the sync's own check
  const isChangedThere = serverDataset => classifyDatasetChange({
    base: getDatasetBase(connections, serverDataset.id) ?? localDatasets[serverDataset.id]?.modified_timestamp,
    isPendingLocalEdit: false,
    serverTimestamp: serverDataset.modified_timestamp,
  }) !== DATASET_STATUS.IN_SYNC;
  const datasetNames = [
    ...serverDatasets.filter(serverDataset => isCounted(serverDataset.id) && isChangedThere(serverDataset))
      .map(serverDataset => serverDataset.name),
    ...getDatasetIdsGoneFromServer(localDatasets, serverDatasets, connections.lastSyncedDatasetTimestamps)
      .filter(isCounted).map(id => localDatasets[id].name),
  ];
  const isProjectChanged = serverProjectTimestamp != null
    && serverProjectTimestamp !== (connections.lastSyncedProjectTimestamp ?? project?.modified_timestamp);
  return datasetNames.length || isProjectChanged ? {datasetNames} : null;
};

// How many choices the user has to make: whole datasets, single Spots, parts of the project, and a project the server
// no longer has
export const selectConflictCount = state => state.connections.conflictedDatasetIds.length
  + state.connections.conflictedSpots.length + state.connections.conflictedProjectParts.length
  + (selectIsProjectMissingOnServer(state) ? 1 : 0);

// Whether the server still has a Spot changed here as this device last had it, so the change can go up over it. With
// no record of what it had (changed before the app kept one), a Spot made after the dataset was last synced is new
// here, and a copy there from no later than that sync is the one this device had.
const isServerAsExpected = ({
  base, expectedTimestamp, hasRecord, isDeleted, isMoved, localSpot, serverSpot, spotId,
}) => {
  const serverTimestamp = serverSpot?.properties.modified_timestamp;
  if (!serverSpot) {
    // Deleted on both sides, or moved, so in another dataset there, or in one checked on its own
    if (isDeleted || isMoved) return true;
    return hasRecord ? expectedTimestamp === null : getTimestampFromId(spotId) > base;
  }
  // Both sides already have the same copy
  if (localSpot && serverTimestamp === localSpot.properties.modified_timestamp) return true;
  return hasRecord ? serverTimestamp === expectedTimestamp : serverTimestamp <= base;
};

// Merges the server's copy of a dataset changed on both sides into this device's, Spot by Spot. A Spot changed on one
// side only takes that side's copy; one changed on both is a conflict. Changed here means edited, made, deleted or
// moved since the server last had it: what expectedTimestamps (the project's record) holds, or, for a Spot it has no
// record of, edited since the dataset was last synced (base). A base of -Infinity counts every Spot here as changed.
// No base at all, for a dataset with no sync to go by (opened from the device), tells nothing of a Spot the record
// doesn't hold, so each such Spot that differs, or is on one side only, is a conflict rather than either side winning.
// Gives the Spots to take from the server, the dataset's Spot ids after the merge, in this device's order with the
// server's new ones after, and the ids in conflict, each kept as it is here, with those still unresolved from an
// earlier merge (unresolvedSpotIds) among them. Gives
// too, for each Spot kept as changed here with no record, what the server has of it (newRecords): once the server's
// copy is the dataset's base, its timestamp no longer shows the Spot was changed here. isServerChangeTaken says
// whether the merge took a Spot from the server or dropped one the server no longer has.
export const mergeDatasetSpots = ({
  base, deletedSpotIds, expectedTimestamps, localSpotIds, movedSpots, serverSpots, spots, unresolvedSpotIds = [],
}) => {
  // Found in conflict before and not yet chosen between, so still in conflict, whatever its timestamps say now
  const unresolvedIds = new Set(unresolvedSpotIds.map(String));
  const serverSpotsById = new Map(serverSpots.map(spot => [String(spot.properties.id), spot]));
  const localIds = new Set(localSpotIds.map(String));
  const deletedIds = new Set(deletedSpotIds.map(String));
  const conflictSpotIds = [];
  const keptIds = new Set();
  const newRecords = {};
  const spotsToTake = [];
  let isSpotDropped = false;
  [...new Set([...localIds, ...serverSpotsById.keys(), ...deletedIds])].forEach((spotId) => {
    const serverSpot = serverSpotsById.get(spotId);
    const localSpot = spots[spotId];
    const isHere = localIds.has(spotId) && !!localSpot;
    const hasRecord = spotId in expectedTimestamps;
    const isDeleted = deletedIds.has(spotId);
    const isMoved = movedSpots.some(move => isSameId(move.spotId, spotId));
    const isEditedHere = isHere && (hasRecord
      ? localSpot.properties.modified_timestamp !== expectedTimestamps[spotId]
      : localSpot.properties.modified_timestamp > base);
    if (unresolvedIds.has(spotId)) {
      if (localIds.has(spotId)) keptIds.add(spotId);
      conflictSpotIds.push(spotId);
      return;
    }
    if (base == null && !hasRecord && !isMoved && !isDeleted) {
      if (isHere) keptIds.add(spotId);  // As it is here until the user chooses
      const isSame = isHere && serverSpot?.properties.modified_timestamp === localSpot.properties.modified_timestamp;
      if (!isSame) conflictSpotIds.push(spotId);
      return;
    }
    if (!isEditedHere && !isMoved && !isDeleted) {
      if (!serverSpot) {  // Deleted or moved away there
        isSpotDropped = true;
        return;
      }
      keptIds.add(spotId);
      if (serverSpot.properties.modified_timestamp !== localSpot?.properties.modified_timestamp) {
        spotsToTake.push(serverSpot);
      }
      return;
    }
    const expectedTimestamp = expectedTimestamps[spotId];
    // A Spot in conflict stays as it is here until the user chooses
    if (localIds.has(spotId)) keptIds.add(spotId);
    if (!isServerAsExpected({base, expectedTimestamp, hasRecord, isDeleted, isMoved, localSpot, serverSpot, spotId})) {
      conflictSpotIds.push(spotId);
    }
    else if (!hasRecord) newRecords[spotId] = serverSpot?.properties.modified_timestamp ?? null;
  });
  const newServerSpotIds = [...keptIds].filter(spotId => !localIds.has(spotId))
    .map(spotId => serverSpotsById.get(spotId).properties.id);
  return {
    conflictSpotIds: conflictSpotIds,
    isServerChangeTaken: spotsToTake.length > 0 || isSpotDropped,
    newRecords: newRecords,
    spotIds: [...localSpotIds.filter(spotId => keptIds.has(String(spotId))), ...newServerSpotIds],
    spotsToTake: spotsToTake,
  };
};
