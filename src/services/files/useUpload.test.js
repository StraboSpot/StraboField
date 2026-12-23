import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {mergeProject, PROJECT_PART} from './projectMerge.helpers';
import {selectConflictedSpots, selectPendingUploadDatasetIds} from './syncConflicts.helpers';
import useUpload, {isManualSyncRunning} from './useUpload';
import {getRecordedCopies, getRecordedTimestamps, makeServerCopies} from '../../../jest/serverCopies';
import connectionsReducer, {
  openedProjectFromDevice,
  setAutoSyncing,
  setConflictedDatasetIds,
  setConflictedProjectParts,
  setDatabaseIsSelected,
  setLastSyncedDatasets,
  setLastSyncedProject,
} from '../../modules/connections/connections.slice';
import homeReducer, {setUnsavedEdit} from '../../modules/home/home.slice';
import mapReducer from '../../modules/maps/maps.slice';
import projectReducer, {
  addedDatasetFromServer,
  addedDatasets,
  addedProjectStateFromDevice,
  addedSampleSpotIdToUpload,
  addedProjectFromServer,
  deletedDataset,
  deletedTemplate,
  mergedDatasetFromServer,
  movedSpotIdBetweenDatasets,
  recordedNewSpots,
  removedDeletionsUploaded,
  setReadOnlyDatasetsIds,
  updatedDatasetProperties,
  updatedProject,
} from '../../modules/project/projects.slice';
import spotReducer, {
  addedSpotsFromDevice,
  addedSpotsFromServer,
  deletedSpot,
  editedSpotProperties,
} from '../../modules/spots/spots.slice';
import listenerMiddleware from '../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';

const mockServer = {
  addDatasetToProject: jest.fn(),
  deleteDataset: jest.fn(),
  deleteDatasetSpot: jest.fn(),
  getDatasets: jest.fn(),
  getDatasetSpots: jest.fn(),
  getDatasetSpotTimestamps: jest.fn(),
  getProjectDeletionTypes: jest.fn(),
  getSomeDatasetSpots: jest.fn(),
  moveSpotToDataset: jest.fn(),
  recordProjectDeletions: jest.fn(),
  updateDataset: jest.fn(),
  updateProject: jest.fn(),
  updateProjectDatasetsSpots: jest.fn(),
};
let mockStore;

jest.mock('../network/useServerRequests', () => () => mockServer);
jest.mock('./useAutoSave', () => ({useAutoSaveNow: () => ({autoSaveNow: async () => ({})})}));
jest.mock('./useUploadImages', () => () => ({initializeImageUpload: jest.fn()}));
jest.mock('../../modules/project/useProject', () => () => ({checkValidDateTime: () => {}}));
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

// Spot 1 is the edit that left dataset 12 changed here, so it carries the dataset's timestamp
const makeSpot = (id, timestamp = 5) => ({
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {date: '2026-01-01', id: id, modified_timestamp: timestamp, name: 'Spot ' + id, time: '2026-01-01'},
  type: 'Feature',
});

// Both datasets were last synced at 4 and 5, and dataset 12 has been edited here since, so it has changes to upload
const SYNCED_TIMESTAMPS = {12: 4, 13: 5};

const renderHook = (lastSyncedDatasetTimestamps = SYNCED_TIMESTAMPS) => {
  const store = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
    preloadedState: {
      connections: {...connectionsReducer(undefined, {type: 'init'}), lastSyncedDatasetTimestamps},
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        datasets: {
          12: {id: 12, modified_timestamp: 5, name: 'Dataset', spotIds: [1]},
          13: {id: 13, modified_timestamp: 5, name: 'Second Dataset', spotIds: []},
        },
        project: {description: {project_name: 'Project'}, id: 1, modified_timestamp: 5},
      },
      spot: {...spotReducer(undefined, {type: 'init'}), spots: {1: makeSpot(1)}},
    },
    reducer: propagateModifiedTimestamps(combineReducers({
      connections: connectionsReducer,
      home: homeReducer,
      map: mapReducer,
      project: projectReducer,
      spot: spotReducer,
      user: (state = {encoded_login: 'login'}) => state,
    })),
  });
  mockStore = store;
  let hookApi;
  const Probe = () => {
    hookApi = useUpload();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {getHook: () => hookApi, store};
};

const uploadDataset12 = async (getHook) => {
  await ReactTestRenderer.act(async () => {
    await getHook().uploadDatasetsByIds([12]);
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockServer.addDatasetToProject.mockResolvedValue({});
  mockServer.deleteDataset.mockResolvedValue({});
  mockServer.updateDataset.mockResolvedValue({modified_on_server: true});
  mockServer.deleteDatasetSpot.mockResolvedValue({});
  mockServer.moveSpotToDataset.mockResolvedValue({});
  mockServer.updateProjectDatasetsSpots.mockResolvedValue({});
  mockServer.updateProject.mockResolvedValue({});
  mockServer.getProjectDeletionTypes.mockResolvedValue(['report', 'tag', 'tag_spot', 'spot', 'template', 'dataset']);
  mockServer.recordProjectDeletions.mockResolvedValue({recorded: 1, refused: [], removed: 1, restored: 0});
  serverHas(SYNCED_TIMESTAMPS);
  serverSpotsAre([makeSpot(1, 9)]);
});

// The Spots the server has in a dataset changed there too. By default Spot 1 changed there as well as here.
const serverSpotsAre = (spots) => {
  mockServer.getDatasetSpots.mockResolvedValue({features: spots, type: 'FeatureCollection'});
  mockServer.getDatasetSpotTimestamps.mockResolvedValue({spots: spots.map(
    ({properties: {id, modified_timestamp}}) => ({id: id, modified_timestamp: modified_timestamp}))});
  mockServer.getSomeDatasetSpots.mockImplementation(async (datasetId, spotIds) => (
    {features: spots.filter(spot => spotIds.includes(spot.properties.id)), type: 'FeatureCollection'}));
};

const getPendingIds = store => selectPendingUploadDatasetIds(store.getState());

// The server's datasets, by id → modified_timestamp
const serverHas = timestamps => mockServer.getDatasets.mockResolvedValue({
  datasets: Object.entries(timestamps).map(([id, timestamp]) => ({id: Number(id), modified_timestamp: timestamp})),
});

// Dataset 12 is the one edited here, so changed on the server too it is a conflict; 13 changed there alone is older here
const changedOnServer = (datasetId, timestamps = SYNCED_TIMESTAMPS) => serverHas({...timestamps, [datasetId]: 9});

// The server check, then the deletes it finds, with the ids of the datasets to pull
const checkServer = async (getHook) => {
  let checked;
  await ReactTestRenderer.act(async () => {
    checked = await getHook().classifyServerDatasets();
    checked = {...checked, ...getHook().deleteDatasetsGoneFromServer(checked.serverDatasets)};
  });
  return {...checked, pullIds: checked.toPull.map(dataset => String(dataset.id))};
};

// As a sync does: the server is checked, then the datasets changed here go up, but those in conflict whole
const checkThenUploadDatasets = async (getHook) => {
  const checked = await checkServer(getHook);
  const pushableIds = getPendingIds(mockStore).filter(id => !checked.conflictIds.includes(id));
  await ReactTestRenderer.act(async () => {
    if (pushableIds.length) await getHook().uploadDatasetsByIds(pushableIds);
  });
  return {...checked, uploadedIds: mockServer.updateDataset.mock.calls.map(([dataset]) => dataset.id)};
};

// For the sync's summary: a dataset that went up with none of its Spots changed, as one a merge moved the timestamp of,
// sent nothing the user made, and neither did one the server turned down
describe('the datasets that sent a Spot change', () => {
  const uploadAndGetSpotChangeSentIds = async (getHook) => {
    let sentIds;
    await ReactTestRenderer.act(async () => {
      sentIds = await getHook().uploadDatasetsByIds([12, 13]);
    });
    return sentIds;
  };

  it('are those whose Spots went up', async () => {
    const {getHook} = renderHook();
    expect(await uploadAndGetSpotChangeSentIds(getHook)).toEqual(['12']);
  });

  it('leave out those the server turned down', async () => {
    mockServer.updateDataset.mockResolvedValue({modified_on_server: false});
    const {getHook} = renderHook();
    expect(await uploadAndGetSpotChangeSentIds(getHook)).toEqual([]);
  });

  it('include one that sent only a Spot moved into it', async () => {
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      store.dispatch(movedSpotIdBetweenDatasets({spotIds: [1], toDatasetId: 13}));
    });
    expect(await uploadAndGetSpotChangeSentIds(getHook)).toEqual(expect.arrayContaining(['13']));
  });
});

// Neither copy of the Spot may replace the other until the user chooses which to keep, so it doesn't go up until then,
// though the rest of its dataset does
it('records a Spot changed here and on the server as a conflict for the user to resolve', async () => {
  changedOnServer(12);
  const {getHook, store} = renderHook();
  const {conflictIds, uploadedIds} = await checkThenUploadDatasets(getHook);
  expect(conflictIds).toEqual([]);
  expect(store.getState().connections.conflictedSpots)
    .toEqual([{datasetId: 12, serverSpot: makeSpot(1, 9), spotId: 1}]);
  expect(store.getState().spot.spots[1].properties.modified_timestamp).toBe(5);  // Still this device's copy
  expect(uploadedIds).toContain(12);
  expect(mockServer.updateProjectDatasetsSpots).not.toHaveBeenCalled();
  expect(getRecordedTimestamps(store.getState().project)).toEqual({});  // No record, so judged by the base
});

// For the sync's summary: a merge that found only a Spot in conflict took nothing from the server
it('counts a merge that found only a conflict as bringing in nothing', async () => {
  changedOnServer(12);
  const {getHook} = renderHook();
  const {mergedIds, mergedReceivedIds} = await checkServer(getHook);
  expect(mergedIds).toEqual(['12']);
  expect(mergedReceivedIds).toEqual([]);
});

