import {isAnyOf} from '@reduxjs/toolkit';

import {
  addedDatasetFromServer,
  addedDatasets,
  addedProject,
  addedProjectFromServer,
  addedProjectStateFromDevice,
  mergedDatasetFromServer,
  movedSpotIdBetweenDatasets,
  PROJECT_SLICE_NAME,
  propagatedChanges,
} from '../modules/project/projects.slice';
import {SPOT_SLICE_NAME} from '../modules/spots/spots.slice';
import {isSpotInConflict} from '../services/files/syncConflicts.helpers';
import {isEmpty, isSameId} from '../shared/helpers';

// Project actions that load a project, its datasets or its saved state rather than change them, so what they load keeps the
// timestamps it arrives with. A new one has to be added here, or everything it loads looks unsaved. Clearing the
// project needs no entry: with no project open there is nothing to update.
export const isProjectLoad = isAnyOf(
  addedDatasetFromServer, addedDatasets, addedProject, addedProjectFromServer, addedProjectStateFromDevice,
  mergedDatasetFromServer);

// The keys whose value is not the one it was before the action - changed, added or removed
const getChangedKeys = (before = {}, after = {}) => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(key => before[key] !== after[key]);
};

// The Spots among those given whose copy from before the change is known to be the server's: the dataset has been synced
// since the Spot last changed, and it isn't waiting in conflict. Any other could hold a change made here before and
// never sent, which would pass for the server's. A Spot deleted here has no copy to merge.
const getSpotIdsAsOnServer = (state, nextState, spotIds) => {
  const connections = {conflictedSpots: [], lastSyncedDatasetTimestamps: {}, ...state.connections};
  const candidateIds = new Set(spotIds.filter(spotId => state.spot?.spots[spotId] && nextState.spot?.spots[spotId]
    && !isSpotInConflict(connections, spotId)));
  if (!candidateIds.size) return candidateIds;
  return new Set(Object.values(state.project.datasets).flatMap(dataset => (dataset.spotIds || []).map(String)
    .filter(spotId => candidateIds.has(spotId)
      && state.spot.spots[spotId].properties.modified_timestamp <= connections.lastSyncedDatasetTimestamps[dataset.id])));
};

// For each Spot changed here for the first time since the server last had it, what the server is expected to have of it
// (expectedServerCopies in the project slice): the modified_timestamp it had before, or null for a new Spot, and its
// copy from then, when that is known to be the server's. A later change keeps the first one, as that is still what the
// server has.
const getSpotRecords = (state, nextState, changedSpotIds) => {
  const spotIds = changedSpotIds.filter(spotId => !(spotId in nextState.project.expectedServerCopies.spots));
  const spotIdsAsOnServer = getSpotIdsAsOnServer(state, nextState, spotIds);
  return Object.fromEntries(spotIds.map((spotId) => {
    const spot = state.spot?.spots[spotId];
    const record = {modified_timestamp: spot?.properties.modified_timestamp ?? null};
    return [spotId, spotIdsAsOnServer.has(spotId) ? {...record, spot: spot} : record];
  }));
};

// Applied by the project slice's own reducer, in the same dispatch, so the project slice is saved with the change
// (propagatedChanges). Nothing is applied when there is nothing to record or stamp.
const applyToProject = (reducer, state, nextState, {datasetIds = [], records = {}, timestamp}) => (
  isEmpty(records) && !timestamp ? nextState
    : reducer(nextState, propagatedChanges({
      datasetIds: datasetIds,
      records: records,
      timestamp: timestamp,
    })));

// Spot changes carry the time they were made (withModifiedTimestamp in spots.slice). It compares the Spots before
// and after rather than reading the payload, because several actions find their Spot from the selected one. A Spot
// in no dataset yet, such as the new half of a line split during map editing, updates the project alone. A deleted
// Spot has already left its datasets by then (the project slice takes it out in the same dispatch), so the datasets
// that changed are updated too, even when the id deleted was one with no Spot left to delete. An interval drag holds
// back the timestamps until it is saved, but the Spots it moves are changed all the same.
const updateAfterSpotAction = (reducer, state, nextState, action) => {
  const {shouldPropagateTimestamps, timestamp} = action.meta || {};
  if (!timestamp) return nextState;
  const changedSpotIds = getChangedKeys(state.spot.spots, nextState.spot.spots);
  const records = getSpotRecords(state, nextState, changedSpotIds);
  const changedDatasetIds = getChangedKeys(state.project.datasets, nextState.project.datasets);
  const isProjectChanged = state.project.project !== nextState.project.project;
  const isChanged = !isEmpty(changedSpotIds) || !isEmpty(changedDatasetIds) || isProjectChanged;
  if (!shouldPropagateTimestamps || !isChanged) return applyToProject(reducer, state, nextState, {records: records});
  const datasetIdsHoldingSpots = Object.keys(nextState.project.datasets).filter(datasetId => (
    nextState.project.datasets[datasetId].spotIds?.some(id => changedSpotIds.some(spotId => isSameId(id, spotId)))
  ));
  return applyToProject(reducer, state, nextState, {
    datasetIds: [...new Set([...datasetIdsHoldingSpots, ...changedDatasetIds])],
    records: records,
    timestamp: timestamp,
  });
};

// The Spots a move took into the dataset given, which were not in it before
const getMovedSpotIds = (state, nextState, {spotIds, toDatasetId}) => {
  const isIn = (projectState, spotId) => projectState.datasets[toDatasetId]?.spotIds?.some(id => isSameId(id, spotId));
  return spotIds.filter(spotId => isIn(nextState.project, spotId) && !isIn(state.project, spotId)).map(String);
};

// Datasets live in the project slice, so this covers both: a dataset changed updates it and the project, and a dataset
// deleted or a change to the project's own content, such as its tags and memos, updates the project alone. A Spot
// moved to another dataset is changed too, though the Spot itself is the same.
const updateAfterProjectAction = (reducer, state, nextState, action) => {
  const records = movedSpotIdBetweenDatasets.match(action)
    ? getSpotRecords(state, nextState, getMovedSpotIds(state, nextState, action.payload))
    : {};
  const changedDatasetIds = getChangedKeys(state.project.datasets, nextState.project.datasets);
  const isProjectChanged = state.project.project !== nextState.project.project;
  if (isEmpty(changedDatasetIds) && !isProjectChanged) {
    return applyToProject(reducer, state, nextState, {records: records});
  }
  return applyToProject(reducer, state, nextState,
    {datasetIds: changedDatasetIds, records: records, timestamp: Date.now()});
};

// Updates the timestamps above whatever an action changed, so no reducer has to: a Spot change updates the datasets
// holding it and the project, and a dataset change updates the project. Spots and datasets live in different slices,
// so only a wrapper around them both can do this in the same dispatch as the change. It works out what to update and
// has the project slice apply it (applyToProject), as redux-persist doesn't save a change made from out here.
const propagateModifiedTimestamps = reducer => (state, action) => {
  const nextState = reducer(state, action);
  // With no project open there is nothing to update, and a timestamp alone would make an empty project look like one
  if (isEmpty(nextState.project.project)) return nextState;
  if (action.type.startsWith(SPOT_SLICE_NAME + '/')) return updateAfterSpotAction(reducer, state, nextState, action);
  if (action.type.startsWith(PROJECT_SLICE_NAME + '/') && !isProjectLoad(action)) {
    return updateAfterProjectAction(reducer, state, nextState, action);
  }
  return nextState;
};

export default propagateModifiedTimestamps;
