import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {PROJECT_PART} from './projectMerge.helpers';
import {selectPendingUploadDatasetIds} from './syncConflicts.helpers';
import useDownload, {isDownloadRunning} from './useDownload';
import {DOWNLOAD_STEP} from '../../modules/connections/connections.constants';
import connectionsReducer, {
  clearLocalSaveNeeded,
  clearProjectSyncNeeded,
  setAutoSyncing,
  setLastSyncedProject,
  setOnlineStatus,
} from '../../modules/connections/connections.slice';
import homeReducer, {setUnsavedEdit} from '../../modules/home/home.slice';
import {CUSTOM_MAP_SOURCES} from '../../modules/maps/custom-maps/customMaps.constants';
import mapReducer, {addedCustomMapsFromBackup} from '../../modules/maps/maps.slice';
import projectReducer, {
  addedProjectFromServer,
  deletedDataset,
  recordedDatasetLinks,
  undidDatasetDelete,
  updatedProject,
} from '../../modules/project/projects.slice';
import spotReducer, {deletedSpots, editedSpotProperties} from '../../modules/spots/spots.slice';
import listenerMiddleware from '../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';

const mockServer = {
  getDatasets: jest.fn(),
  getDatasetSpots: jest.fn(),
  getDatasetSpotTimestamps: jest.fn(),
  getProject: jest.fn(),
  getSomeDatasetSpots: jest.fn(),
  testCustomMapUrl: jest.fn(),
};
const mockNewDataset = {id: 99, modified_timestamp: 1, name: 'Default', spotIds: []};
const mockDevice = {
  deleteProfileImageFile: jest.fn(),
  pruneOldProjectSaves: jest.fn(),
  saveProjectToDevice: jest.fn(),
};
const mockAlert = jest.fn();
let mockStore;

jest.mock('../network/useServerRequests', () => () => mockServer);
jest.mock('../device/useDevice', () => () => mockDevice);
jest.mock('../../shared/ui/alert', () => (...args) => mockAlert(...args));
jest.mock('../../modules/images/useImages', () => () => ({gatherNeededImages: async () => undefined}));
jest.mock('../../modules/project/useProject', () => () => ({createDataset: () => mockNewDataset}));
jest.mock('../../store/ConfigureStore', () => ({
  store: {getState: () => mockStore.getState(), subscribe: listener => mockStore.subscribe(listener)},
}));
jest.mock('../../shared/ui/modals/modal.constants', () => ({
  ...jest.requireActual('../../shared/ui/modals/modal.constants'),
  MODAL_TRANSITION_DELAY: 0,
}));

const makeSpot = (id, name) => ({
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {id: id, modified_timestamp: 1, name: name},
  type: 'Feature',
});

// The project open on the device before the download, on a custom endpoint so My Maps entries are checked against it
const getPreloadedState = () => ({
  connections: {
    ...connectionsReducer(undefined, {type: 'init'}),
    databaseEndpoint: {endpoint: 'https://custom.example/db', isSelected: true, isVerified: true},
    lastSyncedDatasetTimestamps: {12: 1},  // The open dataset is as it was last synced
  },
  project: {
    ...projectReducer(undefined, {type: 'init'}),
    activeDatasetsIds: [12],
    datasets: {12: {id: 12, modified_timestamp: 1, name: 'Open', spotIds: [1]}},
    project: {description: {project_name: 'Open'}, id: 1, modified_timestamp: 1},
    targetDatasetId: 12,
  },
  spot: {...spotReducer(undefined, {type: 'init'}), spots: {1: makeSpot(1, 'Open')}},
});

const renderHook = (preloadedState = getPreloadedState()) => {
  const store = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
    preloadedState: preloadedState,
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
    hookApi = useDownload();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {getHook: () => hookApi, store};
};

const download = async (getHook) => {
  let error;
  await ReactTestRenderer.act(async () => {
    try {
      await getHook().initializeDownload({id: 2, name: 'From server'});
    }
    catch (err) {
      error = err;
    }
  });
  return error;
};

const pressAlertButton = text => mockAlert.mockImplementation((title, message, buttons) => (
  buttons.find(button => button.text === text).onPress()
));

beforeEach(() => {
  mockAlert.mockReset();
  mockDevice.saveProjectToDevice.mockReset();
  mockServer.getProject.mockClear();
  mockServer.getProject.mockResolvedValue({description: {project_name: 'From server'}, id: 2, modified_timestamp: 5});
  mockServer.getDatasets.mockResolvedValue({datasets: [{id: 22, modified_timestamp: 5, name: 'From server'}]});
  mockServer.getDatasetSpots.mockResolvedValue({features: [makeSpot(2, 'From server')]});
});