// The dataset was last synced as Dataset, and Spot 1 has been edited here since
describe('the name of a dataset changed on both sides', () => {
  const syncWith = async ({deviceName = 'Dataset', serverName}) => {
    mockServer.getDatasets.mockResolvedValue({datasets: [
      {id: 12, modified_timestamp: 9, name: serverName}, {id: 13, modified_timestamp: 5, name: 'Second Dataset'}]});
    serverSpotsAre([makeSpot(1, 1)]);
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      store.dispatch(setLastSyncedDatasets([{id: 12, modified_timestamp: SYNCED_TIMESTAMPS[12], name: 'Dataset'}]));
      if (deviceName !== 'Dataset') store.dispatch(updatedDatasetProperties({id: 12, name: deviceName}));
    });
    const checked = await checkThenUploadDatasets(getHook);
    return {...checked, getHook, store};
  };
  const getNames = store => store.getState().connections.conflictedDatasetNames;
  const getSentNames = () => [mockServer.updateDataset.mock.calls.at(-1)[0].name,
    mockServer.updateProjectDatasetsSpots.mock.calls.at(-1)[0].project.datasets[0].name];

  it('is taken from the side that renamed it, with nothing to ask', async () => {
    const renamedThere = await syncWith({serverName: 'East Side'});
    expect(getNames(renamedThere.store)).toEqual([]);
    expect(renamedThere.store.getState().project.datasets[12].name).toBe('East Side');
    expect(renamedThere.mergedReceivedIds).toEqual(['12']);
    const renamedHere = await syncWith({deviceName: 'North Ridge', serverName: 'Dataset'});
    expect(getNames(renamedHere.store)).toEqual([]);
    expect(getSentNames()).toEqual(['North Ridge', 'North Ridge']);
    expect(renamedHere.store.getState().connections.lastSyncedDatasetNames[12]).toBe('North Ridge');
  });

  it('is no conflict when both gave it the same name', async () => {
    const {store} = await syncWith({deviceName: 'East Side', serverName: 'East Side'});
    expect(getNames(store)).toEqual([]);
  });

  // The Spots still go up. This device's name would write over the server's before the user chooses.
  it('is left to the user when each gave it another, the server keeping its own meanwhile', async () => {
    const {conflictIds, getHook, store} = await syncWith({deviceName: 'North Ridge', serverName: 'East Side'});
    expect(conflictIds).toEqual([]);
    expect(getNames(store)).toEqual([{datasetId: 12, serverName: 'East Side'}]);
    expect(store.getState().project.datasets[12].name).toBe('North Ridge');
    expect(getSentNames()).toEqual(['East Side', 'East Side']);
    expect(getPendingIds(store)).toEqual([]);
    // Changed there again, it is still the user's to choose, neither pulled over this device's name nor lost
    mockServer.getDatasets.mockResolvedValue({datasets: [
      {id: 12, modified_timestamp: Date.now() + 1000, name: 'West Side'}, {id: 13, modified_timestamp: 5}]});
    await checkServer(getHook);
    expect(getNames(store)).toEqual([{datasetId: 12, serverName: 'West Side'}]);
    expect(store.getState().project.datasets[12].name).toBe('North Ridge');
  });
});

// Two devices changing different Spots of one dataset is the usual case, and nothing for the user to decide
describe('a dataset changed here and on the server', () => {
  // Spot 1 was edited here (5) and is still on the server as last synced (1); the server added Spot 2 and Spot 3
  // is one it deleted that this device never changed
  const checkMerge = async ({serverDatasetName, serverSpots = [makeSpot(1, 1), makeSpot(2, 9)]} = {}) => {
    mockServer.getDatasets.mockResolvedValue({datasets: [
      {id: 12, modified_timestamp: 9, ...(serverDatasetName && {name: serverDatasetName})},
      {id: 13, modified_timestamp: 5},
    ]});
    serverSpotsAre(serverSpots);
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      store.dispatch(addedSpotsFromServer([makeSpot(3, 2)]));
      store.dispatch(mergedDatasetFromServer({id: 12, modified_timestamp: 5, spotIds: [1, 3]}));
    });
    const checked = await checkThenUploadDatasets(getHook);
    return {...checked, store};
  };

  it('takes the server\'s changes and keeps this device\'s, then uploads only those', async () => {
    const {conflictIds, store, uploadedIds} = await checkMerge();
    expect(conflictIds).toEqual([]);
    const {datasets} = store.getState().project;
    expect(datasets[12].spotIds).toEqual([1, 2]);
    expect(store.getState().spot.spots[2].properties.modified_timestamp).toBe(9);
    expect(uploadedIds).toContain(12);
    const sentSpots = mockServer.updateProjectDatasetsSpots.mock.calls[0][0].project.datasets[0].spots.features;
    expect(sentSpots.map(spot => spot.properties.id)).toEqual([1]);
  });

  // For the sync's summary: it took Spot 2, which the server added, and dropped Spot 3, which the server deleted
  // Its Spots can show images not here yet, and the sync can stop before looking for them
  it('leaves the images of its Spots to be looked for', async () => {
    const {store} = await checkMerge();
    expect(store.getState().connections.isImageDownloadNeeded).toBe(true);
  });

  it('counts as bringing in the server\'s changes', async () => {
    const {mergedReceivedIds} = await checkMerge();
    expect(mergedReceivedIds).toEqual(['12']);
  });

  it('counts as bringing in the server\'s changes when the server only deleted a Spot', async () => {
    const {mergedReceivedIds} = await checkMerge({serverSpots: [makeSpot(1, 1)]});
    expect(mergedReceivedIds).toEqual(['12']);
  });

  // The server only takes a copy newer than its own
  it('gives the merged dataset a timestamp later than the server\'s, as changed since that copy', async () => {
    await checkMerge();
    expect(mockServer.updateDataset.mock.calls.find(([dataset]) => dataset.id === 12)[0].modified_timestamp)
      .toBeGreaterThan(9);
  });

  // The server's copy is the dataset's base once merged, so the Spot's timestamp no longer shows it changed here
  it('records what the server has of a Spot changed here with no record yet, until it is sent', async () => {
    mockServer.updateDataset.mockResolvedValue({modified_on_server: false});  // So the Spot stays unsent
    const {store} = await checkMerge();
    expect(getRecordedTimestamps(store.getState().project)).toEqual({1: 1});
  });

  // Nothing records which side renamed it, so only the name is asked about, and the Spots merge as always
  it('has only its name in conflict when the names differ with no record of the last one', async () => {
    const {conflictIds, store} = await checkMerge({serverDatasetName: 'Renamed there'});
    expect(conflictIds).toEqual([]);
    expect(store.getState().connections.conflictedDatasetNames).toEqual([{datasetId: 12, serverName: 'Renamed there'}]);
    expect(store.getState().project.datasets[12]).toMatchObject({name: 'Dataset', spotIds: [1, 2]});
  });
});

// A dataset can hold thousands of Spots, few of them changed since the last sync
describe('the Spots fetched to merge a dataset', () => {
  // Spot 1 was edited here (5), and Spot 3 is the same on both sides unless the server has another copy
  const SERVER_SPOTS = [makeSpot(1, 1), makeSpot(2, 9), makeSpot(3, 2)];
  const checkFetch = async ({serverSpots = SERVER_SPOTS, setUp} = {}) => {
    changedOnServer(12);
    serverSpotsAre(serverSpots);
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      store.dispatch(addedSpotsFromServer([makeSpot(3, 2)]));
      store.dispatch(mergedDatasetFromServer({id: 12, modified_timestamp: 5, spotIds: [1, 3]}));
      setUp?.(store);
    });
    await checkServer(getHook);
    return store.getState();
  };
  const getSpotIds = state => state.project.datasets[12].spotIds;

  it('are only those whose timestamps differ from the ones here, the rest staying as they are', async () => {
    const state = await checkFetch();
    expect(mockServer.getSomeDatasetSpots.mock.calls).toEqual([[12, [1, 2], 'login']]);
    expect(mockServer.getDatasetSpots).not.toHaveBeenCalled();
    expect(getSpotIds(state)).toEqual([1, 3, 2]);
    expect(state.connections.conflictedSpots).toEqual([]);
  });

  it('are none when the server only deleted a Spot, which is still dropped here', async () => {
    const state = await checkFetch({serverSpots: [makeSpot(1, 5)]});
    expect(mockServer.getSomeDatasetSpots).not.toHaveBeenCalled();
    expect(mockServer.getDatasetSpots).not.toHaveBeenCalled();
    expect(getSpotIds(state)).toEqual([1]);
  });

  it('leave a Spot edited here while they were fetched as changed only here', async () => {
    const state = await checkFetch({setUp: store => mockServer.getSomeDatasetSpots.mockImplementation(async () => {
      store.dispatch(editedSpotProperties({field: 'notes', spotId: 3, value: 'Red'}));
      return {features: SERVER_SPOTS.slice(0, 2)};
    })});
    expect(state.connections.conflictedSpots).toEqual([]);
    expect(state.spot.spots[3].properties.notes).toBe('Red');
    expect(getRecordedTimestamps(state.project)[3]).toBe(2);
  });

  it.each([
    ['a custom server, which may not list timestamps', store => store.dispatch(setDatabaseIsSelected(true))],
    ['a reply with no list', () => mockServer.getDatasetSpotTimestamps.mockResolvedValue({Error: 'Bad'})],
    ['more Spots than one request gives', () => mockServer.getSomeDatasetSpots.mockResolvedValue({Error: 'Too many'})],
    // Taken as deleted on the server, one that didn't come would be dropped here
    ['a Spot asked for that didn\'t come',
      () => mockServer.getSomeDatasetSpots.mockResolvedValue({features: [makeSpot(1, 1)]})],
  ])('are the whole dataset for %s', async (_, setUp) => {
    const state = await checkFetch({setUp});
    expect(mockServer.getDatasetSpots.mock.calls).toEqual([[12, 'login']]);
    expect(getSpotIds(state)).toEqual([1, 3, 2]);
  });
});

