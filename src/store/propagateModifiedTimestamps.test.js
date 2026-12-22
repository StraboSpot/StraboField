import {Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {persistReducer, persistStore} from 'redux-persist';

import listenerMiddleware from './listenerMiddleware';
import propagateModifiedTimestamps from './propagateModifiedTimestamps';
import connectionsReducer from '../modules/connections/connections.slice';
import projectReducer, {
  addedDatasetFromServer,
  addedDatasets,
  addedNewSpotIdToDataset,
  addedProject,
  addedProjectDescription,
  addedProjectFromServer,
  addedProjectStateFromDevice,
  addedTagToSelectedSpot,
  deletedDataset,
  movedSpotIdBetweenDatasets,
  removedSampleSpotIdsToUpload,
  restoredSpotReferences,
  setReadOnlyDatasetsIds,
  updatedDatasetProperties,
  updatedProject,
} from '../modules/project/projects.slice';
import * as spotsSliceExports from '../modules/spots/spots.slice';
import spotReducer, {
  addedSpotsFromServer,
  deletedSpot,
  deletedSpots,
  editedOrCreatedSpot,
  editedOrCreatedSpots,
  editedSpotImage,
  editedSpotImages,
  editedSpotProperties,
  restoredIntervalDragSnapshot,
  restoredSpots,
} from '../modules/spots/spots.slice';
import {selectPendingUploadDatasetIds} from '../services/files/syncConflicts.helpers';

const reducer = propagateModifiedTimestamps(combineReducers({project: projectReducer, spot: spotReducer}));

const OLD = 1;
const NOW = 1762000000000;

const spotId = 1756000000001;
const otherSpotId = 1756000000002;
const spotInOtherDatasetId = 1756000000003;

const makeSpot = (id, properties = {}) => ({
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {id: id, modified_timestamp: OLD, name: 'Spot ' + id, ...properties},
  type: 'Feature',
});

const getState = ({selectedSpotId} = {}) => {
  const spots = {
    [spotId]: makeSpot(spotId, {images: [{id: 'i1', title: 'Photo'}]}),
    [otherSpotId]: makeSpot(otherSpotId),
    [spotInOtherDatasetId]: makeSpot(spotInOtherDatasetId),
  };
  return reducer({
    project: {
      ...projectReducer(undefined, {type: 'init'}),
      activeDatasetsIds: [],
      datasets: {
        12: {id: 12, modified_timestamp: OLD, name: 'Dataset 1', spotIds: [spotId, otherSpotId]},
        13: {id: 13, modified_timestamp: OLD, name: 'Dataset 2', spotIds: [spotInOtherDatasetId]},
      },
      project: {id: 1, modified_timestamp: OLD},
      selectedTag: {},
    },
    spot: {recentViews: [], selectedAttributes: [], selectedSpot: spots[selectedSpotId] || {}, spots: spots},
  }, {type: 'test/init'});
};

const getStateWithNoProjectOpen = () => {
  const state = getState();
  return {...state, project: {...state.project, project: {}}};
};

const getTimestamps = state => ({
  dataset12: state.project.datasets[12].modified_timestamp,
  dataset13: state.project.datasets[13].modified_timestamp,
  project: state.project.project.modified_timestamp,
});

beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => jest.restoreAllMocks());

