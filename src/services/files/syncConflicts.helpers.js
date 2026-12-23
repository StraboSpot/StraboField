// Pure sync-conflict detection rules, extracted from useDownload so the timestamp comparison logic can
// be reasoned about and tested in isolation. These functions take raw values (no store / network / RNFS
// access) and return a classification; the hooks own the I/O and dispatching.

import {createSelector} from '@reduxjs/toolkit';

import {MISSING_PROJECT_STATUS} from '../../modules/connections/connections.constants';
import {getSamplesSplitByDataset} from '../../modules/samples/samples.helpers';
import {getTimestampFromId, isEmpty, isSameId} from '../../shared/helpers';

export const DATASET_STATUS = {IN_SYNC: 'in-sync', CONFLICT: 'conflict', PULL: 'pull'};

/* Internal Functions */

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

/* Exported Functions */

// Route one server dataset: one whose server copy has moved off its base (none, when not on this device) is a conflict
// with a pending local edit and a safe pull without one; otherwise it's in sync. Comparing to the base, rather than a
// plain > check, catches both edit orderings and tolerates clock skew.
export const classifyDatasetChange = ({serverTimestamp, base, isPendingLocalEdit}) => {
  if (base != null && serverTimestamp === base) return DATASET_STATUS.IN_SYNC;
  return isPendingLocalEdit ? DATASET_STATUS.CONFLICT : DATASET_STATUS.PULL;
};