// One person using two devices at an outcrop while offline, such as a phone for photos and a tablet for notes
describe('a Spot changed here and on the server', () => {
  const withProperties = (spot, properties) => ({...spot, properties: {...spot.properties, ...properties}});
  const getSentSpot = () => mockServer.updateProjectDatasetsSpots.mock.calls[0][0].project.datasets[0].spots.features[0];

  // Spot 1 was synced at 5, then given two images here
  const editThenSync = async (serverSpot) => {
    changedOnServer(12, {12: 5, 13: 5});
    serverSpotsAre([serverSpot]);
    const {getHook, store} = renderHook({12: 5, 13: 5});
    ReactTestRenderer.act(() => {
      store.dispatch(editedSpotProperties({field: 'images', spotId: 1, value: [{id: 101}, {id: 102}]}));
    });
    const checked = await checkThenUploadDatasets(getHook);
    return {...checked, getHook, store};
  };

  it('is merged and sent when each side changed something else, with no conflict', async () => {
    const {mergedReceivedIds, mergedSpotNames, store} = await editThenSync(
      withProperties(makeSpot(1, 9), {images: [{id: '103'}], notes: 'Red'}));
    expect(store.getState().connections.conflictedSpots).toEqual([]);
    const {images, modified_timestamp, notes} = getSentSpot().properties;
    expect(images.map(({id}) => String(id))).toEqual(['101', '102', '103']);
    expect(notes).toBe('Red');
    expect(modified_timestamp).toBeGreaterThan(9);
    expect(store.getState().spot.spots[1]).toEqual(getSentSpot());
    expect(mergedReceivedIds).toEqual(['12']);
    expect(mergedSpotNames).toEqual(['Spot 1']);
    expect(getRecordedCopies(store.getState().project)).toEqual({});
    expect(getPendingIds(store)).toEqual([]);
  });

  // A device whose clock is behind would otherwise send a copy the server turns down as older
  it('is sent later than the server\'s copy, whatever this device\'s clock says', async () => {
    const future = Date.now() + 1000000;
    const {store} = await editThenSync(withProperties(makeSpot(1, future), {notes: 'Red'}));
    expect(getSentSpot().properties.modified_timestamp).toBe(future + 1);
    expect(store.getState().project.datasets[12].modified_timestamp).toBeGreaterThanOrEqual(future + 1);
  });

  // Otherwise its Spots older than the other device's are turned down without a word, and pass for saved
  it('is left for the next sync when another device syncs between the check and the upload', async () => {
    changedOnServer(12, {12: 5, 13: 5});
    serverSpotsAre([withProperties(makeSpot(1, 9), {notes: 'Red'})]);
    const {getHook, store} = renderHook({12: 5, 13: 5});
    ReactTestRenderer.act(() => {
      store.dispatch(editedSpotProperties({field: 'name', spotId: 1, value: 'Renamed'}));
    });
    await checkServer(getHook);
    serverHas({12: 20, 13: 5});
    await uploadDataset12(getHook);
    expect(mockServer.updateDataset).not.toHaveBeenCalled();
    expect(mockServer.updateProjectDatasetsSpots).not.toHaveBeenCalled();
    expect(getPendingIds(store)).toEqual(['12']);
    expect(getRecordedTimestamps(store.getState().project)).toEqual({1: 9});
  });

  // Spot 2, mapped on image 101, was deleted with it, as the app asks
  it.each([['here', true], ['on the server', false]])(
    'has no conflict over an image deleted %s with the Spots mapped on it', async (_, isDeletedHere) => {
      const parent = withProperties(makeSpot(1), {images: [{id: 101}]});
      const mappedSpot = withProperties(makeSpot(2), {image_basemap: 101});
      const {getHook, store} = renderHook({12: 5, 13: 5});
      ReactTestRenderer.act(() => {
        store.dispatch(addedSpotsFromServer([parent, mappedSpot]));
        store.dispatch(mergedDatasetFromServer({id: 12, modified_timestamp: 5, spotIds: [1, 2]}));
        if (isDeletedHere) store.dispatch(deletedSpot(2));
        store.dispatch(editedSpotProperties(
          isDeletedHere ? {field: 'images', spotId: 1, value: []} : {field: 'notes', spotId: 1, value: 'Red'}));
      });
      changedOnServer(12, {12: 5, 13: 5});
      serverSpotsAre(isDeletedHere ? [withProperties(parent, {modified_timestamp: 9, notes: 'Red'}), mappedSpot]
        : [withProperties(makeSpot(1, 9), {})]);
      await checkServer(getHook);
      expect(store.getState().connections.conflictedSpots).toEqual([]);
      expect(store.getState().spot.spots[1].properties).toMatchObject({notes: 'Red'});
      expect(store.getState().spot.spots[1].properties.images).toBeUndefined();
    });

  it('has nothing to send when the server already has the same changes', async () => {
    const {mergedSpotNames, store} = await editThenSync(withProperties(makeSpot(1, 9), {images: [{id: 101}, {id: 102}]}));
    expect(mockServer.updateProjectDatasetsSpots).not.toHaveBeenCalled();
    expect(mergedSpotNames).toEqual([]);
    expect(store.getState().spot.spots[1].properties.modified_timestamp).toBe(9);
    expect(getRecordedTimestamps(store.getState().project)).toEqual({});
  });

  it('waits for the user, unchanged, when both changed the same feature', async () => {
    const serverSpot = withProperties(makeSpot(1, 9), {images: [{id: 101, title: 'There'}], notes: 'Red'});
    const {store} = await editThenSync(serverSpot);
    expect(store.getState().connections.conflictedSpots).toEqual([{datasetId: 12, serverSpot: serverSpot, spotId: 1}]);
    expect(store.getState().spot.spots[1].properties.notes).toBeUndefined();
    expect(mockServer.updateProjectDatasetsSpots).not.toHaveBeenCalled();
    // Still what a later choice goes by
    expect(store.getState().project.expectedServerCopies.spots[1].spot).toEqual(makeSpot(1));
  });

  // The next sync merges against what the server was last merged from, not the first copy
  it('is merged again when the server changes it once more before it is sent', async () => {
    mockServer.updateDataset.mockResolvedValue({modified_on_server: false});  // So the merged Spot stays unsent
    const {getHook, store} = await editThenSync(withProperties(makeSpot(1, 9), {notes: 'Red'}));
    mockServer.updateDataset.mockResolvedValue({modified_on_server: true});
    serverHas({12: 20, 13: 5});
    serverSpotsAre([withProperties(makeSpot(1, 20), {notes: 'Gray'})]);
    await checkThenUploadDatasets(getHook);
    expect(store.getState().connections.conflictedSpots).toEqual([]);
    expect(getSentSpot().properties).toMatchObject({images: [{id: 101}, {id: 102}], notes: 'Gray'});
  });
});

// Edited here and deleted on the server, then deleted here too before the user chose
it.each([['changes', true], ['stays as it was', false]])(
  'lets a delete go up for a Spot in conflict once deleted on both sides, when the server %s', async (_, isChanged) => {
  changedOnServer(12);
  serverSpotsAre([]);
  const {getHook, store} = renderHook();
  await checkThenUploadDatasets(getHook);
  expect(store.getState().connections.conflictedSpots).toEqual([{datasetId: 12, serverSpot: null, spotId: 1}]);
  store.dispatch(deletedSpot(1));
  const {lastSyncedDatasetTimestamps} = store.getState().connections;
  serverHas({...lastSyncedDatasetTimestamps, ...(isChanged && {12: lastSyncedDatasetTimestamps[12] + 10})});
  await checkThenUploadDatasets(getHook);
  expect(selectConflictedSpots(store.getState())).toEqual([]);
  expect(store.getState().project.deletedSpotsToUpload).toEqual([]);  // No longer held back by the conflict
  expect(getPendingIds(store)).toEqual([]);
});

// The upload of the rest of its dataset left it older than the dataset, but the user still hasn't chosen
it('keeps a Spot in conflict when the server changes it again', async () => {
  changedOnServer(12);
  const {getHook, store} = renderHook();
  await checkThenUploadDatasets(getHook);
  serverHas({...SYNCED_TIMESTAMPS, 12: 20});
  serverSpotsAre([makeSpot(1, 15)]);
  await checkThenUploadDatasets(getHook);
  expect(store.getState().connections.conflictedSpots)
    .toEqual([{datasetId: 12, serverSpot: makeSpot(1, 15), spotId: 1}]);
  expect(store.getState().spot.spots[1].properties.modified_timestamp).toBe(5);
});

