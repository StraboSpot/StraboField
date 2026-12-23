import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';
import {persistReducer, persistStore} from 'redux-persist';

import useImport from './useImport';
import connectionsReducer, {setBackupFrequency} from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import mapReducer from '../../modules/maps/maps.slice';
import offlineMapReducer, {setOfflineMap} from '../../modules/maps/offline-maps/offlineMaps.slice';
import projectReducer, {PROJECT_STATE_RESTORED_ON_OPEN} from '../../modules/project/projects.slice';
import spotReducer from '../../modules/spots/spots.slice';
import userReducer, {login} from '../../modules/user/userProfile.slice';
import listenerMiddleware from '../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';

const AUTO_SAVE_FILE = '2026-12-08T10-00-00_Saved.json';
const mockDevice = {readFile: jest.fn()};
let mockPersistor;
let mockStore;

jest.mock('../device/useDevice', () => () => mockDevice);
// A no-op, so the open project's lists stay unless opening the saved one replaces them
jest.mock('../../store/useResetState', () => () => ({clearProject: () => {}}));
jest.mock('../../store/ConfigureStore', () => ({
  persistor: {purge: async () => mockPersistor?.purge()},
  store: {getState: () => mockStore.getState()},
}));

// An auto save holds the whole project slice, as useExport writes it
const getSavedFile = projectFields => JSON.stringify({
  projectDb: {
    ...projectReducer(undefined, {type: 'init'}),
    datasets: {12: {id: 12, modified_timestamp: 1, name: 'Saved', spotIds: []}},
    project: {description: {project_name: 'Saved'}, id: 1, modified_timestamp: 1},
    ...projectFields,
  },
  spotsDb: {},
});

// The project open before the saved one, with something in each list the save restores
const renderHook = (persistConfig) => {
  const reducer = propagateModifiedTimestamps(combineReducers({
    connections: connectionsReducer,
    home: homeReducer,
    map: mapReducer,
    offlineMap: offlineMapReducer,
    project: projectReducer,
    spot: spotReducer,
    user: userReducer,
  }));
  const store = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware({serializableCheck: false})
      .prepend(listenerMiddleware.middleware),
    preloadedState: {
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        ...Object.fromEntries(PROJECT_STATE_RESTORED_ON_OPEN.map(field => [field, [9]])),
        project: {description: {project_name: 'Open'}, id: 2, modified_timestamp: 1},
      },
    },
    reducer: persistConfig ? persistReducer(persistConfig, reducer) : reducer,
  });
  mockStore = store;
  let hookApi;
  const Probe = () => {
    hookApi = useImport();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {getHook: () => hookApi, store};
};

const openSavedProject = async (getHook) => {
  await ReactTestRenderer.act(async () => {
    await getHook().loadProjectFromDevice(AUTO_SAVE_FILE);
  });
};

it.each(PROJECT_STATE_RESTORED_ON_OPEN)('keeps the saved %s', async (field) => {
  mockDevice.readFile.mockResolvedValue(getSavedFile({[field]: [5, 6]}));
  const {getHook, store} = renderHook();
  await openSavedProject(getHook);
  expect(store.getState().project[field]).toEqual([5, 6]);
});

it.each(PROJECT_STATE_RESTORED_ON_OPEN)('empties %s for an older save without it', async (field) => {
  mockDevice.readFile.mockResolvedValue(getSavedFile({[field]: undefined}));
  const {getHook, store} = renderHook();
  await openSavedProject(getHook);
  expect(store.getState().project[field]).toEqual(projectReducer(undefined, {type: 'init'})[field]);
});

// Saves may be opened one after another just to look at them, so nothing syncs until the user picks one to work with
describe('auto sync on opening a save', () => {
  const openWithSyncFrequency = async (sync) => {
    mockDevice.readFile.mockResolvedValue(getSavedFile());
    const {getHook, store} = renderHook();
    store.dispatch(setBackupFrequency({save: 30, sync}));
    await openSavedProject(getHook);
    return store.getState();
  };
  const isTurnedOffReported = state => state.home.statusMessages.some(message => message.startsWith('Auto sync'));

  it('is turned off, and the user is told', async () => {
    const state = await openWithSyncFrequency(10);
    expect(state.connections.backupFrequency).toEqual({save: 30, sync: 0});
    expect(isTurnedOffReported(state)).toBe(true);
  });

  it('says nothing when it is off already', async () => {
    expect(isTurnedOffReported(await openWithSyncFrequency(0))).toBe(false);
  });

  // So the first sync after asks the user about any the server has otherwise, rather than pulling them over these
  it('leaves the opened datasets to be checked against the server', async () => {
    const state = await openWithSyncFrequency(10);
    expect(state.connections.uncheckedDatasetTimestamps).toEqual({12: 1});
  });

  // Merged with the server's copy and pushed, which keeps both sides' changes, where a pull would replace these
  it('pushes the project on the next sync rather than pulling the server copy over it', async () => {
    expect((await openWithSyncFrequency(10)).connections.isProjectSyncNeeded).toBe(true);
  });
});

// Kept in storage apart from the project, and only written there when they change
it('keeps the login and offline maps in storage', async () => {
  const saved = {};
  const storage = {
    getItem: async key => saved[key],
    removeItem: async (key) => {
      delete saved[key];
    },
    setItem: async (key, value) => {
      saved[key] = value;
    },
  };
  mockDevice.readFile.mockResolvedValue(getSavedFile());
  const {getHook, store} = renderHook({key: 'root', storage: storage, whitelist: ['offlineMap', 'user']});
  await new Promise((resolve) => {
    mockPersistor = persistStore(store, null, resolve);
  });
  ReactTestRenderer.act(() => {
    store.dispatch(login());
    store.dispatch(setOfflineMap({id: 'map-1'}));
  });
  await mockPersistor.flush();
  await openSavedProject(getHook);
  await mockPersistor.flush();
  const {offlineMap, user} = JSON.parse(saved['persist:root'] || '{}');
  expect(JSON.parse(user || '{}').isAuthenticated).toBe(true);
  expect(JSON.parse(offlineMap || '{}').offlineMaps).toHaveProperty('map-1');
});