// Compares this device's datasets with the server's to say what a sync does with each: pull, merge, record a base,
// send or settle a delete, or for one gone from the server, delete here or leave to the user. Also which changed there,
// for the check for incoming changes. projectId is the project the server was asked about. isDatasetListReceived is
// false for an empty reply, which says nothing of which datasets the server has, so none counts as gone.
export const compareDatasetsWithServer = (state, serverDatasets, {isDatasetListReceived, projectId}) => {
  const {connections, project: projectState, spot: {spots}} = state;
  const {datasets: localDatasets, deletedDatasetsToUpload, deletedSpotsToUpload, expectedServerCopies,
    movedSpotsToUpload} = projectState;
  const pendingIds = selectPendingUploadDatasetIds(state);
  const baseTimestamps = connections.lastSyncedDatasetTimestamps;
  const idsWithConflictInside = new Set([...connections.conflictedSpots, ...connections.conflictedDatasetNames]
    .map(conflict => String(conflict.datasetId)));
  // Whether the project's record holds a Spot of the dataset changed here that the server may not have. A copy opened
  // from the device can have one while the dataset's own timestamp is the server's, as when the Spot was left in
  // conflict while the dataset's other Spots synced.
  const hasRecordedSpotChange = (dataset) => {
    const isOfDataset = change => isSameId(change.datasetId, dataset.id);
    return (dataset.spotIds || []).some(spotId => spotId in expectedServerCopies.spots)
      || deletedSpotsToUpload.some(isOfDataset) || movedSpotsToUpload.some(isOfDataset);
  };
  const serverIds = new Set(serverDatasets.map(serverDataset => String(serverDataset.id)));
  const comparison = {
    changedThere: [],
    checkedDatasets: [],
    // Deleted here, and changed on the server since this device last had it, or with no base to tell by
    deleteConflicts: [],
    deleteIdsToSend: [],
    goneConflictIds: [],
    goneDeleteIds: [],
    // A dataset deleted here that the server doesn't have, never uploaded or deleted there too, has no delete to send
    settledDeleteIds: deletedDatasetsToUpload.map(({datasetId}) => datasetId)
      .filter(datasetId => !serverIds.has(String(datasetId))),
    toMerge: [],
    toPull: [],
  };
  serverDatasets.forEach((serverDataset) => {
    const id = String(serverDataset.id);
    const localDataset = localDatasets[id];
    // Its delete goes up with this sync, or waits for the user, so nothing of it is brought back down
    if (!localDataset && isDatasetDeletedHere(deletedDatasetsToUpload, id)) {
      const isUnchangedThere = serverDataset.modified_timestamp === getDatasetBase(connections, id);
      if (isUnchangedThere) comparison.deleteIdsToSend.push(serverDataset.id);
      else comparison.deleteConflicts.push(serverDataset);
      return;
    }
    // Here with no base from a sync: opened from the device, or the app updated from a build that kept none. The copy
    // opened, or with none the copy here, stands in for the base and counts as an edit the server may not have, so
    // any other copy there is a conflict rather than pulled over it.
    const isUnchecked = !!localDataset && baseTimestamps[id] == null;
    const base = getDatasetBase(connections, id);
    // A Spot or name still in conflict is this device's until the user chooses, so the dataset holding it is merged
    // rather than pulled over it, even with nothing else to upload
    const status = classifyDatasetChange({
      serverTimestamp: serverDataset.modified_timestamp,
      base: isUnchecked ? base ?? localDataset.modified_timestamp : base,
      isPendingLocalEdit: isUnchecked || idsWithConflictInside.has(id) || pendingIds.includes(id),
    });
    if (status !== DATASET_STATUS.IN_SYNC) comparison.changedThere.push(serverDataset);
    // Merged Spot by Spot. One not yet checked has no base to tell what changed on which side, so each Spot that
    // differs is left to the user rather than pulled over the copy opened. One that is still the server's copy is
    // merged too when the record holds Spots changed here, as only a merge tells whether the server changed them as
    // well. The record is short, so that fetches the Spots of few datasets, if any.
    const isMergeNeeded = status === DATASET_STATUS.CONFLICT || (isUnchecked && hasRecordedSpotChange(localDataset));
    if (isMergeNeeded) comparison.toMerge.push(serverDataset);
    else if (status === DATASET_STATUS.PULL) comparison.toPull.push(serverDataset);
    else if (isUnchecked) comparison.checkedDatasets.push(serverDataset);
  });
  // Synced before and no longer on the server, so deleted there, on another device or left out of a version restored
  // on the website. Edited here, it is a conflict, or uploading the edit would put it back without asking. Unchanged
  // here, it is deleted here too, as an unchanged Spot deleted there is, its samples taken at Spots filed elsewhere
  // moved to those Spots' datasets first. While anything in the project is read only, or when deleting it would delete
  // or change something outside it, it is a conflict instead: the user deletes it here through the dataset's own
  // delete and its checks, or uploads this copy. One never synced (no base) is new here instead, unless the server
  // refused it as deleted: it stays in conflict until the user chooses, or each sync would send it to be refused again.
  if (!isDatasetListReceived) return comparison;
  const wasSynced = id => baseTimestamps[id] != null;
  const goneIds = Object.keys(localDatasets).filter(id => !serverIds.has(id)
    && (wasSynced(id) || isDatasetInConflict(connections.conflictedDatasetIds, id)));
  const isChangedHere = id => pendingIds.includes(id) || hasRecordedSpotChange(localDatasets[id])
    || idsWithConflictInside.has(id);
  // Whether deleting it would delete or change something outside it, which the server didn't delete: a sample of one
  // of its Spots filed in another dataset, a parent in no dataset with a sample in it, or a Spot another dataset holds
  // too. Only an old bug leaves any of these.
  const wouldChangeOutsideDataset = (id) => {
    const {parentsToUnlink, samplesToDelete} = getSamplesSplitByDataset(localDatasets[id], spots, localDatasets);
    const heldElsewhere = new Set(Object.entries(localDatasets).filter(([otherId]) => otherId !== id)
      .flatMap(([, dataset]) => (dataset.spotIds || []).map(String)));
    return !isEmpty(samplesToDelete) || !isEmpty(parentsToUnlink)
      || (localDatasets[id].spotIds || []).some(spotId => heldElsewhere.has(String(spotId)));
  };
  // A project opened meanwhile has none of these datasets, so the server's list says nothing of its own
  const canDeleteHere = id => wasSynced(id) && !isChangedHere(id) && isEmpty(projectState.readOnlyDatasetsIds)
    && projectState.project?.id === projectId && !wouldChangeOutsideDataset(id);
  goneIds.forEach(id => (canDeleteHere(id) ? comparison.goneDeleteIds : comparison.goneConflictIds).push(id));
  return comparison;
};