// The server deletes a dataset only when asked to, so a dataset deleted here would otherwise come back with the next
// change there
describe('a dataset deleted here', () => {
  const checkThenSendDeletes = async (getHook) => {
    await ReactTestRenderer.act(async () => {
      const {deleteIdsToSend} = await getHook().classifyServerDatasets();
      await getHook().uploadDatasetDeletes(deleteIdsToSend);
    });
  };

  // Recorded with when it was deleted here, however long before the sync that was
  it('is deleted on the server, and not brought back down', async () => {
    const {getHook, store} = renderHook();
    store.dispatch(deletedDataset(13));
    const [{deletedTimestamp}] = store.getState().project.deletedDatasetsToUpload;
    await checkThenSendDeletes(getHook);
    expect(mockServer.deleteDataset.mock.calls).toEqual([[13]]);
    expect(store.getState().project.deletedDatasetsToUpload).toEqual([]);
    expect(store.getState().project.datasets[13]).toBeUndefined();
    // The delete itself records nothing, so an older copy sent later would bring the dataset back
    expect(store.getState().project.deletionsToUpload).toEqual(
      [{deleted_at: deletedTimestamp, id: 13, type: 'dataset'}]);
  });

  // As when another device added Spots to it while this one was offline
  it('waits for the user when it changed on the server since, neither deleted there nor brought back', async () => {
    changedOnServer(13);
    const {getHook, store} = renderHook();
    store.dispatch(deletedDataset(13));
    await checkThenSendDeletes(getHook);
    expect(mockServer.deleteDataset).not.toHaveBeenCalled();
    const {connections, project} = store.getState();
    expect(connections.conflictedDatasetDeletes).toEqual([{id: 13, modified_timestamp: 9}]);
    expect(project.datasets[13]).toBeUndefined();
    expect(project.deletedDatasetsToUpload.map(({datasetId}) => datasetId)).toEqual([13]);
  });

  // Still in the deleted dataset on the server, the Spot would be deleted there with it, and its image files too
  it('waits while a Spot moved out of it is still to be moved on the server', async () => {
    const {getHook, store} = renderHook();
    store.dispatch(movedSpotIdBetweenDatasets({spotIds: [1], toDatasetId: 13}));
    store.dispatch(deletedDataset(12));
    await ReactTestRenderer.act(async () => {
      const {deleteIdsToSend} = await getHook().classifyServerDatasets();
      changedOnServer(13);  // So the dataset the Spot went to doesn't go up with this sync
      await getHook().uploadDatasetsByIds([13]);
      await getHook().uploadDatasetDeletes(deleteIdsToSend);
    });
    expect(mockServer.moveSpotToDataset).not.toHaveBeenCalled();
    expect(mockServer.deleteDataset).not.toHaveBeenCalled();
    expect(store.getState().project.deletedDatasetsToUpload.map(({datasetId}) => datasetId)).toEqual([12]);
  });

  // The move changes the timestamp of the dataset left there, which mustn't pass for a change by someone else
  it('isn\'t asked about after a sync that ended once a Spot had moved out of it', async () => {
    const {getHook, store} = renderHook();
    store.dispatch(movedSpotIdBetweenDatasets({spotIds: [1], toDatasetId: 13}));
    store.dispatch(deletedDataset(12));
    await ReactTestRenderer.act(async () => {
      const {deleteIdsToSend} = await getHook().classifyServerDatasets();
      await getHook().uploadDatasetsByIds([13], {deleteIdsToSend});
    });
    serverHas({12: 5, 13: store.getState().connections.lastSyncedDatasetTimestamps[13]});  // Spot 1's own timestamp
    const {deleteIdsToSend} = await checkServer(getHook);
    expect(deleteIdsToSend).toEqual([12]);
    expect(store.getState().connections.conflictedDatasetDeletes).toEqual([]);
  });

  // It doesn't say whether the server still has the dataset
  it('waits when the server\'s reply is empty', async () => {
    mockServer.getDatasets.mockResolvedValue('');
    const {getHook, store} = renderHook();
    store.dispatch(deletedDataset(13));
    await checkThenSendDeletes(getHook);
    const {deletedDatasetsToUpload, deletionsToUpload} = store.getState().project;
    expect(deletedDatasetsToUpload.map(({datasetId}) => datasetId)).toEqual([13]);
    expect(deletionsToUpload).toEqual([]);
  });

  it('is sent by the next sync when it was deleted after the server was checked', async () => {
    const {getHook, store} = renderHook();
    await ReactTestRenderer.act(async () => {
      const {deleteIdsToSend} = await getHook().classifyServerDatasets();
      store.dispatch(deletedDataset(13));
      await getHook().uploadDatasetDeletes(deleteIdsToSend);
    });
    expect(mockServer.deleteDataset).not.toHaveBeenCalled();
    await checkThenSendDeletes(getHook);
    expect(mockServer.deleteDataset).toHaveBeenCalledTimes(1);
  });

  // Never uploaded, deleted there too, or deleted by a sync that never got the server's answer
  it('asks nothing of the server when the server doesn\'t have it', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderHook();
    store.dispatch(deletedDataset(13));
    await checkThenSendDeletes(getHook);
    expect(mockServer.deleteDataset).not.toHaveBeenCalled();
    expect(store.getState().project.deletedDatasetsToUpload).toEqual([]);
  });

  it('keeps the delete to send again when the server can\'t be reached', async () => {
    mockServer.deleteDataset.mockRejectedValue('Network request failed');
    const {getHook, store} = renderHook();
    store.dispatch(deletedDataset(13));
    await ReactTestRenderer.act(async () => {
      const {deleteIdsToSend} = await getHook().classifyServerDatasets();
      await expect(getHook().uploadDatasetDeletes(deleteIdsToSend)).rejects.toBeDefined();
    });
    expect(store.getState().project.deletedDatasetsToUpload.map(({datasetId}) => datasetId)).toEqual([13]);
  });
});

// A project not yet uploaded, or deleted there since, is one the server doesn't have, and a sync is what puts it there
it('says when the server does not have the project, with nothing changed there', async () => {
  mockServer.getDatasets.mockRejectedValue('Project not found');
  const {getHook} = renderHook();
  const {conflictIds, isProjectOnServer, pullIds} = await checkServer(getHook);
  expect(isProjectOnServer).toBe(false);
  expect(conflictIds).toEqual([]);
  expect(pullIds).toEqual([]);
});

// A 204 reaches here as an empty string. Only the server saying so counts, or a project still there would look deleted.
it('counts the project as on the server when the reply is empty, with none of its datasets gone', async () => {
  mockServer.getDatasets.mockResolvedValue('');
  const {getHook, store} = renderHook();
  const {conflictIds, isProjectOnServer} = await checkServer(getHook);
  expect(isProjectOnServer).toBe(true);
  expect(conflictIds).toEqual([]);
  expect(Object.keys(store.getState().project.datasets)).toEqual(['12', '13']);
});

describe('the server\'s datasets', () => {
  const getServerDatasets = async () => {
    const {getHook} = renderHook();
    let datasets;
    await ReactTestRenderer.act(async () => {
      datasets = await getHook().getServerDatasets(1, 'login');
    });
    return datasets;
  };

  // An empty reply says nothing of what the server has, so it isn't read as a project with no datasets
  it('are what the server lists for the project, and undefined for an empty reply', async () => {
    serverHas({12: 4});
    expect(await getServerDatasets()).toEqual([{id: 12, modified_timestamp: 4}]);
    mockServer.getDatasets.mockResolvedValue('');
    expect(await getServerDatasets()).toBeUndefined();
  });

  it('are null for a project the server does not have', async () => {
    mockServer.getDatasets.mockRejectedValue('Project not found');
    expect(await getServerDatasets()).toBeNull();
  });

  // Unreachable is not the same as gone, or a sync offline would think the project deleted
  it('fail for any other failure', async () => {
    mockServer.getDatasets.mockRejectedValue(Error('Network request failed'));
    await expect(getServerDatasets()).rejects.toThrow('Network request failed');
  });
});

// Opened from a save, its dataset matches what was synced, so the sample's Spot looks unchanged. The sync says which
// samples to send, as ids held as strings.
it('sends a sample the sync says isn\'t on strabospot.org yet', async () => {
  serverHas({12: 5, 13: 5});
  const {getHook, store} = renderHook({12: 5, 13: 5});
  store.dispatch(addedSampleSpotIdToUpload(1));
  await ReactTestRenderer.act(async () => {
    await getHook().uploadDatasetsByIds([12], {sampleSpotIds: new Set(['1'])});
  });
  const sentSpots = mockServer.updateProjectDatasetsSpots.mock.calls[0][0].project.datasets[0].spots.features;
  expect(sentSpots.map(spot => spot.properties.id)).toEqual([1]);
  expect(store.getState().project.sampleSpotIdsToUpload).toEqual([]);
});

// Edited here and deleted there: neither copy may replace the other until the user chooses, so it is not re-created
describe('a dataset edited here and deleted on the server', () => {
  // The server has only dataset 13, and dataset 12 has been edited here
  const checkWithout12 = async (isSyncedBefore) => {
    mockServer.getDatasets.mockResolvedValue({datasets: [{id: 13, modified_timestamp: 5}]});
    const {getHook} = renderHook(isSyncedBefore ? SYNCED_TIMESTAMPS : {13: 5});
    return checkThenUploadDatasets(getHook);
  };

  it('is a conflict when it was synced before', async () => {
    const {conflictIds, uploadedIds} = await checkWithout12(true);
    expect(conflictIds).toEqual(['12']);
    expect(uploadedIds).toEqual([]);
  });

  // Never synced, so not deleted there but not yet uploaded
  it('is uploaded when it never was synced', async () => {
    const {conflictIds, uploadedIds} = await checkWithout12(false);
    expect(conflictIds).toEqual([]);
    expect(uploadedIds).toEqual([12]);
  });
});

// Deleted on another device, or left out of a version restored on the website, while nothing changed it here: deleted
// here too, as an unchanged Spot deleted there is. Edited here, it is a conflict (above).
describe('a dataset unchanged here and deleted on the server', () => {
  // Dataset 13 holds Spot 2, and sample 3 taken at Spot 1, which is in dataset 12
  const renderWithSpots = () => {
    const rendered = renderHook();
    const parentSpot = makeSpot(1);
    parentSpot.properties.samples = [{id: 3}];
    const sampleSpot = makeSpot(3);
    sampleSpot.properties.isSample = true;
    ReactTestRenderer.act(() => {
      rendered.store.dispatch(addedSpotsFromServer([parentSpot, makeSpot(2), sampleSpot]));
      rendered.store.dispatch(addedDatasetFromServer(
        {id: 13, modified_timestamp: 5, name: 'Second Dataset', spotIds: [2, 3]}));
    });
    return rendered;
  };

  const checkThenSendDeletes = async (getHook) => {
    const checked = await checkThenUploadDatasets(getHook);
    await ReactTestRenderer.act(async () => {
      await getHook().uploadDatasetDeletes(checked.deleteIdsToSend);
    });
    return checked;
  };

  // The server no longer has it, so no delete goes up for it or its Spots
  it('is deleted here with its Spots when it was synced before', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderWithSpots();
    const {conflictIds, deletedDatasetNames} = await checkThenSendDeletes(getHook);
    const {project, spot} = store.getState();
    expect(conflictIds).toEqual([]);
    expect(deletedDatasetNames).toEqual(['Second Dataset']);  // For the sync's summary
    expect(project.datasets[13]).toBeUndefined();
    expect(spot.spots[2]).toBeUndefined();
    expect(project.deletedDatasetsToUpload).toEqual([]);
    expect(project.deletedSpotsToUpload).toEqual([]);
    expect(mockServer.deleteDataset).not.toHaveBeenCalled();
  });

  it('stays when it was edited while the project was merging', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderWithSpots();
    await ReactTestRenderer.act(async () => {
      const {serverDatasets} = await getHook().classifyServerDatasets();
      store.dispatch(editedSpotProperties({field: 'notes', spotId: 2, value: 'Just now'}));
      expect(getHook().deleteDatasetsGoneFromServer(serverDatasets).deletedDatasetNames).toEqual([]);
    });
    expect(store.getState().project.datasets[13]).toBeDefined();
  });

  // So no sample is left without a parent, as when the user deletes a dataset
  it('first moves a sample taken at a Spot in another dataset to that dataset', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderWithSpots();
    await checkServer(getHook);
    const {project, spot} = store.getState();
    expect(spot.spots[3]).toBeDefined();
    expect(project.datasets[12].spotIds).toContain(3);
    expect(project.movedSpotsToUpload).toEqual([{datasetId: 12, fromDatasetId: 13, spotId: 3}]);
  });

  // The user deletes it through the dataset's own delete, which says what read only stops
  it('is a conflict while anything in the project is read only', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderWithSpots();
    ReactTestRenderer.act(() => {
      store.dispatch(setReadOnlyDatasetsIds(12));
    });
    const {conflictIds} = await checkServer(getHook);
    expect(conflictIds).toEqual(['13']);
    expect(store.getState().project.datasets[13]).toBeDefined();
  });

  // Left by an old bug: Spot 2's sample 4 is filed in dataset 12, which the server still has, so deleting dataset 13
  // would delete it too
  it('is a conflict when deleting it would delete a sample filed in another dataset', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderWithSpots();
    const spotWithSample = makeSpot(2);
    spotWithSample.properties.samples = [{id: 4}];
    const sampleSpot = makeSpot(4);
    sampleSpot.properties.isSample = true;
    ReactTestRenderer.act(() => {
      store.dispatch(addedSpotsFromServer([spotWithSample, sampleSpot]));
      store.dispatch(addedDatasetFromServer({...store.getState().project.datasets[12], spotIds: [1, 4]}));
    });
    const {conflictIds} = await checkServer(getHook);
    expect(conflictIds).toEqual(['13']);
    expect(store.getState().spot.spots[4]).toBeDefined();
  });

  // Left by an old bug too: Spot 2 is in dataset 12 as well, so deleting dataset 13 would take it from there
  it('is a conflict when another dataset holds one of its Spots too', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderWithSpots();
    ReactTestRenderer.act(() => {
      store.dispatch(addedDatasetFromServer({...store.getState().project.datasets[12], spotIds: [1, 2]}));
    });
    const {conflictIds} = await checkServer(getHook);
    expect(conflictIds).toEqual(['13']);
    expect(store.getState().spot.spots[2]).toBeDefined();
  });

  // Never synced, so not deleted there but not yet uploaded
  it('is neither a conflict nor deleted when it never was synced', async () => {
    serverHas({12: 4});
    const {getHook, store} = renderHook({12: 4});
    const {conflictIds} = await checkServer(getHook);
    expect(conflictIds).toEqual([]);
    expect(store.getState().project.datasets[13]).toBeDefined();
  });
});