it('leaves the open project as it was when the download fails partway', async () => {
  mockServer.getDatasetSpots.mockRejectedValue('Network error');
  const {getHook, store} = renderHook();
  const before = store.getState();
  expect(await download(getHook)).toBe('Network error');
  expect(store.getState().project).toEqual(before.project);
  expect(store.getState().spot).toEqual(before.spot);
  expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
});

it('replaces the open project when the download succeeds', async () => {
  const {getHook, store} = renderHook();
  expect(await download(getHook)).toBeUndefined();
  const {project, spot} = store.getState();
  expect(project.project.id).toBe(2);
  expect(Object.keys(project.datasets)).toEqual(['22']);
  expect(project.datasets[22].spotIds).toEqual([2]);
  expect(Object.keys(spot.spots)).toEqual(['2']);
  expect(project.activeDatasetsIds).toEqual([22]);
  expect(project.targetDatasetId).toBe(22);
  expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
});

// A download replaces the open project, so changes not yet saved to the device are saved first
it('saves the open project to the device before replacing it', async () => {
  const preloadedState = getPreloadedState();
  preloadedState.connections.isLocalSaveNeeded = true;
  const {getHook, store} = renderHook(preloadedState);
  expect(await download(getHook)).toBeUndefined();
  expect(mockDevice.saveProjectToDevice).toHaveBeenCalledTimes(1);
  const snapshot = mockDevice.saveProjectToDevice.mock.calls[0][0];
  expect(snapshot.projectDb.project.id).toBe(1);
  expect(snapshot.spotsDb).toEqual({1: makeSpot(1, 'Open')});
  expect(store.getState().home.projectDownload.warnings).toEqual([]);  // Only a backup that failed is worth saying
});

it('skips the save when nothing has changed since the last one', async () => {
  const {getHook} = renderHook();
  expect(await download(getHook)).toBeUndefined();
  expect(mockDevice.saveProjectToDevice).not.toHaveBeenCalled();
  expect(mockAlert).not.toHaveBeenCalled();
});

// The status modal shows them as a checklist, then what was brought in
it('reports each step as it ends, then what it brought in', async () => {
  const {getHook, store} = renderHook();
  expect(await download(getHook)).toBeUndefined();
  expect(store.getState().home.projectDownload).toEqual({
    datasets: [{id: 22, name: 'From server'}],
    doneDatasetIds: [22],
    doneStepKeys: [DOWNLOAD_STEP.PROJECT, DOWNLOAD_STEP.DATASETS],
    errorMessage: '',
    isWaitingForSync: false,
    result: {datasetCount: 1, linkedSampleCount: 0, memoImageCount: 0, spotCount: 1},
    warnings: [],
  });
});

it('reports why it failed', async () => {
  mockServer.getDatasetSpots.mockRejectedValue('Network error');
  const {getHook, store} = renderHook();
  await download(getHook);
  const {projectDownload} = store.getState().home;
  expect(projectDownload.doneStepKeys).toEqual([DOWNLOAD_STEP.PROJECT]);
  expect(projectDownload.doneDatasetIds).toEqual([]);
  expect(projectDownload.errorMessage).toBe('Network error');
  expect(projectDownload.result).toBeNull();
});

describe('when the save before the download fails', () => {
  const renderWithFailingSave = () => {
    mockDevice.saveProjectToDevice.mockRejectedValue(new Error('Disk full'));
    const preloadedState = getPreloadedState();
    preloadedState.connections.isLocalSaveNeeded = true;
    return renderHook(preloadedState);
  };

  it('leaves the open project as it was when the user cancels', async () => {
    pressAlertButton('Cancel');
    const {getHook, store} = renderWithFailingSave();
    const before = store.getState();
    let isDownloaded;
    await ReactTestRenderer.act(async () => {
      isDownloaded = await getHook().initializeDownload({id: 2, name: 'From server'});
    });
    expect(isDownloaded).toBe(false);
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(mockServer.getProject).not.toHaveBeenCalled();
    expect(store.getState().project).toEqual(before.project);
    expect(store.getState().spot).toEqual(before.spot);
    expect(store.getState().home.isStatusMessagesModalVisible).toBe(false);
  });

  it('replaces the open project when the user downloads anyway', async () => {
    pressAlertButton('Download Anyway');
    const {getHook, store} = renderWithFailingSave();
    expect(await download(getHook)).toBeUndefined();
    expect(mockAlert).toHaveBeenCalledTimes(1);
    expect(store.getState().project.project.id).toBe(2);
    expect(store.getState().home.projectDownload.warnings)
      .toEqual(['Could not save a backup of the current project to the device.']);
  });
});