// The server's timestamp for a dataset as this device last had it: recorded at its last sync, or, opened from the
// device and not yet checked, the one it was opened with
export const getDatasetBase = (connections, datasetId) => (
  connections.lastSyncedDatasetTimestamps[datasetId] ?? connections.uncheckedDatasetTimestamps[datasetId]);

// Each dataset's modified_timestamp by its id, as the sync keeps them. Takes the datasets object of the project slice.
export const getDatasetTimestamps = datasets => Object.fromEntries(
  Object.values(datasets).filter(dataset => !isEmpty(dataset)).map(dataset => [dataset.id, dataset.modified_timestamp]));

// What the server has that this device hasn't brought in yet, told from timestamps alone by the sync's own
// comparison: the names of the datasets added, changed or deleted there since the last sync, or null when there is
// nothing. A dataset in conflict whole shows as a conflict already, so it doesn't count. Any change on the server moves
// the project's timestamp, a Spot's too, so a project changed there with no dataset named had only its own record
// changed.
export const getIncomingChanges = (state, {serverDatasets, serverProjectTimestamp}) => {
  const {connections, project: {datasets: localDatasets, project}} = state;
  const {changedThere, goneConflictIds, goneDeleteIds} = compareDatasetsWithServer(state, serverDatasets,
    {isDatasetListReceived: true, projectId: project?.id});
  const isCounted = id => !isDatasetInConflict(connections.conflictedDatasetIds, id);
  const datasetNames = [
    ...changedThere.filter(serverDataset => isCounted(serverDataset.id)).map(serverDataset => serverDataset.name),
    ...[...goneConflictIds, ...goneDeleteIds].filter(isCounted).map(id => localDatasets[id].name),
  ];
  const isProjectChanged = serverProjectTimestamp != null
    && serverProjectTimestamp !== (connections.lastSyncedProjectTimestamp ?? project?.modified_timestamp);
  return datasetNames.length || isProjectChanged ? {datasetNames} : null;
};

// Whether the project has changes still to go up that a sync can send: not those of a dataset in conflict, which wait
// for the user, nor the delete of one, nor any of a project kept on this device only, which nothing sends
export const hasChangesToSend = (state) => {
  const {conflictedDatasetDeletes, conflictedDatasetIds, isProjectSyncNeeded} = state.connections;
  if (selectIsProjectKeptOnDevice(state)) return false;
  return isProjectSyncNeeded || state.project.deletedDatasetsToUpload.some(
    ({datasetId}) => !conflictedDatasetDeletes.some(({id}) => isSameId(id, datasetId)))
    || selectPendingUploadDatasetIds(state).some(id => !isDatasetInConflict(conflictedDatasetIds, id));
};

// Whether anything here is not on the server yet: changes to send, or ones in conflict waiting for the user
export const hasUnsentChanges = state => hasChangesToSend(state) || selectConflictCount(state) > 0;

// Whether a dataset was deleted here and its delete is still to go up. Takes the project slice's
// deletedDatasetsToUpload.
export const isDatasetDeletedHere = (deletedDatasetsToUpload, datasetId) => deletedDatasetsToUpload
  .some(deleted => isSameId(deleted.datasetId, datasetId));

// Whether a dataset is in conflict whole, gone from the server and not safe to delete here without asking, so it waits
// for the user to choose. Takes the connections slice's conflictedDatasetIds.
export const isDatasetInConflict = (conflictedDatasetIds, datasetId) => conflictedDatasetIds
  .some(conflictedId => isSameId(conflictedId, datasetId));

// Whether a Spot changed here and on the server waits for the user to choose a copy
export const isSpotInConflict = (connections, spotId) => connections.conflictedSpots
  .some(conflict => isSameId(conflict.spotId, spotId));

