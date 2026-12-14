import {Platform} from 'react-native';

import {createListenerMiddleware, isAnyOf} from '@reduxjs/toolkit';
import {REHYDRATE} from 'redux-persist';

import {isProjectLoad} from './propagateModifiedTimestamps';
import {refreshCurrentImageBasemapListener} from './refreshCurrentImageBasemap';
import {
  setLocalSaveNeeded,
  setPendingImagesChanges,
  setProjectSyncNeeded,
  updatedImageFileVersions,
} from '../modules/connections/connections.slice';
import {getFileVersionChanges, getImagesOf} from '../modules/images/imageFileVersions.helpers';
import {
  addedProjectFromServer,
  PROJECT_STATE_RESTORED_ON_OPEN,
  updatedProject,
} from '../modules/project/projects.slice';
import {addedSpotsFromServer, editedSpotImages} from '../modules/spots/spots.slice';
import {isEmpty, isEqual} from '../shared/helpers';

const listenerMiddleware = createListenerMiddleware();

// Restoring persisted state or loading a project isn't a local edit, though the timestamps change. Telling them apart
// here, rather than clearing the flag once a load finishes, keeps a load that fails partway from leaving it set.
// Loads include a project or dataset applied from the server, which is already in sync, so it isn't flagged either.
const isLoad = action => action.type === REHYDRATE || isProjectLoad(action);

// Collect every image id across all of a project's memos.
const getMemoImageIds = memos => new Set((memos || []).flatMap(memo => (memo.images || []).map(i => i.id)));

// Listener 1 — project timestamp changed → flag project sync needed + local save needed
listenerMiddleware.startListening({
  predicate: (action, curr, prev) =>
    !isLoad(action) && curr.project.project?.modified_timestamp !== prev.project.project?.modified_timestamp,
  effect: (action, {dispatch}) => {
    dispatch(setProjectSyncNeeded());
    dispatch(setLocalSaveNeeded());
  },
});

// Listener 2 — any dataset timestamp changed → flag project sync needed + local save needed. Which datasets have changes
// to upload follows from their timestamps (selectPendingUploadDatasetIds).
listenerMiddleware.startListening({
  predicate: (action, curr, prev) => {
    if (isLoad(action)) return false;
    const c = curr.project.datasets, p = prev.project.datasets;
    return Object.keys(c).some(id => c[id]?.modified_timestamp !== p[id]?.modified_timestamp);
  },
  effect: (action, {dispatch}) => {
    dispatch(setProjectSyncNeeded());
    dispatch(setLocalSaveNeeded());
  },
});

// Listener 3 — images added to a spot → flag images as pending upload to the server.
// The dataset + project timestamps are updated in the same dispatch by propagateModifiedTimestamps,
// so listeners 1 & 2 flag the sync. The web uploads an image as it is added, so nothing waits there.
listenerMiddleware.startListening({
  actionCreator: editedSpotImages,
  effect: (_action, {dispatch}) => {
    if (Platform.OS !== 'web') dispatch(setPendingImagesChanges(true));
  },
});

// Listener 4 — image added to a memo → flag images as pending upload to the server.
// updatedProject also fires for non-image memo edits (text, tags), so only flag when a new image id appears.
listenerMiddleware.startListening({
  actionCreator: updatedProject,
  effect: (action, {dispatch, getState, getOriginalState}) => {
    if (action.payload?.field !== 'reports' || Platform.OS === 'web') return;
    const prevIds = getMemoImageIds(getOriginalState().project.project?.reports);
    const currIds = getMemoImageIds(getState().project.project?.reports);
    const hasNewImage = [...currIds].some(id => !prevIds.has(id));
    if (hasNewImage) dispatch(setPendingImagesChanges(true));
  },
});

// Listener 5 — state a save restores changed (a dataset lock, an upload clearing a list) → flag local save needed.
// By value, as a filter that removes nothing still makes a new array.
listenerMiddleware.startListening({
  predicate: (action, curr, prev) => !isLoad(action)
    && PROJECT_STATE_RESTORED_ON_OPEN.some(field => !isEqual(curr.project[field], prev.project[field])),
  effect: (action, {dispatch}) => {
    dispatch(setLocalSaveNeeded());
  },
});

// Listener 6 — Spots or memos from the server with an image redrawn elsewhere → record that the file here is behind
// until its new one is downloaded. Native only: the web shows the server's file.
listenerMiddleware.startListening({
  matcher: isAnyOf(addedProjectFromServer, addedSpotsFromServer),
  effect: (action, {dispatch, getState, getOriginalState}) => {
    if (Platform.OS === 'web') return;
    const before = getOriginalState();
    // Only what the action brought: the Spots it gives, or the project's memos
    const [imagesBefore, imagesAfter] = addedSpotsFromServer.match(action)
      ? [getImagesOf(action.payload.map(spot => before.spot.spots[spot.properties.id]).filter(Boolean)),
        getImagesOf(action.payload)]
      : [getImagesOf([], before.project.project?.reports), getImagesOf([], getState().project.project?.reports)];
    const changes = getFileVersionChanges(imagesBefore, imagesAfter, getState().connections.imageFileVersions);
    if (!isEmpty(changes)) dispatch(updatedImageFileVersions(changes));
  },
});

// Listener 7 — the image under the open image basemap changed → refresh the map's copy
listenerMiddleware.startListening(refreshCurrentImageBasemapListener);

export default listenerMiddleware;