// The dataset made for a project with none is a change made here, so it is kept and counts as unsaved
it('keeps the dataset made for a project with none', async () => {
  mockServer.getDatasets.mockResolvedValue({datasets: []});
  const {getHook, store} = renderHook();
  expect(await download(getHook)).toBeUndefined();
  const {project} = store.getState();
  expect(Object.keys(project.datasets)).toEqual(['99']);
  expect(project.activeDatasetsIds).toEqual([99]);
  expect(project.targetDatasetId).toBe(99);
  expect(store.getState().connections.isLocalSaveNeeded).toBe(true);
});

// What a running sync fetched belongs to the project before the download, and a download of the same project would
// pass its check that the project is still open
it('waits for a running auto sync to finish before downloading', async () => {
  const preloadedState = getPreloadedState();
  preloadedState.connections.isAutoSyncing = true;
  const {getHook, store} = renderHook(preloadedState);
  await ReactTestRenderer.act(async () => {
    const downloading = getHook().initializeDownload({id: 2, name: 'From server'});
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mockServer.getProject).not.toHaveBeenCalled();
    expect(isDownloadRunning()).toBe(true);
    expect(store.getState().home.projectDownload.isWaitingForSync).toBe(true);
    store.dispatch(setAutoSyncing(false));
    await downloading;
  });
  expect(mockServer.getProject).toHaveBeenCalledTimes(1);
  expect(store.getState().project.project.id).toBe(2);
});

// Auto sync pulls with the same Spot fetching a download uses, while a download can be under way
describe('an auto sync pull alongside a download', () => {
  const pulledDataset = {id: 12, modified_timestamp: 9, name: 'Open'};
  const pulledSpots = {features: [makeSpot(3, 'Pulled')]};
  const downloadedSpots = {features: [makeSpot(2, 'From server')]};

  const deferred = () => {
    let resolve;
    const promise = new Promise((res) => {
      resolve = res;
    });
    return {promise, resolve};
  };

  it('stays out of a download that is still collecting', async () => {
    const downloadSpots = deferred();
    mockServer.getDatasetSpots.mockImplementation(id => (id === 22 ? downloadSpots.promise
      : Promise.resolve(pulledSpots)));
    const {getHook, store} = renderHook();
    await ReactTestRenderer.act(async () => {
      const downloading = getHook().initializeDownload({id: 2, name: 'From server'});
      while (!mockServer.getDatasetSpots.mock.calls.some(([id]) => id === 22)) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      expect(isDownloadRunning()).toBe(true);
      await getHook().applyServerDownloads([pulledDataset]);
      downloadSpots.resolve(downloadedSpots);
      await downloading;
    });
    const {project, spot} = store.getState();
    expect(project.datasets[22]).toEqual({id: 22, modified_timestamp: 5, name: 'From server', spotIds: [2]});
    expect(Object.keys(spot.spots)).toEqual(['2']);
    expect(isDownloadRunning()).toBe(false);
  });

  // Saved after the pull, the edit would go over what it brought in
  it('is left for later when an edit was started while it was fetching', async () => {
    const {getHook, store} = renderHook();
    mockServer.getDatasetSpots.mockImplementation(async () => {
      store.dispatch(setUnsavedEdit({id: 'page', isUnsaved: true}));
      return {features: [makeSpot(1, 'From server')]};
    });
    const {spot} = store.getState();
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
    });
    expect(result).toEqual({isHeld: true});
    expect(store.getState().spot).toEqual(spot);
    expect(store.getState().connections.lastSyncedDatasetTimestamps[12]).toBe(1);
  });

  it('is dropped when a download replaced the project while it was fetching', async () => {
    const pullSpots = deferred();
    mockServer.getDatasetSpots.mockImplementation(id => (id === 12 ? pullSpots.promise
      : Promise.resolve(downloadedSpots)));
    const {getHook, store} = renderHook();
    await ReactTestRenderer.act(async () => {
      const pulling = getHook().applyServerDownloads([pulledDataset]);
      await getHook().initializeDownload({id: 2, name: 'From server'});
      pullSpots.resolve(pulledSpots);
      await pulling;
    });
    const {project, spot} = store.getState();
    expect(Object.keys(project.datasets)).toEqual(['22']);
    expect(Object.keys(spot.spots)).toEqual(['2']);
  });

  // The edit leaves the dataset with changes to upload, so the pull must leave its Spots as well as its properties alone
  it('keeps a Spot edited here while the pull was fetching', async () => {
    const pullSpots = deferred();
    mockServer.getDatasetSpots.mockImplementation(() => pullSpots.promise);
    const {getHook, store} = renderHook();
    await ReactTestRenderer.act(async () => {
      const pulling = getHook().applyServerDownloads([pulledDataset]);
      store.dispatch(editedSpotProperties({field: 'name', spotId: 1, value: 'Edited here'}));
      pullSpots.resolve({features: [makeSpot(1, 'From server')]});
      await pulling;
    });
    expect(store.getState().spot.spots[1].properties.name).toBe('Edited here');
    expect(selectPendingUploadDatasetIds(store.getState())).toEqual(['12']);
  });
});