// Merges the server's copy of a dataset changed on both sides into this device's, Spot by Spot. A Spot changed on one
// side only takes that side's copy; one changed on both is a conflict. Changed here means edited, made, deleted or
// moved since the server last had it: what expectedCopies (the project's record) holds, or, for a Spot it has no
// record of, edited since the dataset was last synced (base). No base at all, for a dataset with no sync to go by
// (opened from the device), tells nothing of a Spot the record doesn't hold, so each such Spot that differs, or is on
// one side only, is a conflict rather than either side winning. Gives the Spots to take from the server, the dataset's
// Spot ids after the merge, in this device's order with the server's new ones after, and the ids in conflict, each kept
// as it is here, with those still unresolved from an earlier merge (unresolvedSpotIds) among them. Gives too, for each
// Spot kept as changed here with no record, what the server has of it (newRecords): once the server's copy is the
// dataset's base, its timestamp no longer shows the Spot was changed here. isServerChangeTaken says whether the merge
// took a Spot from the server or dropped one the server no longer has.
export const mergeDatasetSpots = ({
  base, deletedSpotIds, expectedCopies, localSpotIds, movedSpots, serverSpots, spots, unresolvedSpotIds = [],
}) => {
  // Found in conflict before and not yet chosen between, so still in conflict, whatever its timestamps say now, unless
  // it has since gone from both sides, which leaves nothing to choose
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
    const hasRecord = spotId in expectedCopies;
    const isDeleted = deletedIds.has(spotId);
    const isMoved = movedSpots.some(move => isSameId(move.spotId, spotId));
    const isEditedHere = isHere && (hasRecord
      ? localSpot.properties.modified_timestamp !== expectedCopies[spotId].modified_timestamp
      : localSpot.properties.modified_timestamp > base);
    if (unresolvedIds.has(spotId) && (localSpot || serverSpot)) {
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
    const expectedTimestamp = expectedCopies[spotId]?.modified_timestamp;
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

// How many choices the user has to make: whole datasets, dataset deletes, dataset names, single Spots, parts of the
// project, and a project the server no longer has
export const selectConflictCount = state => state.connections.conflictedDatasetIds.length
  + state.connections.conflictedDatasetDeletes.length
  + state.connections.conflictedDatasetNames.length + selectConflictedSpots(state).length
  + state.connections.conflictedProjectParts.length + (selectIsProjectMissingOnServer(state) ? 1 : 0);

// The Spots in conflict there is something to choose for. One deleted on the server and since deleted here too has no
// copy left to keep, though it stays in connections.conflictedSpots until a sync settles it, as undoing the delete here
// puts it back in conflict.
export const selectConflictedSpots = createSelector(
  [state => state.connections.conflictedSpots, state => state.spot.spots],
  (conflictedSpots, spots) => conflictedSpots.filter(({serverSpot, spotId}) => serverSpot || spots[spotId]),
);

// Whether the user chose to keep a project the server no longer has on this device only, so nothing syncs it
export const selectIsProjectKeptOnDevice = state => (
  state.connections.missingProjectStatus === MISSING_PROJECT_STATUS.KEPT_ON_DEVICE);

// Whether the server no longer has a project synced before, which waits for the user to choose what to do with it
export const selectIsProjectMissingOnServer = state => (
  state.connections.missingProjectStatus === MISSING_PROJECT_STATUS.MISSING);

// Whether the project or a dataset has changes for a sync to send, for the status to show. A project kept on this
// device only has none, as nothing will send them.
export const selectIsUploadPending = state => !selectIsProjectKeptOnDevice(state)
  && (state.connections.isProjectSyncNeeded || selectPendingUploadDatasetIds(state).length > 0);

// The ids, as strings, of the datasets with changes the server doesn't have. The server keeps the timestamp it is sent,
// so one has them while its modified_timestamp is other than its base, and one with no base has never been uploaded.
export const selectPendingUploadDatasetIds = createSelector(
  [state => state.project.datasets, state => state.connections],
  (datasets, connections) => Object.entries(getDatasetTimestamps(datasets))
    .filter(([id, timestamp]) => timestamp !== getDatasetBase(connections, id))
    .map(([id]) => id),
);

// Whether the server has had this project: a sync recorded what it had of it or of a dataset. One opened from the
// device keeps no such record, so it counts as never synced.
export const wasProjectSynced = connections => connections.lastSyncedProjectTimestamp != null
  || Object.keys(connections.lastSyncedDatasetTimestamps).length > 0;