// A save keeps no base, so a dataset opened from the device can't be told apart from a change made on the server
describe('a dataset opened from the device and not yet checked', () => {
  // Both datasets were opened as the device had them, at 5, and the server has them so unless a test changes one
  const OPENED_TIMESTAMPS = {12: 5, 13: 5};
  beforeEach(() => serverHas(OPENED_TIMESTAMPS));

  // Checked only, as an upload records a base of its own
  const checkOpened = async (changeBeforeCheck = () => {}) => {
    const {getHook, store} = renderHook();
    store.dispatch(openedProjectFromDevice(OPENED_TIMESTAMPS));
    changeBeforeCheck(store);
    const checked = await checkServer(getHook);
    return {...checked, getHook, store};
  };

  // Pulling it would silently replace the copy just opened, which may be the one the user means to keep. Nothing tells
  // which side changed a Spot, so each that differs is the user's to choose, one by one.
  it('makes each Spot that differs from the server\'s copy a conflict of its own, pulling none', async () => {
    changedOnServer(13, OPENED_TIMESTAMPS);
    serverSpotsAre([makeSpot(2, 9)]);  // Only there: made there, or deleted here before the save
    const {conflictIds, pullIds, store} = await checkOpened();
    expect(conflictIds).toEqual([]);
    expect(pullIds).toEqual([]);
    expect(store.getState().connections.conflictedSpots.map(({datasetId, spotId}) => [datasetId, spotId]))
      .toEqual([[13, 2]]);
    expect(store.getState().spot.spots[2]).toBeUndefined();
    expect(store.getState().connections.uncheckedDatasetTimestamps).toEqual({});
  });

  it('takes the server copy as its base when it is still the one opened', async () => {
    const {conflictIds, store} = await checkOpened();
    expect(conflictIds).toEqual([]);
    expect(store.getState().connections.lastSyncedDatasetTimestamps).toEqual({12: 5, 13: 5});
    expect(store.getState().connections.uncheckedDatasetTimestamps).toEqual({});
  });

  // With no last sync to go by, nothing tells which side renamed it
  it('has its name in conflict when the server has another', async () => {
    mockServer.getDatasets.mockResolvedValue({datasets: [
      {id: 12, modified_timestamp: 5}, {id: 13, modified_timestamp: 9, name: 'Renamed there'}]});
    serverSpotsAre([]);
    const {conflictIds, store} = await checkOpened();
    expect(conflictIds).toEqual([]);
    expect(store.getState().connections.conflictedDatasetNames).toEqual([{datasetId: 13, serverName: 'Renamed there'}]);
    expect(store.getState().connections.uncheckedDatasetTimestamps).toEqual({});
  });

  // With no copy here to keep, it isn't one in conflict whole. Its delete is, as the server's copy isn't the one opened.
  it('is not brought back down once deleted here', async () => {
    changedOnServer(13, OPENED_TIMESTAMPS);
    const {conflictIds, pullIds, store} = await checkOpened(openedStore => openedStore.dispatch(deletedDataset(13)));
    expect(conflictIds).toEqual([]);
    expect(pullIds).toEqual([]);
    expect(store.getState().project.deletedDatasetsToUpload.map(({datasetId}) => datasetId)).toEqual([13]);
  });

  // The save's record says Spot 1 changed here since the server had it at 3. The dataset's own timestamp can still be
  // the server's, as when the Spot was left in conflict while other Spots in the dataset synced, so that alone says
  // nothing of its Spots.
  describe('with Spots the save records as changed here', () => {
    const checkOpenedWithRecord = () => checkOpened(openedStore => openedStore.dispatch(
      addedProjectStateFromDevice({expectedServerCopies: makeServerCopies({1: 3})})));

    it('is a Spot conflict when the server changed the Spot too', async () => {
      const {store} = await checkOpenedWithRecord();  // The server has Spot 1 at 9
      expect(store.getState().connections.conflictedSpots.map(conflict => conflict.spotId)).toEqual([1]);
      expect(store.getState().spot.spots[1].properties.modified_timestamp).toBe(5);
    });

    it('keeps this device\'s copy to upload when the server still has the one recorded', async () => {
      serverSpotsAre([makeSpot(1, 3)]);
      const {store} = await checkOpenedWithRecord();
      expect(store.getState().connections.conflictedSpots).toEqual([]);
      expect(store.getState().spot.spots[1].properties.modified_timestamp).toBe(5);
      expect(getPendingIds(store)).toEqual(['12']);
    });

    // Only those datasets need their Spots fetched: a project can hold thousands
    it('fetches no Spots for a dataset with none recorded', async () => {
      await checkOpenedWithRecord();
      expect(mockServer.getDatasetSpotTimestamps.mock.calls.map(call => call[0])).toEqual([12]);
      expect(mockServer.getDatasetSpots).not.toHaveBeenCalled();
    });
  });
});

// Builds before auto sync kept no bases, so after updating, the server's copy can't be told apart from a change there
it('checks a dataset with no base the way it does one opened from the device', async () => {
  const {getHook, store} = renderHook({});
  const checked = await checkServer(getHook);
  // The server has dataset 12 at 4, so another copy than the one here, and Spot 1 in it differs
  expect(checked.conflictIds).toEqual([]);
  expect(checked.pullIds).toEqual([]);
  expect(store.getState().connections.conflictedSpots.map(conflict => conflict.spotId)).toEqual([1]);
  expect(store.getState().connections.lastSyncedDatasetTimestamps).toEqual({12: 4, 13: 5});
});

// The device's copy is the older one, so it has nothing to send; the next sync brings the server's down
it('leaves a dataset changed only on the server for the next sync', async () => {
  changedOnServer(13);
  const {getHook} = renderHook();
  const {uploadedIds} = await checkThenUploadDatasets(getHook);
  expect(uploadedIds).toEqual([12]);
});

// Dataset 12 was deleted on the server after changing here
it('sends the device copy with a newer timestamp when keeping it over a conflict', async () => {
  serverHas({13: 5});
  const {getHook, store} = renderHook();
  store.dispatch(setConflictedDatasetIds(['12']));
  await ReactTestRenderer.act(async () => {
    await getHook().uploadDatasetAgain(12);
  });
  const sentDataset = mockServer.updateDataset.mock.calls.at(-1)[0];
  expect(sentDataset.id).toBe(12);
  expect(sentDataset.modified_timestamp).toBeGreaterThan(5);
  expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
  expect(getPendingIds(store)).toEqual([]);
});

describe('keeping this device\'s copy over a conflict', () => {
  const keepDevice = async (store, getHook) => {
    store.dispatch(setConflictedDatasetIds(['12']));
    await ReactTestRenderer.act(async () => {
      await getHook().uploadDatasetAgain(12);
    });
  };
  const getSentSpotIds = () => mockServer.updateProjectDatasetsSpots.mock.calls.at(-1)[0].project.datasets[0].spots
    .features.map(spot => spot.properties.id);

  // Neither side is thrown away, as the next sync merges the two
  it('sends nothing when the dataset has been put back on the server, settling the conflict', async () => {
    const {getHook, store} = renderHook();
    await keepDevice(store, getHook);
    expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
    expect(mockServer.updateDataset).not.toHaveBeenCalled();
    expect(getPendingIds(store)).toEqual(['12']);
    expect(isManualSyncRunning()).toBe(false);
  });

  // Only the Spots changed here would leave the server with part of the dataset
  it('sends every Spot when putting back a dataset deleted on the server', async () => {
    mockServer.getDatasets.mockResolvedValue({datasets: [{id: 13, modified_timestamp: 5}]});
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      store.dispatch(addedSpotsFromServer([makeSpot(3, 2)]));
      store.dispatch(mergedDatasetFromServer({id: 12, modified_timestamp: 5, spotIds: [1, 3]}));
    });
    await keepDevice(store, getHook);
    expect(mockServer.getDatasetSpots).not.toHaveBeenCalled();
    expect(mockServer.getDatasetSpotTimestamps).not.toHaveBeenCalled();
    expect(getSentSpotIds()).toEqual([1, 3]);
  });

  // Or it would refuse the copy when this device's clock is behind the one that deleted it
  it('has the server forget the delete before the dataset goes up', async () => {
    serverHas({13: 5});
    const {getHook, store} = renderHook();
    await keepDevice(store, getHook);
    expect(mockServer.recordProjectDeletions.mock.calls[0][1].restored).toEqual([{id: 12, type: 'dataset'}]);
    expect(mockServer.recordProjectDeletions.mock.invocationCallOrder[0])
      .toBeLessThan(mockServer.updateDataset.mock.invocationCallOrder[0]);
  });
});