describe('a Spot change', () => {
  it('updates the Spot, the dataset holding it and the project to the same time', () => {
    const state = reducer(getState(), editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'}));
    expect(state.spot.spots[spotId].properties.modified_timestamp).toBe(NOW);
    expect(getTimestamps(state)).toEqual({dataset12: NOW, dataset13: OLD, project: NOW});
  });

  // These find their Spot from the selected one, so the action alone does not say which dataset to update
  it('finds the Spot from the selection when the action does not name it', () => {
    const state = reducer(getState({selectedSpotId: spotInOtherDatasetId}),
      editedSpotProperties({field: 'notes', value: 'Sunny'}));
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: NOW, project: NOW});
  });

  it('updates every dataset holding a Spot changed together', () => {
    const state = reducer(getState(), editedOrCreatedSpots([makeSpot(otherSpotId), makeSpot(spotInOtherDatasetId)]));
    expect(getTimestamps(state)).toEqual({dataset12: NOW, dataset13: NOW, project: NOW});
  });

  it('updates the images of the selected Spot and its dataset', () => {
    const state = reducer(getState({selectedSpotId: spotId}), editedSpotImages([{id: 'i2'}]));
    expect(state.spot.spots[spotId].properties.modified_timestamp).toBe(NOW);
    expect(getTimestamps(state)).toEqual({dataset12: NOW, dataset13: OLD, project: NOW});
  });

  // It used to stamp the selected Spot instead, which is not the one changed when another Spot holds the image
  it('updates the Spot holding an edited image, not the Spot that happens to be selected', () => {
    const state = reducer(getState({selectedSpotId: spotInOtherDatasetId}), editedSpotImage({id: 'i1', title: 'New'}));
    expect(state.spot.spots[spotId].properties.modified_timestamp).toBe(NOW);
    expect(state.spot.spots[spotInOtherDatasetId].properties.modified_timestamp).toBe(OLD);
    expect(getTimestamps(state)).toEqual({dataset12: NOW, dataset13: OLD, project: NOW});
  });

  it('updates the project alone for a Spot in no dataset yet', () => {
    const state = reducer(getState(), editedOrCreatedSpot(makeSpot(1756000000009)));
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: OLD, project: NOW});
  });

  // A deleted Spot's id is taken out of its dataset by a separate action, so here it is still listed and found. The
  // actions are made in the test, after Date.now is mocked, since they take their time when made.
  it.each([
    ['one Spot', () => deletedSpot(spotId), {dataset12: NOW, dataset13: OLD, project: NOW}],
    ['several Spots', () => deletedSpots([spotId, spotInOtherDatasetId]),
      {dataset12: NOW, dataset13: NOW, project: NOW}],
  ])('updates the datasets of %s deleted and the project', (name, makeAction, timestamps) => {
    expect(getTimestamps(reducer(getState(), makeAction()))).toEqual(timestamps);
  });

  // The delete may already have been sent, so restoring the old timestamps would leave the dataset older than the
  // server's copy and the restored Spots would never go up
  it('updates the datasets of Spots restored by an undo rather than putting their old timestamps back', () => {
    const before = getState();
    const deleted = before.spot.spots[spotId];
    let state = reducer(before, deletedSpot(spotId));
    state = reducer(state, restoredSpotReferences({datasets: before.project.datasets}));
    state = reducer(state, restoredSpots({[spotId]: deleted}));
    expect(state.spot.spots[spotId]).toEqual(deleted);
    expect(getTimestamps(state)).toEqual({dataset12: NOW, dataset13: OLD, project: NOW});
  });

  it('updates the project when an undo puts its tags back, leaving datasets it did not change', () => {
    const before = getState();
    const tags = [{id: 't1', name: 'Tag 1', spots: [spotId]}];
    const state = reducer(before, restoredSpotReferences({datasets: before.project.datasets, tags: tags}));
    expect(state.project.project.tags).toEqual(tags);
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: OLD, project: NOW});
  });

  it('does nothing when the Spot it names is not there', () => {
    const before = getState();
    const state = reducer(before, editedSpotProperties({field: 'notes', spotId: 1756000000009, value: 'Sunny'}));
    expect(getTimestamps(state)).toEqual(getTimestamps(before));
  });

  it('changes nothing when no project is open', () => {
    const action = editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'});
    const state = reducer(getStateWithNoProjectOpen(), action);
    expect(state.project.project).toEqual({});
    expect(state.project.datasets[12].modified_timestamp).toBe(OLD);
  });
});

describe('a Spot change held back for an interval drag', () => {
  it('moves the Spot but leaves its dataset and the project until the reorder is saved', () => {
    const state = reducer(getState(), editedOrCreatedSpots([makeSpot(spotId)], {shouldPropagateTimestamps: false}));
    expect(state.spot.spots[spotId].properties.modified_timestamp).toBe(NOW);
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: OLD, project: OLD});
  });

  it('leaves them alone when a cancel puts the snapshot back', () => {
    const state = reducer(getState(), restoredIntervalDragSnapshot([makeSpot(spotId)]));
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: OLD, project: OLD});
  });
});

