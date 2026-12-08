import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useImport from './useImport';
import connectionsReducer from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import mapReducer from '../../modules/maps/maps.slice';
import projectReducer, {PROJECT_STATE_RESTORED_ON_OPEN} from '../../modules/project/projects.slice';
import spotReducer from '../../modules/spots/spots.slice';
import listenerMiddleware from '../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';

const AUTO_SAVE_FILE = '2026-12-08T10-00-00_Saved.json';
const mockDevice = {readFile: jest.fn()};

jest.mock('../device/useDevice', () => () => mockDevice);
// A no-op, so the open project's lists stay unless opening the saved one replaces them
jest.mock('../../store/useResetState', () => () => ({clearProject: () => {}}));
jest.mock('../../store/ConfigureStore', () => ({persistor: {purge: async () => {}}}));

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
const renderHook = () => {
  const store = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
    preloadedState: {
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        ...Object.fromEntries(PROJECT_STATE_RESTORED_ON_OPEN.map(field => [field, [9]])),
        project: {description: {project_name: 'Open'}, id: 2, modified_timestamp: 1},
      },
    },
    reducer: propagateModifiedTimestamps(combineReducers({
      connections: connectionsReducer,
      home: homeReducer,
      map: mapReducer,
      project: projectReducer,
      spot: spotReducer,
    })),
  });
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
  expect(store.getState().project[field]).toEqual([]);
});
