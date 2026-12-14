import {createListenerMiddleware} from '@reduxjs/toolkit';
import {REHYDRATE} from 'redux-persist';

import {isProjectLoad} from './propagateModifiedTimestamps';
import {refreshCurrentImageBasemapListener} from './refreshCurrentImageBasemap';
import {setLocalSaveNeeded} from '../modules/connections/connections.slice';
import {PROJECT_STATE_RESTORED_ON_OPEN} from '../modules/project/projects.slice';
import {isEqual} from '../shared/helpers';

const listenerMiddleware = createListenerMiddleware();

// Restoring persisted state or loading a project isn't a local edit, though the timestamps change. Telling them apart
// here, rather than clearing the flag once a load finishes, keeps a load that fails partway from leaving it set.
const isLoad = action => action.type === REHYDRATE || isProjectLoad(action);

// Listener 1 — project timestamp changed → flag local save needed
listenerMiddleware.startListening({
  predicate: (action, curr, prev) =>
    !isLoad(action) && curr.project.project?.modified_timestamp !== prev.project.project?.modified_timestamp,
  effect: (action, {dispatch}) => {
    dispatch(setLocalSaveNeeded());
  },
});

// Listener 2 — any dataset timestamp changed → flag local save needed
listenerMiddleware.startListening({
  predicate: (action, curr, prev) => {
    if (isLoad(action)) return false;
    const c = curr.project.datasets, p = prev.project.datasets;
    return Object.keys(c).some(id => c[id]?.modified_timestamp !== p[id]?.modified_timestamp);
  },
  effect: (action, {dispatch}) => {
    dispatch(setLocalSaveNeeded());
  },
});

// Listener 3 — state a save restores changed (a dataset lock, an upload clearing a list) → flag local save needed.
// By value, as a filter that removes nothing still makes a new array.
listenerMiddleware.startListening({
  predicate: (action, curr, prev) => !isLoad(action)
    && PROJECT_STATE_RESTORED_ON_OPEN.some(field => !isEqual(curr.project[field], prev.project[field])),
  effect: (action, {dispatch}) => {
    dispatch(setLocalSaveNeeded());
  },
});

// Listener 4 — the image under the open image basemap changed → refresh the map's copy
listenerMiddleware.startListening(refreshCurrentImageBasemapListener);

// Native moves only change the device, and go to the server with the next upload, so there is nothing to wait for.
// The web version waits for the server.
export const waitForMovesOutOf = async () => true;

export default listenerMiddleware;
