import React from 'react';
import {AppState} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useAutoSync from './useAutoSync';
import connectionsReducer, {setManualSyncRequested} from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import {MapEditContext} from '../../modules/maps/MapEditContext';
import mapReducer from '../../modules/maps/maps.slice';
import projectReducer, {addedProjectFromServer} from '../../modules/project/projects.slice';
import userReducer, {setUserData} from '../../modules/user/userProfile.slice';

const mockDownload = {applyServerDownloads: jest.fn()};
const mockUpload = {classifyServerDatasets: jest.fn(), uploadDatasetsByIds: jest.fn(), uploadProject: jest.fn()};
let mockIsManualUploadRunning;
let mockStore;
let renderer;

// Each render's functions carry the login of that render, as the real ones do, so each call records the login it went
// out with ahead of its own arguments
jest.mock('../files/useDownload', () => ({
  __esModule: true,
  default: () => {
    const encodedLogin = require('react-redux').useSelector(state => state.user.encoded_login);
    return {applyServerDownloads: (...args) => mockDownload.applyServerDownloads(encodedLogin, ...args)};
  },
  isDownloadRunning: () => false,
}));
jest.mock('../files/useUpload', () => ({
  __esModule: true,
  default: () => mockUpload,
  isManualUploadRunning: () => mockIsManualUploadRunning,
}));
jest.mock('../files/useUploadImages', () => () => ({initializeImageUpload: jest.fn()}));
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

// Online with auto sync on, so the hook syncs as soon as it mounts (it counts that as coming online). Map editing
// covers an interval drag too.
const renderHook = ({conflictedDatasetIds = [], isMapEditing = false, isProjectSyncNeeded = false} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        backupFrequency: {save: 0, sync: 5},
        conflictedDatasetIds: conflictedDatasetIds,
        isOnline: {isConnected: true, type: 'wifi'},
        isProjectSyncNeeded: isProjectSyncNeeded,
      },
      map: mapReducer(undefined, {type: 'init'}),
      project: {...projectReducer(undefined, {type: 'init'}), project: {id: 1, modified_timestamp: 1}},
      user: {...userReducer(undefined, {type: 'init'}), encoded_login: 'old login'},
    },
    reducer: combineReducers({
      connections: connectionsReducer,
      home: homeReducer,
      map: mapReducer,
      project: projectReducer,
      user: userReducer,
    }),
  });
  mockStore = store;
  const Probe = () => {
    useAutoSync();
    return null;
  };
  return ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <Provider store={store}>
        <MapEditContext.Provider value={{isMapEditing: () => isMapEditing}}><Probe/></MapEditContext.Provider>
      </Provider>,
    );
  });
};

// Unmounting clears the timer for the next scheduled sync, which would otherwise keep Jest running
afterEach(() => {
  ReactTestRenderer.act(() => renderer.unmount());
});

beforeEach(() => {
  mockIsManualUploadRunning = false;
  mockUpload.uploadDatasetsByIds.mockReset();
  mockUpload.uploadProject.mockReset();
  mockDownload.applyServerDownloads.mockReset().mockResolvedValue(undefined);
  mockUpload.classifyServerDatasets.mockReset().mockResolvedValue({conflictIds: [], mergedIds: [], toPull: []});
});

it('syncs when nothing is in the way', async () => {
  await renderHook();
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalled();
});

// A conflict recorded by an earlier sync can since have been settled, e.g. by a later upload the server took
it('drops a conflict the server check no longer finds', async () => {
  await renderHook({conflictedDatasetIds: ['12']});
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual([]);
});

it('keeps a conflict the server check still finds', async () => {
  mockUpload.classifyServerDatasets.mockResolvedValue({conflictIds: ['12'], mergedIds: [], toPull: []});
  await renderHook({conflictedDatasetIds: ['12']});
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual(['12']);
});

// Spots taken from the server in a merge can show images this device doesn't have yet
it('looks for the images of Spots a merge took from the server', async () => {
  mockUpload.classifyServerDatasets.mockResolvedValue({conflictIds: [], mergedIds: ['12'], toPull: []});
  await renderHook();
  expect(mockDownload.applyServerDownloads).toHaveBeenCalledWith('old login', [],
    expect.objectContaining({hasMergedSpots: true}));
});

it('waits while the map is being edited', async () => {
  await renderHook({isMapEditing: true});
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  expect(mockDownload.applyServerDownloads).not.toHaveBeenCalled();
});

it('waits while a manual upload runs', async () => {
  mockIsManualUploadRunning = true;
  await renderHook();
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
});

// Signing in again after a 401 changes only the login, none of what else the sync reads
it('syncs with the login from signing in again', async () => {
  await renderHook();
  await ReactTestRenderer.act(async () => {
    mockStore.dispatch(setUserData({encoded_login: 'new login'}));
  });
  // The listener in place now, as the app coming to the foreground would call it
  const onAppStateChange = AppState.addEventListener.mock.calls.filter(([type]) => type === 'change').at(-1)[1];
  await ReactTestRenderer.act(async () => {
    await onAppStateChange('active');
  });
  expect(mockDownload.applyServerDownloads.mock.calls.map(([login]) => login)).toEqual(['old login', 'new login']);
});

// As on closing the conflict screen after a choice made while the sync that found the conflict was still uploading:
// the choice changed this device after that sync began, so it needs one of its own
it('runs a Sync Now asked for during a sync once that sync ends', async () => {
  let endFirstSync;
  mockUpload.classifyServerDatasets.mockImplementationOnce(() => new Promise((resolve) => {
    endFirstSync = () => resolve({conflictIds: [], mergedIds: [], toPull: []});
  }));
  await renderHook();
  const onAppStateChange = AppState.addEventListener.mock.calls.filter(([type]) => type === 'change').at(-1)[1];
  await ReactTestRenderer.act(async () => {
    mockStore.dispatch(setManualSyncRequested(true));
    await onAppStateChange('active');
  });
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  await ReactTestRenderer.act(async () => endFirstSync());
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
  expect(mockStore.getState().connections.isManualSyncRequested).toBe(false);
});

// What the server was checked against belongs to the project that was open, so none of it may land on the new one
it('stops when another project is opened while checking the server', async () => {
  mockUpload.classifyServerDatasets.mockImplementation(async () => {
    mockStore.dispatch(addedProjectFromServer({id: 2, modified_timestamp: 1}));
    return {conflictIds: ['7'], mergedIds: [], toPull: []};
  });
  await renderHook({isProjectSyncNeeded: true});
  expect(mockUpload.uploadProject).not.toHaveBeenCalled();
  expect(mockDownload.applyServerDownloads).not.toHaveBeenCalled();
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual([]);
});