// Bringing it back down would undo the delete without a word
it('leaves deleted a dataset deleted here while it was being pulled', async () => {
  const {getHook, store} = renderHook();
  mockServer.getDatasetSpots.mockImplementation(async () => {
    store.dispatch(deletedDataset(12));
    return {features: [makeSpot(3, 'Pulled')]};
  });
  await ReactTestRenderer.act(async () => {
    await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
  });
  const {connections, project} = store.getState();
  expect(project.datasets).toEqual({});
  expect(project.deletedDatasetsToUpload.map(({datasetId}) => datasetId)).toEqual([12]);
  expect(connections.lastSyncedDatasetTimestamps[12]).toBe(1);  // So the next sync asks the user about the change there
});

it('puts the Spots of a dataset brought back in their tags, as a change to send', async () => {
  const {getHook, store} = renderHook();
  store.dispatch(updatedProject({field: 'tags', value: [{id: 't1', spots: [1]}]}));
  [recordedDatasetLinks(12), deletedSpots([1]), deletedDataset(12), undidDatasetDelete(12)].forEach(store.dispatch);
  store.dispatch(clearProjectSyncNeeded());
  mockServer.getDatasetSpots.mockResolvedValue({features: [makeSpot(1, 'Open')]});
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
  });
  expect(result).toEqual({areLinksRestored: true});
  expect(store.getState().project.project.tags[0].spots).toEqual([1]);
  expect(store.getState().connections.isProjectSyncNeeded).toBe(true);
});

// On strabospot.org, which lists the timestamps of a dataset's Spots. Most of them are as they were at the last sync.
describe('the Spots fetched to pull a dataset', () => {
  const withImage = (spot, version) => (
    {...spot, properties: {...spot.properties, images: [{id: 50, modified_timestamp: version}]}});
  const changedSpot = {...makeSpot(3, 'Changed there'), properties: {id: 3, modified_timestamp: 8, name: 'Changed there'}};

  // Spots 1, 2, 3 and 4 are here, and the server has dropped Spot 4
  const pull = async ({localSpots = [], serverSpots}) => {
    mockServer.getDatasetSpots.mockClear();
    mockServer.getDatasetSpotTimestamps.mockResolvedValue({spots: serverSpots.map(
      ({properties: {id, modified_timestamp}}) => ({id: id, modified_timestamp: modified_timestamp}))});
    mockServer.getSomeDatasetSpots.mockReset();
    mockServer.getSomeDatasetSpots.mockImplementation(async (datasetId, spotIds) => (
      {features: serverSpots.filter(spot => spotIds.includes(spot.properties.id))}));
    const preloadedState = getPreloadedState();
    preloadedState.connections.databaseEndpoint.isSelected = false;
    preloadedState.connections.isWifiOnlyForImages = true;  // So no image files are looked for
    preloadedState.project.datasets[12].spotIds = [1, 2, 3, 4];
    [2, 3, 4].forEach((id) => {
      preloadedState.spot.spots[id] = makeSpot(id, 'Open');
    });
    localSpots.forEach((spot) => {
      preloadedState.spot.spots[spot.properties.id] = spot;
    });
    const {getHook, store} = renderHook(preloadedState);
    await ReactTestRenderer.act(async () => {
      await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
    });
    expect(mockServer.getDatasetSpots).not.toHaveBeenCalled();
    return store.getState();
  };

  it('are only those changed there, the rest staying as they are, in the server\'s order', async () => {
    const {connections, project, spot} = await pull(
      {serverSpots: [makeSpot(1, 'Open'), changedSpot, makeSpot(2, 'Open')]});
    expect(mockServer.getSomeDatasetSpots.mock.calls).toEqual([[12, [3], 'login']]);
    expect(project.datasets[12].spotIds).toEqual([1, 3, 2]);
    expect(spot.spots[3]).toEqual(changedSpot);
    expect(spot.spots[1]).toEqual(makeSpot(1, 'Open'));
    expect(connections.lastSyncedDatasetTimestamps[12]).toBe(9);
  });

  // The Spot came down before its redrawn image's file was uploaded, so with the version of the file before it
  it('include one with images whose timestamp is the same, for a file uploaded since', async () => {
    const {connections, spot} = await pull({
      localSpots: [withImage(makeSpot(1, 'Open'), 100)],
      serverSpots: [withImage(makeSpot(1, 'Open'), 200), makeSpot(2, 'Open'), makeSpot(3, 'Open')],
    });
    expect(mockServer.getSomeDatasetSpots.mock.calls).toEqual([[12, [1], 'login']]);
    expect(spot.spots[1].properties.images[0].modified_timestamp).toBe(200);
    expect(connections.imageFileVersions).toEqual({50: 100});  // The file here is now known to be behind
  });
});