describe('a project change', () => {
  it('updates a dataset changed and the project', () => {
    const state = reducer(getState(), addedNewSpotIdToDataset({datasetId: 13, spotId: 1756000000009}));
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: NOW, project: NOW});
  });

  it('updates a renamed dataset and the project', () => {
    const state = reducer(getState(), updatedDatasetProperties({id: 13, name: 'Renamed'}));
    expect(state.project.datasets[13].name).toBe('Renamed');
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: NOW, project: NOW});
  });

  it('updates the project alone for a change to its own content', () => {
    const state = reducer(getState(), updatedProject({field: 'tags', value: [{id: 't1', name: 'Tag'}]}));
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: OLD, project: NOW});
  });

  it('updates the project for a deleted dataset', () => {
    const state = reducer(getState(), deletedDataset(13));
    expect(state.project.project.modified_timestamp).toBe(NOW);
    expect(state.project.datasets[12].modified_timestamp).toBe(OLD);
  });

  it('marks a project just created as modified', () => {
    const state = reducer(getStateWithNoProjectOpen(), addedProjectDescription({id: 2, modified_timestamp: OLD}));
    expect(state.project.project).toEqual({id: 2, modified_timestamp: NOW});
  });

  // State kept beside the project, such as what the tag pages are doing, is not saved with it
  it('leaves the timestamps alone when nothing saved changes', () => {
    const state = reducer(getState(), addedTagToSelectedSpot(true));
    expect(getTimestamps(state)).toEqual({dataset12: OLD, dataset13: OLD, project: OLD});
  });

  it('changes nothing when no project is open', () => {
    const state = reducer(getStateWithNoProjectOpen(), updatedDatasetProperties({id: 13, name: 'Renamed'}));
    expect(state.project.project).toEqual({});
    expect(state.project.datasets[13].modified_timestamp).toBe(OLD);
  });
});

// A project, datasets or Spots arriving from the server, a backup or the device are not a change made here
describe('a load', () => {
  const loadedDatasets = {
    12: {id: 12, modified_timestamp: OLD, name: 'Loaded 1', spotIds: [spotId]},
    13: {id: 13, modified_timestamp: OLD, name: 'Loaded 2', spotIds: []},
  };
  it.each([
    ['addedDatasets', addedDatasets(loadedDatasets)],
    ['addedDatasetFromServer', addedDatasetFromServer(loadedDatasets[12])],
    ['addedProject', addedProject({id: 1, modified_timestamp: OLD, description: {project_name: 'Loaded'}})],
    ['addedProjectFromServer', addedProjectFromServer({id: 1, modified_timestamp: OLD, description: {}})],
    ['addedSpotsFromServer', addedSpotsFromServer([makeSpot(spotId, {name: 'From server'})])],
  ])('keeps the timestamps %s arrives with', (name, action) => {
    expect(getTimestamps(reducer(getState(), action))).toEqual({dataset12: OLD, dataset13: OLD, project: OLD});
  });
});