describe('checking whether a dataset in conflict is back on the server', () => {
  const checkIfBack = async () => {
    const {getHook, store} = renderHook();
    store.dispatch(setConflictedDatasetIds(['12']));
    const datasetBefore = store.getState().project.datasets[12];
    let isSettled;
    await ReactTestRenderer.act(async () => {
      isSettled = await getHook().settleIfBackOnServer(12);
    });
    expect(store.getState().project.datasets[12]).toBe(datasetBefore);
    return {conflictedIds: store.getState().connections.conflictedDatasetIds, isSettled};
  };

  it.each([
    ['the dataset', () => serverHas({13: 5})],
    ['the whole project', () => mockServer.getDatasets.mockRejectedValue('Project not found')],
  ])('leaves the conflict when the server no longer has %s', async (_, setServer) => {
    setServer();
    expect(await checkIfBack()).toEqual({conflictedIds: ['12'], isSettled: false});
  });

  // Neither side is thrown away, as the next sync merges the two
  it('settles the conflict when the dataset has been put back there', async () => {
    expect(await checkIfBack()).toEqual({conflictedIds: [], isSettled: true});
  });
});

// The server can still hold the newer copy, e.g. when this device's clock is behind, and then nothing was resolved
it('leaves the conflict when the server turns down the device copy kept over it', async () => {
  serverHas({13: 5});
  mockServer.updateDataset.mockResolvedValue({modified_on_server: false});
  const {getHook, store} = renderHook();
  store.dispatch(setConflictedDatasetIds(['12']));
  await ReactTestRenderer.act(async () => {
    await expect(getHook().uploadDatasetAgain(12)).rejects.toThrow('The server still has a newer copy of Dataset');
  });
  expect(store.getState().connections.conflictedDatasetIds.map(String)).toEqual(['12']);
  expect(isManualSyncRunning()).toBe(false);
});

// Saved from elsewhere since the sync checked it, as when another device synced meanwhile: the next sync merges it
it('leaves a dataset the server turned down to go up with the next sync, not as a conflict', async () => {
  mockServer.updateDataset.mockResolvedValue({modified_on_server: false});
  const {getHook, store} = renderHook();
  await uploadDataset12(getHook);
  expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
  expect(getPendingIds(store)).toEqual(['12']);
});

// As one in an old save opened from the device, which has no sync to tell that it was deleted
it('leaves a dataset the server refuses as deleted to the user, not sending it again', async () => {
  serverHas({13: 5});
  mockServer.updateDataset.mockResolvedValue({modified_on_server: false,
    refused: [{code: 'deleted', id: 12, modified_timestamp: null, type: 'dataset'}]});
  const {getHook, store} = renderHook({13: 5});
  await checkThenUploadDatasets(getHook);
  expect(store.getState().connections.conflictedDatasetIds).toEqual(['12']);
  const {conflictIds, uploadedIds} = await checkThenUploadDatasets(getHook);
  expect(conflictIds).toEqual(['12']);
  expect(uploadedIds).toEqual([12]);  // Only by the first
  expect(mockServer.updateProjectDatasetsSpots).not.toHaveBeenCalled();
  expect(store.getState().project.datasets[12]).toBeDefined();
});

it('has nothing left to upload of a dataset once uploaded', async () => {
  const {getHook, store} = renderHook();
  await uploadDataset12(getHook);
  expect(getPendingIds(store)).toEqual([]);
  expect(store.getState().connections.lastSyncedDatasetTimestamps[12]).toBe(5);
});

// The upload sent the copy from before the edit, so the edit still has to go up
it('still has changes to upload of a dataset edited while it was uploading', async () => {
  const {getHook, store} = renderHook();
  mockServer.updateProjectDatasetsSpots.mockImplementation(async () => {
    store.dispatch(editedSpotProperties({field: 'notes', spotId: 1, value: 'Edited mid-upload'}));
    return {};
  });
  await uploadDataset12(getHook);
  expect(getPendingIds(store)).toEqual(['12']);
  expect(store.getState().connections.lastSyncedDatasetTimestamps[12]).toBe(5);
});

// The server can't take two uploads of the same datasets at once
it('refuses a manual sync while auto sync is running', () => {
  const {getHook, store} = renderHook();
  store.dispatch(setAutoSyncing(true));
  expect(getHook().startManualSync()).toMatch('A sync with the server is running');
  expect(isManualSyncRunning()).toBe(false);
});

// Saved after the merge, an edit started while the sync ran would go over what it brought in
describe('with an edit started while the server answers', () => {
  const classifyWithEdit = async (mockFn, reply, lastSyncedDatasetTimestamps) => {
    const {getHook, store} = renderHook(lastSyncedDatasetTimestamps);
    mockFn.mockImplementation(async () => {
      store.dispatch(setUnsavedEdit({id: 'page', isUnsaved: true}));
      return reply;
    });
    const before = store.getState();
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getHook().classifyServerDatasets();
      if (!result.isHeld) result = getHook().deleteDatasetsGoneFromServer(result.serverDatasets);
    });
    return {after: store.getState(), before, result};
  };

  it('merges no dataset, stopping there', async () => {
    serverHas({12: 9, 13: 5});
    const {after, before, result} = await classifyWithEdit(mockServer.getSomeDatasetSpots, {features: [makeSpot(1, 9)]});
    expect(result.isHeld).toBe(true);
    expect(after.spot.spots).toEqual(before.spot.spots);
    expect(after.project.datasets).toEqual(before.project.datasets);
    expect(after.connections.lastSyncedDatasetTimestamps).toEqual(before.connections.lastSyncedDatasetTimestamps);
  });

  it('deletes no dataset gone from the server', async () => {
    const {after, result} = await classifyWithEdit(mockServer.getDatasets, {datasets: [{id: 12, modified_timestamp: 4}]});
    expect(result.isHeld).toBe(true);
    expect(Object.keys(after.project.datasets)).toEqual(['12', '13']);
  });

  it('goes on when there is nothing to bring in', async () => {
    const {result} = await classifyWithEdit(mockServer.getDatasets,
      {datasets: [{id: 12, modified_timestamp: 4}, {id: 13, modified_timestamp: 5}]});
    expect(result.isHeld).toBeFalsy();
  });
});

it('marks a manual sync as running until it ends', () => {
  const {getHook} = renderHook();
  expect(getHook().startManualSync()).toBeUndefined();
  expect(isManualSyncRunning()).toBe(true);
  expect(getHook().startManualSync()).toMatch('Please wait');
  getHook().endManualSync();
  expect(isManualSyncRunning()).toBe(false);
});