// What auto sync pulls lands in the open project, so it is saved to the device like a change made here
it('flags a device save when an auto sync pull applies a dataset', async () => {
  const {getHook, store} = renderHook();
  mockServer.getDatasetSpots.mockResolvedValue({features: [makeSpot(3, 'Pulled')]});
  await ReactTestRenderer.act(async () => {
    await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
  });
  expect(store.getState().connections.isLocalSaveNeeded).toBe(true);
});

describe('merging the server\'s project', () => {
  const syncedProject = {description: {project_name: 'Open', purpose: 'Mapping'}, id: 1, modified_timestamp: 1};

  // Open as last synced, loaded the way a real project is so it is normalized like the server's copy will be, then
  // changed here by changeHere
  const renderSynced = (changeHere) => {
    const {getHook, store} = renderHook();
    store.dispatch(addedProjectFromServer(syncedProject));
    store.dispatch(setLastSyncedProject(store.getState().project.project));
    store.dispatch(clearLocalSaveNeeded());
    if (changeHere) store.dispatch(updatedProject({field: 'description', value: changeHere}));
    return {getHook, store};
  };

  const mergeServer = async (getHook) => {
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getHook().mergeServerProject();
    });
    return result;
  };

  it('brings in a change made on the server, recording it as the base', async () => {
    mockServer.getProject.mockResolvedValue({...syncedProject, description: {project_name: 'Renamed'}, modified_timestamp: 7});
    const {getHook, store} = renderSynced();
    expect(await mergeServer(getHook)).toMatchObject({isSendNeeded: false});
    const {connections, project} = store.getState();
    expect(project.project.description.project_name).toBe('Renamed');
    expect(connections.isLocalSaveNeeded).toBe(true);
    expect(connections.lastSyncedProject).toEqual(project.project);
    expect(connections.lastSyncedProjectTimestamp).toBe(7);
  });

  // The server's timestamp is what tells the next sync whether the server changed again
  it('records the server\'s copy as the base when this device\'s timestamp is the later one', async () => {
    mockServer.getProject.mockResolvedValue({...syncedProject, description: {project_name: 'Renamed'}, modified_timestamp: 7});
    const {getHook, store} = renderSynced();
    store.dispatch(addedProjectFromServer({...store.getState().project.project, modified_timestamp: 20}));
    await mergeServer(getHook);
    expect(store.getState().project.project.modified_timestamp).toBe(20);
    expect(store.getState().connections.lastSyncedProjectTimestamp).toBe(7);
  });

  it('keeps a change made here to another field, leaving it to go up', async () => {
    mockServer.getProject.mockResolvedValue({...syncedProject, description: {...syncedProject.description,
      project_name: 'Renamed'}, modified_timestamp: 7});
    const {getHook, store} = renderSynced({...syncedProject.description, purpose: 'Sampling'});
    // With the timestamp of the copy merged, not of the base, for the upload to be checked against
    expect(await mergeServer(getHook)).toEqual({isSendNeeded: true, serverTimestamp: 7});
    const {connections, project} = store.getState();
    expect(project.project.description).toEqual({project_name: 'Renamed', purpose: 'Sampling'});
    expect(connections.lastSyncedProjectTimestamp).toBe(1);  // The base waits for the upload
  });

  // Another device finds the change only by the server's timestamp moving, so the copy that goes up passes it, even
  // when the change here was made before the server's
  it('stamps a copy with something to go up later than the server\'s', async () => {
    const serverTimestamp = Date.now() + 60000;
    mockServer.getProject.mockResolvedValue({...syncedProject, description: {...syncedProject.description,
      project_name: 'Renamed'}, modified_timestamp: serverTimestamp});
    const {getHook, store} = renderSynced({...syncedProject.description, purpose: 'Sampling'});
    await mergeServer(getHook);
    expect(store.getState().project.project.modified_timestamp).toBe(serverTimestamp + 1);
  });

  // Nothing new goes up, so it carries the server's own
  it('takes the server\'s timestamp for a copy that only brought the server\'s changes in', async () => {
    mockServer.getProject.mockResolvedValue({...syncedProject, description: {project_name: 'Renamed'}, modified_timestamp: 7});
    const {getHook, store} = renderSynced();
    await mergeServer(getHook);
    expect(store.getState().project.project.modified_timestamp).toBe(7);
  });

  it('leaves the project as it is when the server\'s is unchanged since the last sync', async () => {
    mockServer.getProject.mockResolvedValue({...syncedProject, description: {project_name: 'Ignored'}});
    const {getHook, store} = renderSynced();
    const before = store.getState().project.project;
    expect(await mergeServer(getHook)).toMatchObject({isSendNeeded: false});
    expect(store.getState().project.project).toBe(before);
    expect(store.getState().connections.isLocalSaveNeeded).toBe(false);
  });

  // The server's copy lacks what a project loaded here is given by default, as the feature types
  it('doesn\'t take a default the server\'s copy lacks for a change made there', async () => {
    mockServer.getProject.mockResolvedValue({...syncedProject, modified_timestamp: 7});
    const {getHook, store} = renderSynced();
    const featureTypes = store.getState().project.project.other_features;
    expect(featureTypes.length).toBeGreaterThan(0);
    expect(await mergeServer(getHook)).toMatchObject({isSendNeeded: false});
    expect(store.getState().project.project.other_features).toEqual(featureTypes);
  });

  describe('a part changed differently on both sides', () => {
    const serverRenamed = (fields = {}, timestamp = 7) => (
      {...syncedProject, description: {...syncedProject.description, project_name: 'South', ...fields},
        modified_timestamp: timestamp});

    // Renamed North here and South on the server
    const mergeConflict = async () => {
      mockServer.getProject.mockResolvedValue(serverRenamed());
      const rendered = renderSynced({...syncedProject.description, project_name: 'North'});
      const result = await mergeServer(rendered.getHook);
      return {...rendered, result};
    };

    const getConflicts = store => store.getState().connections.conflictedProjectParts;

    it('is recorded, keeping this device\'s value, with the server\'s left as it is', async () => {
      const {result, store} = await mergeConflict();
      expect(getConflicts(store)).toEqual([expect.objectContaining(
        {device: 'North', key: 'project_name', server: 'South', type: PROJECT_PART.DESCRIPTION})]);
      expect(store.getState().project.project.description.project_name).toBe('North');
      // Nothing else differs, and the part goes up as the server has it, so the server lacks nothing
      expect(result.isSendNeeded).toBe(false);
      expect(store.getState().connections.lastSyncedProject.description.project_name).toBe('South');
    });

    // The server has had its value in the part's place since, so this device's would read as a change made here
    it('stays in conflict when the server changes something else', async () => {
      const {getHook, store} = await mergeConflict();
      mockServer.getProject.mockResolvedValue(serverRenamed({purpose: 'Sampling'}, 9));
      await mergeServer(getHook);
      expect(getConflicts(store)).toEqual([expect.objectContaining({device: 'North', key: 'project_name'})]);
      expect(store.getState().project.project.description).toEqual({project_name: 'North', purpose: 'Sampling'});
    });

    it('goes away when both sides come to agree', async () => {
      const {getHook, store} = await mergeConflict();
      store.dispatch(updatedProject({field: 'description', value: {...syncedProject.description, project_name: 'South'}}));
      mockServer.getProject.mockResolvedValue(serverRenamed({}, 9));
      await mergeServer(getHook);
      expect(getConflicts(store)).toEqual([]);
    });
  });

  // Saved after the merge, the edit would go over what it brought in
  it('merges nothing with an edit started while the server is asked, unless nothing changed there', async () => {
    const {getHook, store} = renderSynced();
    const before = store.getState().project.project;
    const answerWithEdit = timestamp => mockServer.getProject.mockImplementation(async () => {
      store.dispatch(setUnsavedEdit({id: 'memo', isUnsaved: true}));
      return {...syncedProject, description: {project_name: 'Renamed'}, modified_timestamp: timestamp};
    });
    answerWithEdit(7);
    expect(await mergeServer(getHook)).toEqual({isHeld: true});
    expect(store.getState().project.project).toBe(before);
    expect(store.getState().connections.lastSyncedProjectTimestamp).toBe(1);
    answerWithEdit(1);
    expect(await mergeServer(getHook)).toMatchObject({isSendNeeded: false});
  });

  // The maps shown are a copy of the project's, so a merge has to reach both
  describe('the custom maps shown', () => {
    const map = {id: 'user/style', source: CUSTOM_MAP_SOURCES.MAPBOX_STYLES, title: 'Geology'};
    const otherMap = {...map, id: 'user/other', title: 'Other'};

    const mergeMaps = async (mapsBefore, serverMaps) => {
      const {getHook, store} = renderHook();
      store.dispatch(addedProjectFromServer({...syncedProject, other_maps: mapsBefore}));
      store.dispatch(setLastSyncedProject(store.getState().project.project));
      store.dispatch(addedCustomMapsFromBackup(
        Object.fromEntries(mapsBefore.map(mapBefore => [mapBefore.id, mapBefore]))));
      mockServer.getProject.mockResolvedValue({...syncedProject, modified_timestamp: 7, other_maps: serverMaps});
      await mergeServer(getHook);
      return store.getState().map.customMaps;
    };

    it('gain one added on another device, ready to draw', async () => {
      const customMaps = await mergeMaps([map], [map, otherMap]);
      expect(customMaps[map.id]).toEqual(map);
      expect(customMaps[otherMap.id]).toEqual(expect.objectContaining(
        {title: 'Other', url: ['https://api.mapbox.com/styles/v1/']}));
    });

    it('take a change made on another device', async () => {
      const customMaps = await mergeMaps([map], [{...map, title: 'Renamed'}]);
      expect(customMaps[map.id].title).toBe('Renamed');
    });

    it('lose one deleted on another device', async () => {
      expect(Object.keys(await mergeMaps([map, otherMap], [map]))).toEqual([map.id]);
    });
  });

  it('keeps an edit made here while the server is asked', async () => {
    const {getHook, store} = renderSynced();
    mockServer.getProject.mockImplementation(async () => {
      store.dispatch(updatedProject({field: 'description', value: {...syncedProject.description, purpose: 'Meanwhile'}}));
      return {...syncedProject, description: {...syncedProject.description, project_name: 'Renamed'}, modified_timestamp: 7};
    });
    expect(await mergeServer(getHook)).toMatchObject({isSendNeeded: true});
    expect(store.getState().project.project.description).toEqual({project_name: 'Renamed', purpose: 'Meanwhile'});
  });
});

