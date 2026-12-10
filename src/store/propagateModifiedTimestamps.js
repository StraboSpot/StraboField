import {isAnyOf} from '@reduxjs/toolkit';

import {
  addedDatasetFromServer,
  addedDatasets,
  addedProject,
  addedProjectFromServer,
  addedProjectStateFromDevice,
  PROJECT_SLICE_NAME,
  propagatedChanges,
} from '../modules/project/projects.slice';
import {SPOT_SLICE_NAME} from '../modules/spots/spots.slice';
import {isEmpty, isSameId} from '../shared/helpers';

// Project actions that load a project, its datasets or its saved state rather than change them, so what they load keeps the
// timestamps it arrives with. A new one has to be added here, or everything it loads looks unsaved. Clearing the
// project needs no entry: with no project open there is nothing to update.
export const isProjectLoad = isAnyOf(
  addedDatasetFromServer, addedDatasets, addedProject, addedProjectFromServer, addedProjectStateFromDevice);

// The keys whose value is not the one it was before the action - changed, added or removed
const getChangedKeys = (before = {}, after = {}) => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(key => before[key] !== after[key]);
};

// Applied by the project slice's own reducer, in the same dispatch, so the project slice is saved with the change
// (propagatedChanges)
const applyToProject = (reducer, nextState, {datasetIds, timestamp}) => (
  reducer(nextState, propagatedChanges({datasetIds: datasetIds, timestamp: timestamp})));

// Spot changes carry the time they were made (withModifiedTimestamp in spots.slice). It compares the Spots before
// and after rather than reading the payload, because several actions find their Spot from the selected one. A Spot
// in no dataset yet, such as the new half of a line split during map editing, updates the project alone. A deleted
// Spot has already left its datasets by then (the project slice takes it out in the same dispatch), so the datasets
// that changed are updated too, even when the id deleted was one with no Spot left to delete.
const updateAfterSpotAction = (reducer, state, nextState, action) => {
  const {shouldPropagateTimestamps, timestamp} = action.meta || {};
  if (!timestamp || !shouldPropagateTimestamps) return nextState;
  const changedSpotIds = getChangedKeys(state.spot.spots, nextState.spot.spots);
  const changedDatasetIds = getChangedKeys(state.project.datasets, nextState.project.datasets);
  const isProjectChanged = state.project.project !== nextState.project.project;
  if (isEmpty(changedSpotIds) && isEmpty(changedDatasetIds) && !isProjectChanged) return nextState;
  const datasetIdsHoldingSpots = Object.keys(nextState.project.datasets).filter(datasetId => (
    nextState.project.datasets[datasetId].spotIds?.some(id => changedSpotIds.some(spotId => isSameId(id, spotId)))
  ));
  return applyToProject(reducer, nextState, {
    datasetIds: [...new Set([...datasetIdsHoldingSpots, ...changedDatasetIds])],
    timestamp: timestamp,
  });
};

// Datasets live in the project slice, so this covers both: a dataset changed updates it and the project, and a dataset
// deleted or a change to the project's own content, such as its tags and memos, updates the project alone
const updateAfterProjectAction = (reducer, state, nextState) => {
  const changedDatasetIds = getChangedKeys(state.project.datasets, nextState.project.datasets);
  const isProjectChanged = state.project.project !== nextState.project.project;
  if (isEmpty(changedDatasetIds) && !isProjectChanged) return nextState;
  return applyToProject(reducer, nextState, {datasetIds: changedDatasetIds, timestamp: Date.now()});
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
    return updateAfterProjectAction(reducer, state, nextState);
  }
  return nextState;
};

export default propagateModifiedTimestamps;