describe('sending the project', () => {
  const serverReply = {description: {project_name: 'Project'}, id: 1, modified_timestamp: 8, tags: [{id: 't1'}]};

  const uploadProject = async (getHook) => {
    await ReactTestRenderer.act(async () => {
      await getHook().uploadProject();
    });
  };

  // What the next sync's merge tells who changed what by: the server's reply, as loaded here
  it('records the server\'s reply as the base', async () => {
    mockServer.updateProject.mockResolvedValue(serverReply);
    const {getHook, store} = renderHook();
    await uploadProject(getHook);
    const {connections, project} = store.getState();
    expect(connections.lastSyncedProject).toEqual(project.project);
    expect(connections.lastSyncedProject.tags).toEqual([{id: 't1'}]);
    expect(connections.lastSyncedProjectTimestamp).toBe(8);
  });

  // So nothing of the server's is written over before the user chooses
  it('sends the server\'s value for a part in conflict, keeping this device\'s here', async () => {
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      store.dispatch(setConflictedProjectParts([
        {base: 'Project', device: 'Project', key: 'project_name', server: 'South', type: PROJECT_PART.DESCRIPTION}]));
    });
    mockServer.updateProject.mockImplementation(async sent => sent);
    await uploadProject(getHook);
    expect(mockServer.updateProject.mock.calls[0][0].description.project_name).toBe('South');
    const {connections, project} = store.getState();
    expect(project.project.description.project_name).toBe('Project');
    expect(connections.lastSyncedProject.description.project_name).toBe('South');
  });

  describe('edited while it goes up', () => {
    // Renamed South and sent, as last synced North, with the edit given made before the server answers
    const uploadWithEdit = async (editMeanwhile, before = {}) => {
      const {getHook, store} = renderHook();
      let serverProject;
      const synced = {...store.getState().project.project, ...before};
      store.dispatch(addedProjectFromServer({...synced, description: {project_name: 'North'}}));
      store.dispatch(setLastSyncedProject(store.getState().project.project));
      store.dispatch(updatedProject({field: 'description', value: {project_name: 'South'}}));
      mockServer.updateProject.mockImplementation(async (sent) => {
        editMeanwhile(store);
        serverProject = {...sent, tags: [...(sent.tags || []), {id: 'from-server'}]};
        return {...serverProject};
      });
      await uploadProject(getHook);
      // As the next sync does
      const mergeNext = () => {
        const {connections, project} = store.getState();
        return mergeProject({base: connections.lastSyncedProject, device: project.project, server: serverProject});
      };
      return {mergeNext, store};
    };
    const rename = name => store => store.dispatch(
      updatedProject({field: 'description', value: {project_name: name}}));

    it('records what the server took as the base, with the edit still to go up', async () => {
      const {connections, project} = (await uploadWithEdit(rename('Edited meanwhile'))).store.getState();
      expect(connections.lastSyncedProject.description.project_name).toBe('South');
      expect(project.project.description.project_name).toBe('Edited meanwhile');
      expect(project.project.modified_timestamp).toBeGreaterThan(connections.lastSyncedProjectTimestamp);
      expect(connections.isProjectSyncNeeded).toBe(true);
    });

    // With the base left at North, North here looked unchanged, and South on the server, a change to take
    it('doesn\'t lose a setting put back as it was', async () => {
      const {conflicts, project} = (await uploadWithEdit(rename('North'))).mergeNext();
      expect(project.description.project_name).toBe('North');
      expect(conflicts).toEqual([]);
    });

    it('doesn\'t find a setting changed again in conflict with the user\'s own change', async () => {
      const {conflicts, project} = (await uploadWithEdit(rename('East'))).mergeNext();
      expect(project.description.project_name).toBe('East');
      expect(conflicts).toEqual([]);
    });

    // Missing here but in the base, a tag would read as deleted here
    it('brings in a tag the server added back, and leaves one deleted meanwhile deleted', async () => {
      const {mergeNext, store} = await uploadWithEdit(
        ({dispatch}) => dispatch(updatedProject({field: 'tags', value: [{id: 't2'}]})), {tags: [{id: 't1'}, {id: 't2'}]});
      expect(store.getState().project.project.tags.map(({id}) => id)).toEqual(['t2', 'from-server']);
      expect(mergeNext().project.tags.map(({id}) => id)).toEqual(['t2', 'from-server']);
    });
  });

  describe('checked against the server\'s copy it was merged with', () => {
    const uploadChecked = async (getHook) => {
      let isRefused;
      await ReactTestRenderer.act(async () => {
        isRefused = await getHook().uploadProject({expectedTimestamp: 7});
      });
      return isRefused;
    };

    it('is sent with that copy\'s timestamp', async () => {
      mockServer.updateProject.mockResolvedValue(serverReply);
      const {getHook} = renderHook();
      expect(await uploadChecked(getHook)).toBe(false);
      expect(mockServer.updateProject).toHaveBeenCalledWith(expect.objectContaining({id: 1}), 7);
    });

    // The reply is no project, so taking it as one would lose this device's
    it('stays to go up, unchanged, when the server\'s copy has changed since', async () => {
      mockServer.updateProject.mockResolvedValue({code: 'changed', Error: 'Changed.', project: serverReply});
      const {getHook, store} = renderHook();
      store.dispatch(updatedProject({field: 'description', value: {project_name: 'South'}}));
      const before = store.getState();
      expect(await uploadChecked(getHook)).toBe(true);
      expect(store.getState().project).toBe(before.project);
      expect(store.getState().connections.isProjectSyncNeeded).toBe(true);
      expect(store.getState().connections.lastSyncedProject).toEqual(before.connections.lastSyncedProject);
    });

    // Or a device with a wrong clock could never send its changes
    it('is sent again without the check when refused as stamped in the future', async () => {
      mockServer.updateProject.mockResolvedValueOnce({code: 'future', Error: 'Future.'}).mockResolvedValue(serverReply);
      const {getHook, store} = renderHook();
      expect(await uploadChecked(getHook)).toBe(false);
      expect(mockServer.updateProject.mock.calls.map(([, expectedTimestamp]) => expectedTimestamp)).toEqual([7, undefined]);
      expect(store.getState().connections.lastSyncedProjectTimestamp).toBe(8);
    });

    it('fails, unchanged here, for any other error', async () => {
      mockServer.updateProject.mockResolvedValue({code: 'missing', Error: 'The project is not on the server.'});
      const {getHook, store} = renderHook();
      const {project} = store.getState().project;
      await ReactTestRenderer.act(async () => {
        await expect(getHook().uploadProject({expectedTimestamp: 7})).rejects.toThrow('not on the server');
      });
      expect(store.getState().project.project).toBe(project);
    });
  });

  // Sent whole with each of them, the project could be written over one changed on the server since it went up
  describe('with a Spot save or delete', () => {
    const syncedProject = {description: {project_name: 'Synced'}, id: 1, modified_timestamp: 5};

    // Edited since the project went up, which waits for the next sync
    const getProjectsSent = async (isCustomServer) => {
      const {getHook, store} = renderHook();
      store.dispatch(setLastSyncedProject(syncedProject));
      store.dispatch(setDatabaseIsSelected(isCustomServer));
      store.dispatch(updatedProject({field: 'description', value: {project_name: 'Edited since'}}));
      await uploadDataset12(getHook);
      serverHas(store.getState().connections.lastSyncedDatasetTimestamps);
      store.dispatch(deletedSpot(1));
      await uploadDataset12(getHook);
      expect(store.getState().connections.lastSyncedProject).toEqual(syncedProject);
      const {datasets, ...projectSentWithSave} = mockServer.updateProjectDatasetsSpots.mock.calls[0][0].project;
      return [projectSentWithSave, mockServer.deleteDatasetSpot.mock.calls[0][0].project];
    };

    it('is only its id and the timestamp the server has, which leaves the server\'s copy alone', async () => {
      const shortProject = {id: 1, modified_timestamp: 5};
      expect(await getProjectsSent(false)).toEqual([shortProject, shortProject]);
    });

    // One from before it took a short project would lose every field left out
    it('is the copy it last had for a custom server', async () => {
      expect(await getProjectsSent(true)).toEqual([syncedProject, syncedProject]);
    });
  });
});

// The server keeps every tag, memo and template an upload leaves out, so the project's reply would bring them back
describe('recording deletes', () => {
  const tag = {id: 't1', name: 'Unit', spots: [1]};

  // With the field given already synced, so nothing waits to be recorded
  const renderWith = (field, value) => {
    const rendered = renderHook();
    rendered.store.dispatch(updatedProject({field: field, value: value}));
    rendered.store.dispatch(removedDeletionsUploaded(
      {restored: rendered.store.getState().project.restoredDeletionsToUpload}));
    return rendered;
  };
  const renderWithTag = () => renderWith('tags', [tag]);
  const renderWithTemplate = () => renderWith('templates', {planar: {templates: [{id: 'p1', name: 'Bedding'}]}});

  // Resolves whatever happens, so the rest of the sync goes on
  const uploadDeletions = async (getHook) => {
    await ReactTestRenderer.act(async () => {
      await getHook().uploadDeletions();
    });
  };

  it('records a tag deleted here', async () => {
    const {getHook, store} = renderWithTag();
    store.dispatch(updatedProject({field: 'tags', value: []}));
    await uploadDeletions(getHook);
    expect(mockServer.recordProjectDeletions).toHaveBeenCalledWith(1,
      {deletions: [{deleted_at: expect.any(Number), id: 't1', type: 'tag'}], restored: []});
    expect(store.getState().project.deletionsToUpload).toEqual([]);
  });

  it('records a Spot taken out of a tag, and forgets the delete when it is put back', async () => {
    const {getHook, store} = renderWithTag();
    store.dispatch(updatedProject({field: 'tags', value: [{...tag, spots: []}]}));
    expect(store.getState().project.deletionsToUpload).toEqual(
      [{deleted_at: expect.any(Number), id: 't1/1', type: 'tag_spot'}]);
    store.dispatch(updatedProject({field: 'tags', value: [tag]}));
    await uploadDeletions(getHook);
    expect(mockServer.recordProjectDeletions).toHaveBeenCalledWith(1,
      {deletions: [], restored: [{id: 't1/1', type: 'tag_spot'}]});
  });

  // Until the user chooses, the tag goes up with the server's value, and choosing that puts it back here. With nothing
  // else to send, the server isn't asked anything.
  it('holds the delete of a tag in conflict', async () => {
    const {getHook, store} = renderWithTag();
    store.dispatch(updatedProject({field: 'tags', value: []}));
    store.dispatch(setConflictedProjectParts([{id: 't1', server: tag, type: PROJECT_PART.TAG}]));
    await uploadDeletions(getHook);
    expect(mockServer.getProjectDeletionTypes).not.toHaveBeenCalled();
    expect(mockServer.recordProjectDeletions).not.toHaveBeenCalled();
    expect(store.getState().project.deletionsToUpload).toHaveLength(1);
  });

  // A server answers 400 to a kind it doesn't record. The reply brings the item back, and a delete kept for a server
  // that records it later would take it from a user who has gone back to it since.
  it('lets go of the kinds of delete the server doesn\'t record, sending the rest', async () => {
    mockServer.getProjectDeletionTypes.mockResolvedValue(['report', 'tag', 'tag_spot']);
    const {getHook, store} = renderWithTemplate();
    store.dispatch(deletedTemplate({key: 'planar', template: {id: 'p1'}}));
    store.dispatch(updatedProject({field: 'reports', value: [{id: 'm1'}]}));
    await uploadDeletions(getHook);
    expect(mockServer.recordProjectDeletions).toHaveBeenCalledWith(1,
      {deletions: [], restored: [{id: 'm1', type: 'report'}]});
    expect(store.getState().project.deletionsToUpload).toEqual([]);
  });

  // They go with the next sync, and the rest of this one goes on
  it('keeps the deletes when recording them fails', async () => {
    mockServer.recordProjectDeletions.mockRejectedValue(Error('Network timeout'));
    const {getHook, store} = renderWithTag();
    store.dispatch(updatedProject({field: 'tags', value: []}));
    await uploadDeletions(getHook);
    expect(store.getState().project.deletionsToUpload).toHaveLength(1);
  });

  // Sent again, it would only be refused again
  it('lets go of a delete the server refuses', async () => {
    mockServer.recordProjectDeletions.mockResolvedValue({recorded: 0, refused: [
      {id: 'p1', reason: 'Only the project\'s owner can delete a template.', type: 'template'}], removed: 0});
    const {getHook, store} = renderWithTemplate();
    store.dispatch(deletedTemplate({key: 'planar', template: {id: 'p1'}}));
    await uploadDeletions(getHook);
    expect(store.getState().project.deletionsToUpload).toEqual([]);
  });

  it('keeps the deletes when the server answers with an error', async () => {
    mockServer.recordProjectDeletions.mockResolvedValue({Error: 'No deletions sent.'});
    const {getHook, store} = renderWithTag();
    store.dispatch(updatedProject({field: 'tags', value: []}));
    await uploadDeletions(getHook);
    expect(store.getState().project.deletionsToUpload).toHaveLength(1);
  });
});

const openOtherProject = store => (
  store.dispatch(addedProjectFromServer({description: {project_name: 'Other'}, id: 2, modified_timestamp: 1}))
);

// The rest belong to the project that was open, so they must not go up as part of it or touch the new one's sync state
it('stops uploading datasets when another project is opened', async () => {
  const {getHook, store} = renderHook({});
  mockServer.updateProjectDatasetsSpots.mockImplementation(async () => {
    openOtherProject(store);
    return {};
  });
  await ReactTestRenderer.act(async () => {
    await expect(getHook().uploadDatasetsByIds([12, 13])).rejects.toThrow('The open project changed');
  });
  expect(mockServer.updateDataset.mock.calls.map(([dataset]) => dataset.id)).toEqual([12]);
  expect(store.getState().connections.lastSyncedDatasetTimestamps).toEqual({});
});