it('records the downloaded project as the base', async () => {
  const {getHook, store} = renderHook();
  expect(await download(getHook)).toBeUndefined();
  const {connections, project} = store.getState();
  expect(connections.lastSyncedProject).toBe(project.project);
  expect(connections.lastSyncedProjectTimestamp).toBe(5);
});

// A redrawn image keeps its id, so the file here is not missing, only old. The server is asked which file it has, as
// that is what decides whether there is a newer one.
describe('a Spot pulled with its image redrawn elsewhere', () => {
  const withImage = (spot, modifiedTimestamp) => (
    {...spot, properties: {...spot.properties, images: [{id: 50, modified_timestamp: modifiedTimestamp}]}});

  const pullAndSync = async () => {
    const preloadedState = getPreloadedState();
    preloadedState.connections.isOnline = {type: 'wifi'};
    preloadedState.spot.spots[1] = withImage(preloadedState.spot.spots[1], 100);
    const {getHook, store} = renderHook(preloadedState);
    mockServer.getDatasetSpots.mockResolvedValue({features: [withImage(makeSpot(1, 'Open'), 200)]});
    mockServer.getProjectImages.mockResolvedValue([{id: 50, modified_timestamp: '100'}]);
    await ReactTestRenderer.act(async () => {
      await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
    });
    const recordAfterPull = store.getState().connections.imageFileVersions[50];
    const downloadsAfterPull = mockDevice.downloadImageAndSave.mock.calls.length;
    // The next sync, after the image is uploaded
    mockServer.getProjectImages.mockResolvedValue([{id: 50, modified_timestamp: '200'}]);
    await ReactTestRenderer.act(async () => {
      await getHook().applyServerDownloads([]);
    });
    return {downloadsAfterPull, recordAfterPull, store};
  };

  beforeEach(() => {
    mockDevice.doesDeviceDirectoryExist = jest.fn(async () => true);
    mockDevice.downloadImageAndSave = jest.fn(async () => true);
    mockServer.getProjectImages = jest.fn();
  });

  it('keeps the old file, recorded as such, until the server has the new one', async () => {
    const {downloadsAfterPull, recordAfterPull} = await pullAndSync();
    expect(downloadsAfterPull).toBe(0);
    expect(recordAfterPull).toBe(100);
  });

  // The server gives every Spot with the version of the file it has, so a Spot redrawn here and pulled back before its
  // file is uploaded comes with the old version
  it('keeps a file redrawn here that the server does not have yet', async () => {
    const preloadedState = getPreloadedState();
    preloadedState.connections.isOnline = {type: 'wifi'};
    preloadedState.connections.imageFileVersions = {50: 300};
    preloadedState.spot.spots[1] = withImage(preloadedState.spot.spots[1], 300);
    const {getHook, store} = renderHook(preloadedState);
    mockServer.getDatasetSpots.mockResolvedValue({features: [withImage(makeSpot(1, 'Open'), '100')]});
    mockServer.getProjectImages.mockResolvedValue([{id: 50, modified_timestamp: '100'}]);
    await ReactTestRenderer.act(async () => {
      await getHook().applyServerDownloads([{id: 12, modified_timestamp: 9, name: 'Open'}]);
    });
    expect(mockDevice.downloadImageAndSave).not.toHaveBeenCalled();
    expect(store.getState().connections.imageFileVersions).toEqual({50: 300});
  });

  it('downloads the new file once the server has it', async () => {
    const {store} = await pullAndSync();
    expect(mockDevice.downloadImageAndSave.mock.calls).toEqual([[50]]);
    // The file is now the version its Spot gives, which is what a file with no record is taken to be
    expect(store.getState().connections.imageFileVersions).toEqual({});
  });
});

