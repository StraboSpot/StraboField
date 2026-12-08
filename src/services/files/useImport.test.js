import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useImport from './useImport';
import connectionsReducer from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import mapReducer from '../../modules/maps/maps.slice';
import projectReducer from '../../modules/project/projects.slice';
import spotReducer from '../../modules/spots/spots.slice';
import listenerMiddleware from '../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';

const AUTO_SAVE_FILE = '2026-12-08T10-00-00_Saved.json';
const mockDevice = {readFile: jest.fn()};

jest.mock('../device/useDevice', () => () => mockDevice);
// A no-op, so the open project's list stays unless opening the saved one replaces it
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

// The project open on the device before the saved one is opened
const renderHook = () => {
  const store = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
    preloadedState: {
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        changedImageIds: [9],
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

it('keeps the saved list of images redrawn since the last upload, so the next upload still sends them', async () => {
  mockDevice.readFile.mockResolvedValue(getSavedFile({changedImageIds: [5, 6]}));
  const {getHook, store} = renderHook();
  await openSavedProject(getHook);
  expect(store.getState().project.changedImageIds).toEqual([5, 6]);
});

it('leaves no redrawn images when the save has no list, as one made before the list existed', async () => {
  mockDevice.readFile.mockResolvedValue(getSavedFile({changedImageIds: undefined}));
  const {getHook, store} = renderHook();
  await openSavedProject(getHook);
  expect(store.getState().project.changedImageIds).toEqual([]);
});