describe('sending Spots', () => {
  const uploadDatasets = async (getHook, datasetIds) => {
    await ReactTestRenderer.act(async () => {
      await getHook().uploadDatasetsByIds(datasetIds);
    });
  };

  // The server adds or updates the Spots sent and keeps the rest. With no copy of the server's project to go by, the
  // project goes whole.
  it('sends the dataset\'s Spots with the project, leaving the server\'s other Spots alone', async () => {
    const {getHook} = renderHook();
    await uploadDataset12(getHook);
    const {project} = mockServer.updateProjectDatasetsSpots.mock.calls[0][0];
    expect(project.description).toEqual({project_name: 'Project'});
    expect(project.datasets.map(dataset => dataset.id)).toEqual([12]);
    expect(project.datasets[0].spotIds).toBeUndefined();
    expect(project.datasets[0].spots.features.map(spot => spot.properties.id)).toEqual([1]);
    expect(mockServer.deleteDatasetSpot).not.toHaveBeenCalled();
  });

  it('forgets what the server was expected to have of a Spot once it is sent, but not of one edited meanwhile',
    async () => {
      const {getHook, store} = renderHook();
      // Rendered again before uploading, as the app is, so the upload sends the Spot as edited
      const edit = value => ReactTestRenderer.act(() => {
        store.dispatch(editedSpotProperties({field: 'notes', spotId: 1, value: value}));
      });
      await edit('Edited');
      expect(Object.keys(store.getState().project.expectedServerCopies.spots)).toEqual(['1']);
      await uploadDataset12(getHook);
      expect(getRecordedTimestamps(store.getState().project)).toEqual({});

      await edit('Edited again');
      const nowSpy = jest.spyOn(Date, 'now');
      mockServer.updateProjectDatasetsSpots.mockImplementation(async () => {
        nowSpy.mockReturnValue(store.getState().spot.spots[1].properties.modified_timestamp + 1000);  // Later than sent
        store.dispatch(editedSpotProperties({field: 'notes', spotId: 1, value: 'Edited mid-upload'}));
        return {};
      });
      await uploadDataset12(getHook);
      nowSpy.mockRestore();
      expect(Object.keys(store.getState().project.expectedServerCopies.spots)).toEqual(['1']);
    });

  // Changed or deleted on the server between the sync's check and the upload, so the server keeps its own
  describe('with one the server refuses', () => {
    const refuse = (code, timestamp) => mockServer.updateProjectDatasetsSpots.mockResolvedValue(
      {refused: [{code: code, id: '1', modified_timestamp: timestamp, type: 'spot'}]});

    const editThenUpload = async () => {
      const {getHook, store} = renderHook();
      ReactTestRenderer.act(() => {
        store.dispatch(editedSpotProperties({field: 'notes', spotId: 1, value: 'Edited'}));
        store.dispatch(addedSampleSpotIdToUpload(1));
      });
      let sentIds;
      await ReactTestRenderer.act(async () => {
        sentIds = await getHook().uploadDatasetsByIds([12]);
      });
      return {getHook, sentIds, store};
    };

    it('keeps it as still to go up, with its dataset', async () => {
      refuse('older', 9);
      const {sentIds, store} = await editThenUpload();
      expect(sentIds).toEqual([]);
      expect(getPendingIds(store)).toEqual(['12']);
      expect(getRecordedTimestamps(store.getState().project)).toEqual({1: 5});
      expect(store.getState().project.sampleSpotIdsToUpload).toEqual([1]);
    });

    it.each([['changed', 'older', [makeSpot(1, 9)]], ['deleted', 'deleted', []]])(
      'leaves it to the user at the next sync when it was %s there', async (_, code, serverSpots) => {
        refuse(code, serverSpots[0]?.properties.modified_timestamp ?? null);
        const {getHook, store} = await editThenUpload();
        // The server took the dataset itself, so it has the timestamp sent
        serverHas({...SYNCED_TIMESTAMPS, 12: store.getState().project.datasets[12].modified_timestamp});
        serverSpotsAre(serverSpots.map(spot => ({...spot, properties: {...spot.properties, notes: 'There'}})));
        await checkServer(getHook);
        expect(store.getState().connections.conflictedSpots.map(({spotId}) => spotId)).toEqual([1]);
        expect(store.getState().spot.spots[1].properties.notes).toBe('Edited');
      });

    it('counts the others as sent', async () => {
      refuse('older', 9);
      const {getHook, store} = renderHook();
      ReactTestRenderer.act(() => {
        store.dispatch(addedSpotsFromDevice({1: makeSpot(1), 2: makeSpot(2)}));
        store.dispatch(addedDatasets({...store.getState().project.datasets,
          12: {...store.getState().project.datasets[12], spotIds: [1, 2]}}));
        store.dispatch(recordedNewSpots(['1', '2']));
      });
      await uploadDataset12(getHook);
      expect(Object.keys(store.getState().project.expectedServerCopies.spots)).toEqual(['1']);
    });
  });

  // Added as useImport adds a prepared package's: Spot 2 was made at 3, before the dataset was last synced at 4
  it('sends a Spot added from a prepared package though it is older than the dataset\'s last sync', async () => {
    const {getHook, store} = renderHook();
    ReactTestRenderer.act(() => {
      const {project, spot} = store.getState();
      store.dispatch(addedSpotsFromDevice({...spot.spots, 2: makeSpot(2, 3)}));
      store.dispatch(addedDatasets({...project.datasets, 12: {...project.datasets[12], modified_timestamp: 6,
        spotIds: [1, 2]}}));
      store.dispatch(recordedNewSpots(['2']));
    });
    await uploadDataset12(getHook);
    const {project} = mockServer.updateProjectDatasetsSpots.mock.calls[0][0];
    expect(project.datasets[0].spots.features.map(spot => spot.properties.id)).toEqual([1, 2]);
  });

  // Emptied here, it still has the Spots other devices added there
  it('deletes nothing on the server for a dataset with no Spots here', async () => {
    const {getHook} = renderHook({});
    await uploadDatasets(getHook, [13]);
    expect(mockServer.updateProjectDatasetsSpots).not.toHaveBeenCalled();
    expect(mockServer.deleteDatasetSpot).not.toHaveBeenCalled();
  });

  it('sends a Spot deleted here as a delete, once', async () => {
    const {getHook, store} = renderHook();
    store.dispatch(deletedSpot(1));
    expect(store.getState().project.deletedSpotsToUpload).toEqual(
      [{datasetId: 12, deletedTimestamp: expect.any(Number), spotId: 1}]);
    await uploadDataset12(getHook);
    const [sentDelete] = mockServer.deleteDatasetSpot.mock.calls[0];
    expect(sentDelete.spotId).toBe(1);
    expect(sentDelete.datasets.map(dataset => dataset.id)).toEqual([12]);
    expect(sentDelete.project.id).toBe(1);
    expect(store.getState().project.deletedSpotsToUpload).toEqual([]);
  });

  // The delete itself records nothing, so an older copy sent later would bring the Spot back
  it('records the delete of a Spot once the Spot is deleted on the server, with when it was deleted here', async () => {
    const {getHook, store} = renderHook();
    store.dispatch(deletedSpot(1));
    const [{deletedTimestamp}] = store.getState().project.deletedSpotsToUpload;
    expect(store.getState().project.deletionsToUpload).toEqual([]);
    await uploadDataset12(getHook);
    expect(store.getState().project.deletionsToUpload).toEqual(
      [{deleted_at: deletedTimestamp, id: 1, type: 'spot'}]);
    await ReactTestRenderer.act(async () => {
      await getHook().uploadDeletions();
    });
    expect(mockServer.recordProjectDeletions).toHaveBeenCalledWith(1,
      {deletions: [{deleted_at: deletedTimestamp, id: 1, type: 'spot'}], restored: []});
    expect(store.getState().project.deletionsToUpload).toEqual([]);
  });

  // Sent under its new dataset while the server has it in the old one, a Spot would end up in both
  it('moves a Spot on the server before its new dataset\'s Spots go up, and that dataset first', async () => {
    const {getHook, store} = renderHook({});
    store.dispatch(movedSpotIdBetweenDatasets({spotIds: [1], toDatasetId: 13}));
    expect(store.getState().project.movedSpotsToUpload).toEqual([{datasetId: 13, fromDatasetId: 12, spotId: 1}]);
    await uploadDatasets(getHook, [12, 13]);
    expect(mockServer.updateDataset.mock.calls.map(([dataset]) => dataset.id)).toEqual([13, 12]);
    expect(mockServer.moveSpotToDataset).toHaveBeenCalledWith(1, 13, 5);  // The Spot's own timestamp
    expect(mockServer.moveSpotToDataset.mock.invocationCallOrder[0])
      .toBeLessThan(mockServer.updateProjectDatasetsSpots.mock.invocationCallOrder[0]);
    expect(store.getState().project.movedSpotsToUpload).toEqual([]);
  });

  // Made and moved since the last upload, so the server has nothing to move; it goes up with its new dataset
  it('counts a move of a Spot the server never had as sent', async () => {
    mockServer.moveSpotToDataset.mockRejectedValue('Spot 1 not found.');
    const {getHook, store} = renderHook({});
    store.dispatch(movedSpotIdBetweenDatasets({spotIds: [1], toDatasetId: 13}));
    await uploadDatasets(getHook, [13]);
    expect(mockServer.updateProjectDatasetsSpots.mock.calls[0][0].project.datasets[0].spots.features
      .map(spot => spot.properties.id)).toEqual([1]);
    expect(store.getState().project.movedSpotsToUpload).toEqual([]);
  });

  it('keeps a move that failed for any other reason, to send next time', async () => {
    mockServer.moveSpotToDataset.mockRejectedValue('The server is unavailable right now.');
    const {getHook, store} = renderHook({});
    store.dispatch(movedSpotIdBetweenDatasets({spotIds: [1], toDatasetId: 13}));
    await ReactTestRenderer.act(async () => {
      await expect(getHook().uploadDatasetsByIds([13])).rejects.toThrow('unavailable');
    });
    expect(store.getState().project.movedSpotsToUpload).toEqual([{datasetId: 13, fromDatasetId: 12, spotId: 1}]);
  });
});

it('flags no conflict on the newly opened project when the server turns down the old one', async () => {
  const {getHook, store} = renderHook();
  mockServer.updateDataset.mockImplementation(async () => {
    openOtherProject(store);
    return {modified_on_server: false};
  });
  await uploadDataset12(getHook);
  expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
});