// Why this is done in the reducer rather than in a listener: the dirty-flag listeners compare timestamps before and
// after each action, so they have to be updated in the same dispatch as the change
describe('with the dirty-flag listeners', () => {
  const getStore = (projectFields) => {
    const state = getState();
    return configureStore({
      middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
      preloadedState: {
        ...state,
        // Both datasets as they were last synced
        connections: {...connectionsReducer(undefined, {type: 'init'}), lastSyncedDatasetTimestamps: {12: OLD, 13: OLD}},
        project: {...state.project, ...projectFields},
      },
      reducer: propagateModifiedTimestamps(
        combineReducers({connections: connectionsReducer, project: projectReducer, spot: spotReducer})),
    });
  };

  it('marks a local save needed for a Spot edit', () => {
    const store = getStore();
    store.dispatch(editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'}));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(true);
  });

  it('does not mark a local save needed for a load', () => {
    const store = getStore();
    store.dispatch(addedDatasets(store.getState().project.datasets));
    store.dispatch(addedSpotsFromServer([makeSpot(spotId, {name: 'From server'})]));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
  });

  // A download that fails after the project arrives must not leave the half-loaded project flagged for auto backup
  it('does not mark a local save needed for a load that changes the timestamps', () => {
    const store = getStore();
    store.dispatch(addedProjectFromServer({id: 1, modified_timestamp: OLD + 1, description: {}}));
    store.dispatch(addedDatasetFromServer({id: 12, modified_timestamp: OLD + 1, name: 'From server'}));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
  });

  it('leaves only the dataset holding an edited Spot with changes to upload', () => {
    const store = getStore();
    store.dispatch(editedSpotProperties({field: 'notes', spotId: spotInOtherDatasetId, value: 'Sunny'}));
    expect(selectPendingUploadDatasetIds(store.getState())).toEqual(['13']);
    expect(store.getState().connections.isProjectSyncNeeded).toBe(true);
  });

  // Auto sync applies what it pulls with these, so they must not flag it to be pushed straight back
  it('does not flag a sync for a project or dataset applied from the server', () => {
    const store = getStore();
    store.dispatch(addedProjectFromServer({id: 1, modified_timestamp: OLD + 1, description: {}}));
    store.dispatch(addedDatasetFromServer({id: 12, modified_timestamp: OLD + 1, name: 'From server'}));
    expect(store.getState().connections.isProjectSyncNeeded).toBe(false);
  });

  // Else locking a dataset, then opening another project, leaves the lock out of this project's save
  it('marks a local save needed for locking a dataset', () => {
    const store = getStore({readOnlyDatasetsIds: []});
    store.dispatch(setReadOnlyDatasetsIds(12));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(true);
  });

  it('marks a local save needed for an upload taking a sample off the list waiting for one', () => {
    const store = getStore({sampleSpotIdsToUpload: [spotId]});
    store.dispatch(removedSampleSpotIdsToUpload([spotId]));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(true);
  });

  it('does not mark a local save needed for an upload that takes nothing off the list', () => {
    const store = getStore({sampleSpotIdsToUpload: []});
    store.dispatch(removedSampleSpotIdsToUpload([spotId]));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
  });

  it('does not mark a local save needed for opening a save', () => {
    const store = getStore({readOnlyDatasetsIds: []});
    store.dispatch(addedProjectStateFromDevice({readOnlyDatasetsIds: [12]}));
    expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
  });
});

// A new Spot reducer that changes a Spot must be wrapped in withModifiedTimestamp. List it here only if it changes no
// Spot, or loads or restores Spots that keep their own timestamps.
it('has every Spot action that is not a change made here listed', () => {
  const actionsWithoutTimestamp = [
    'addedSpotsFromDevice',
    'addedSpotsFromServer',
    'clearedSelectedSpots',
    'clearedSpots',
    'deselectedAttributes',
    'resetSpotState',
    'restoredIntervalDragSnapshot',
    'setIntersectedSpotsForTagging',
    'setSelectedAttributes',
    'setSelectedSpot',
  ];
  // A string has a match method too, so an action creator is told apart by being a function as well
  const actionCreators = Object.entries(spotsSliceExports)
    .filter(([, value]) => typeof value === 'function' && typeof value.match === 'function');
  const unlisted = actionCreators
    .filter(([name, actionCreator]) => !actionCreator({}).meta?.timestamp && !actionsWithoutTimestamp.includes(name))
    .map(([name]) => name);
  expect(unlisted).toEqual([]);
});

// A sync tells a Spot changed only on the server from one changed on both sides by what the server is expected to have
describe('recording the Spots changed here', () => {
  it('keeps the timestamp a Spot had before its first change, through later ones', () => {
    const edited = reducer(getState(), editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'}));
    Date.now.mockReturnValue(NOW + 1000);
    const editedAgain = reducer(edited, editedSpotProperties({field: 'notes', spotId: spotId, value: 'Windy'}));
    expect(editedAgain.project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
  });

  it('keeps null for a Spot made here', () => {
    const newSpotId = 1756000000009;
    const state = reducer(getState(), editedOrCreatedSpot(makeSpot(newSpotId)));
    expect(state.project.expectedServerTimestamps.spots).toEqual({[newSpotId]: null});
  });

  it('keeps a deleted Spot', () => {
    expect(reducer(getState(), deletedSpot(spotId)).project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
  });

  it('keeps a Spot moved to another dataset, and none already in it', () => {
    const state = reducer(getState(), movedSpotIdBetweenDatasets({spotIds: [spotId, spotInOtherDatasetId],
      toDatasetId: 13}));
    expect(state.project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
  });

  // A drag holds back the dataset timestamps until it is saved, but its Spots have still changed
  it('keeps a Spot changed during an interval drag', () => {
    const state = reducer(getState(), editedOrCreatedSpots([makeSpot(spotId, {notes: 'Dragged'})],
      {shouldPropagateTimestamps: false}));
    expect(state.project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
  });

  // Put back as it was, the Spot is the copy the server has again
  it('drops the record of a Spot changed during an interval drag that is canceled', () => {
    const dragged = reducer(getState(), editedOrCreatedSpots([makeSpot(spotId, {notes: 'Dragged'})],
      {shouldPropagateTimestamps: false}));
    const canceled = reducer(dragged, restoredIntervalDragSnapshot([makeSpot(spotId)]));
    expect(canceled.project.expectedServerTimestamps.spots).toEqual({});
  });

  // Changed before the drag, it still has that change to send
  it('keeps the record a Spot had before an interval drag that is canceled', () => {
    const edited = reducer(getState(), editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'}));
    const snapshot = [edited.spot.spots[spotId]];
    Date.now.mockReturnValue(NOW + 1000);
    const dragged = reducer(edited, editedOrCreatedSpots([makeSpot(spotId, {notes: 'Dragged'})],
      {shouldPropagateTimestamps: false}));
    const canceled = reducer(dragged, restoredIntervalDragSnapshot(snapshot));
    expect(canceled.project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
  });

  it('keeps nothing for Spots from the server', () => {
    const state = reducer(getState(), addedSpotsFromServer([makeSpot(spotId, {modified_timestamp: NOW})]));
    expect(state.project.expectedServerTimestamps.spots).toEqual({});
  });

  // The web sends its changes through the same sync
  it('keeps the Spots changed on the web too', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const state = reducer(getState(), editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'}));
    expect(state.project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
  });
});

// What a merge tells who changed what by, so a copy the server may not have had must never be kept as one
describe('keeping a Spot as the server had it', () => {
  const synced = {conflictedSpots: [], lastSyncedDatasetTimestamps: {12: OLD, 13: OLD}};
  const fullReducer = propagateModifiedTimestamps(combineReducers(
    {connections: (state = synced) => state, project: projectReducer, spot: spotReducer}));
  const editNotes = (state, value) => fullReducer(state,
    editedSpotProperties({field: 'notes', spotId: spotId, value: value}));

  it('keeps the copy from before the first change, through later ones', () => {
    const edited = editNotes({...getState(), connections: synced}, 'Sunny');
    Date.now.mockReturnValue(NOW + 1000);
    expect(editNotes(edited, 'Windy').project.baseSpots).toEqual({[spotId]: getState().spot.spots[spotId]});
  });

  it.each([
    ['its dataset was never synced', {...synced, lastSyncedDatasetTimestamps: {}}],
    ['it changed after its dataset was last synced', {...synced, lastSyncedDatasetTimestamps: {12: OLD - 1}}],
    ['it is in conflict', {...synced, conflictedSpots: [{datasetId: 12, serverSpot: null, spotId: spotId}]}],
  ])('keeps no copy when %s', (_, connections) => {
    const {project} = editNotes({...getState(), connections: connections}, 'Sunny');
    expect(project.expectedServerTimestamps.spots).toEqual({[spotId]: OLD});
    expect(project.baseSpots).toEqual({});
  });

  it('keeps no copy of a Spot made or deleted here', () => {
    const state = {...getState(), connections: synced};
    expect(fullReducer(state, editedOrCreatedSpot(makeSpot(1756000000009))).project.baseSpots).toEqual({});
    expect(fullReducer(state, deletedSpot(spotId)).project.baseSpots).toEqual({});
  });

  it('drops the copy when an interval drag is canceled', () => {
    const dragged = fullReducer({...getState(), connections: synced},
      editedOrCreatedSpots([makeSpot(spotId, {notes: 'Dragged'})], {shouldPropagateTimestamps: false}));
    expect(Object.keys(dragged.project.baseSpots)).toEqual([String(spotId)]);
    expect(fullReducer(dragged, restoredIntervalDragSnapshot([makeSpot(spotId)])).project.baseSpots).toEqual({});
  });
});

// redux-persist saves a slice only when the slice's own reducer changes it, so what is updated above a change has to be
// made by the project slice, or a reload or restart finds the change with nothing saying it is still to go up
describe('saving to storage', () => {
  const getPersistedStore = async () => {
    const stored = {};
    const storage = {
      getItem: key => Promise.resolve(stored[key] ?? null),
      removeItem: key => Promise.resolve(delete stored[key]),
      setItem: (key, value) => Promise.resolve(stored[key] = value),
    };
    // Saved as redux-persist saves a slice, each field on its own, so it is what the store starts from
    const saveSlice = (key, slice) => {
      stored[`persist:${key}`] = JSON.stringify(
        Object.fromEntries(Object.entries(slice).map(([field, value]) => [field, JSON.stringify(value)])));
    };
    const {project, spot} = getState();
    saveSlice('project', project);
    saveSlice('spot', spot);
    const store = configureStore({
      middleware: getDefaultMiddleware => getDefaultMiddleware({immutableCheck: false, serializableCheck: false}),
      reducer: propagateModifiedTimestamps(combineReducers({
        project: persistReducer({key: 'project', storage: storage, timeout: null}, projectReducer),
        spot: persistReducer({key: 'spot', storage: storage, timeout: null}, spotReducer),
      })),
    });
    const persistor = persistStore(store);
    await new Promise((resolve) => {
      if (persistor.getState().bootstrapped) resolve();
      else persistor.subscribe(() => persistor.getState().bootstrapped && resolve());
    });
    const getSaved = async (key, field) => {
      await persistor.flush();
      return JSON.parse(JSON.parse(stored[`persist:${key}`])[field]);
    };
    return {getSaved, store};
  };

  it('saves the record and the timestamps above a Spot change with the Spot', async () => {
    const {getSaved, store} = await getPersistedStore();
    store.dispatch(editedSpotProperties({field: 'notes', spotId: spotId, value: 'Sunny'}));
    expect((await getSaved('spot', 'spots'))[spotId].properties.notes).toBe('Sunny');
    expect(await getSaved('project', 'expectedServerTimestamps')).toEqual({spots: {[spotId]: OLD}});
    expect((await getSaved('project', 'datasets'))[12].modified_timestamp).toBe(NOW);
    expect((await getSaved('project', 'project')).modified_timestamp).toBe(NOW);
  });

  // A drag holds back the timestamps until it is saved, so no timestamp change saves the project with the record
  it('saves the record of a Spot changed during an interval drag', async () => {
    const {getSaved, store} = await getPersistedStore();
    store.dispatch(editedOrCreatedSpots([makeSpot(spotId, {notes: 'Dragged'})], {shouldPropagateTimestamps: false}));
    expect(await getSaved('project', 'expectedServerTimestamps')).toEqual({spots: {[spotId]: OLD}});
    expect((await getSaved('project', 'datasets'))[12].modified_timestamp).toBe(OLD);
  });

  it('saves the timestamps above a project change', async () => {
    const {getSaved, store} = await getPersistedStore();
    store.dispatch(updatedDatasetProperties({id: 12, name: 'Renamed'}));
    expect((await getSaved('project', 'datasets'))[12]).toMatchObject({modified_timestamp: NOW, name: 'Renamed'});
    expect((await getSaved('project', 'project')).modified_timestamp).toBe(NOW);
  });
});