// Images wait for Wi-Fi unless the user says otherwise, and a sync can stop before getting to them
describe('the images of Spots brought in', () => {
  const renderOn = (type) => {
    const preloadedState = getPreloadedState();
    preloadedState.connections.isOnline = {type: type};
    return renderHook(preloadedState);
  };
  const applyDownloads = (getHook, datasets) => ReactTestRenderer.act(async () => {
    await getHook().applyServerDownloads(datasets);
  });
  const isNeeded = store => store.getState().connections.isImageDownloadNeeded;

  it('are looked for by the next sync that can get them', async () => {
    const {getHook, store} = renderOn('cellular');
    await applyDownloads(getHook, [{id: 12, modified_timestamp: 9, name: 'Open'}]);
    expect(isNeeded(store)).toBe(true);
    ReactTestRenderer.act(() => {
      store.dispatch(setOnlineStatus({type: 'wifi'}));
    });
    await applyDownloads(getHook, []);
    expect(isNeeded(store)).toBe(false);
  });

  it('are looked for once, not with every sync after', async () => {
    const {getHook, store} = renderOn('wifi');
    await applyDownloads(getHook, [{id: 12, modified_timestamp: 9, name: 'Open'}]);
    expect(isNeeded(store)).toBe(false);
  });
});

// A My Maps entry is kept only once its tiles are found on the custom endpoint, which can take longer than the rest
// of the download. Resolving the check on a later tick stands in for a slow server.
describe('custom maps', () => {
  const myMap = {id: 'my-map', source: CUSTOM_MAP_SOURCES.STRABO_MY_MAPS, title: 'My Map'};
  const otherMyMap = {id: 'other-my-map', source: CUSTOM_MAP_SOURCES.STRABO_MY_MAPS, title: 'Other My Map'};
  const mapboxMap = {id: 'user/style', source: CUSTOM_MAP_SOURCES.MAPBOX_STYLES, title: 'Mapbox Map'};
  const resolveLater = value => new Promise(resolve => setTimeout(() => resolve(value), 0));

  const downloadWithMaps = async (otherMaps) => {
    mockServer.getProject.mockResolvedValue(
      {description: {project_name: 'From server'}, id: 2, modified_timestamp: 5, other_maps: otherMaps});
    const {getHook, store} = renderHook();
    const error = await download(getHook);
    const {home, map} = store.getState();
    return {customMaps: map.customMaps, error, warnings: home.projectDownload.warnings};
  };

  it('keeps a My Maps map whose check finishes after the rest of the download', async () => {
    mockServer.testCustomMapUrl.mockImplementation(() => resolveLater(true));
    const {customMaps, error} = await downloadWithMaps([myMap, mapboxMap]);
    expect(error).toBeUndefined();
    expect(Object.keys(customMaps).sort()).toEqual(['my-map', 'user/style']);
    expect(customMaps['my-map'].url).toEqual(['https://custom.example/geotiff/tiles/']);
  });

  // One map whose tiles aren't on the endpoint must not take the others with it, or fail the download
  it('keeps the other maps when one My Maps map fails its check', async () => {
    mockServer.testCustomMapUrl.mockImplementation(url => resolveLater(!url.endsWith(otherMyMap.id)));
    const {customMaps, error, warnings} = await downloadWithMaps([myMap, otherMyMap, mapboxMap]);
    expect(error).toBeUndefined();
    expect(Object.keys(customMaps).sort()).toEqual(['my-map', 'user/style']);
    expect(warnings).toEqual(['The custom map Other My Map isn\'t on the custom endpoint, so it wasn\'t loaded.']);
  });
});
