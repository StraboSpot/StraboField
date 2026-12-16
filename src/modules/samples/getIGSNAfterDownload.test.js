import React from 'react';
import {Linking} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useSamples from './useSamples';
import useDownload from '../../services/files/useDownload';
import listenerMiddleware from '../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';
import connectionsReducer from '../connections/connections.slice';
import homeReducer from '../home/home.slice';
import mapReducer from '../maps/maps.slice';
import projectReducer, {addedSampleSpotIdToUpload} from '../project/projects.slice';
import spotReducer from '../spots/spots.slice';
import userReducer from '../user/userProfile.slice';

// Issue #1040: a project just downloaded from the server is already on strabospot.org, so Get IGSN on one of its
// samples should open the sample page there, not ask for the project to be uploaded first.
// Runs the real download and the real Get IGSN check against one store; only the server, device and UI are stubbed.

const mockServer = {
  getDatasets: jest.fn(),
  getDatasetSpots: jest.fn(),
  getProject: jest.fn(),
  getSignedInWebUrl: jest.fn(async path => `signed-in:${path}`),
  testCustomMapUrl: jest.fn(),
};
const mockDevice = {
  deleteProfileImageFile: jest.fn(),
  pruneOldProjectSaves: jest.fn(),
  saveProjectToDevice: jest.fn(),
};
const mockAlert = jest.fn();
const mockToastShow = jest.fn();
let mockStore;

jest.mock('../../services/network/useServerRequests', () => () => mockServer);
jest.mock('../../services/device/useDevice', () => () => mockDevice);
jest.mock('../../shared/ui/alert', () => (...args) => mockAlert(...args));
jest.mock('../images/useImages', () => () => ({gatherNeededImages: async () => undefined}));
jest.mock('../user/useUserProfile', () => () => ({getStraboUserId: async () => 7}));
jest.mock('react-native-toast-notifications', () => ({useToast: () => ({show: mockToastShow})}));
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));
jest.mock('../../shared/ui/modals/modal.constants', () => ({
  ...jest.requireActual('../../shared/ui/modals/modal.constants'),
  MODAL_TRANSITION_DELAY: 0,
}));

const sampleId = 1756000000002;
const parentId = 1756000000001;
const serverSpots = [
  {
    geometry: {coordinates: [-105, 40], type: 'Point'},
    properties: {id: parentId, modified_timestamp: 1, name: 'Spot 08', samples: [{id: sampleId}]},
    type: 'Feature',
  },
  {
    geometry: {coordinates: [-105, 40], type: 'Point'},
    properties: {
      id: sampleId, isSample: true, modified_timestamp: 1, name: 'Sample 1',
      samples: [{id: sampleId, sample_id_name: 'Sample 1'}],
    },
    type: 'Feature',
  },
];

const getOpenProjectState = () => ({
  ...projectReducer(undefined, {type: 'init'}),
  activeDatasetsIds: [12],
  datasets: {12: {id: 12, modified_timestamp: 1, name: 'Open', spotIds: [sampleId]}},
  project: {description: {project_name: 'Open'}, id: 1, modified_timestamp: 1},
  targetDatasetId: 12,
});

const render = (projectState = getOpenProjectState(), spots = {}) => {
  const store = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
    preloadedState: {
      project: projectState,
      spot: {...spotReducer(undefined, {type: 'init'}), spots: spots},
      user: {...userReducer(undefined, {type: 'init'}), encoded_login: 'login', straboUserId: 7},
    },
    reducer: propagateModifiedTimestamps(combineReducers({
      connections: connectionsReducer,
      home: homeReducer,
      map: mapReducer,
      project: projectReducer,
      spot: spotReducer,
      user: userReducer,
    })),
  });
  mockStore = store;
  let api;
  const Probe = () => {
    api = {download: useDownload(), samples: useSamples()};
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {getApi: () => api, store};
};

const downloadProject = async (getApi) => {
  await ReactTestRenderer.act(async () => {
    await getApi().download.initializeDownload({id: 2, name: 'From server'});
  });
};

const pressGetIGSN = async (getApi, id = sampleId, uploadSpotId = id) => {
  const startUpload = jest.fn();
  await ReactTestRenderer.act(async () => {
    await getApi().samples.openSamplePage(id, startUpload, uploadSpotId);
  });
  return startUpload;
};

const getAlertTitles = () => mockAlert.mock.calls.map(([title]) => title);

beforeEach(() => {
  mockAlert.mockReset();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  Linking.openURL.mockClear();
  mockServer.getProject.mockResolvedValue({description: {project_name: 'From server'}, id: 2, modified_timestamp: 5});
  mockServer.getDatasets.mockResolvedValue({datasets: [{id: 22, modified_timestamp: 5, name: 'From server'}]});
  mockServer.getDatasetSpots.mockResolvedValue({features: JSON.parse(JSON.stringify(serverSpots))});
});

it('opens the sample page for a Sample Spot in a freshly downloaded project', async () => {
  const {getApi, store} = render();
  await downloadProject(getApi);
  expect(store.getState().spot.spots[sampleId]).toBeDefined();
  await pressGetIGSN(getApi);
  expect(getAlertTitles()).not.toContain('Upload Project First');
  expect(Linking.openURL).toHaveBeenCalledWith(`signed-in:/samples/7/${sampleId}`);
});

it('opens the sample page for a sample kept on its parent Spot in a freshly downloaded project', async () => {
  const {getApi} = render();
  await downloadProject(getApi);
  await pressGetIGSN(getApi, sampleId, parentId);
  expect(getAlertTitles()).not.toContain('Upload Project First');
  expect(Linking.openURL).toHaveBeenCalled();
});

// The sample was edited on this device and not uploaded, then the project was downloaded again over it
it('forgets samples waiting to upload from the project the download replaced', async () => {
  const {getApi, store} = render();
  ReactTestRenderer.act(() => store.dispatch(addedSampleSpotIdToUpload(sampleId)));
  await downloadProject(getApi);
  expect(store.getState().project.sampleSpotIdsToUpload).toEqual([]);
  await pressGetIGSN(getApi);
  expect(getAlertTitles()).not.toContain('Upload Project First');
});

// No project open, but the list of samples to upload was left behind by an earlier one. The download only clears
// the old project when one is open, so the leftover id would make the downloaded sample look unuploaded.
it('forgets samples waiting to upload when no project was open before the download', async () => {
  const projectState = {...projectReducer(undefined, {type: 'init'}), sampleSpotIdsToUpload: [sampleId]};
  const {getApi, store} = render(projectState);
  await downloadProject(getApi);
  expect(store.getState().project.sampleSpotIdsToUpload).toEqual([]);
  await pressGetIGSN(getApi);
  expect(getAlertTitles()).not.toContain('Upload Project First');
});

it('still asks for an upload once the downloaded sample is edited on the device', async () => {
  const {getApi, store} = render();
  await downloadProject(getApi);
  ReactTestRenderer.act(() => store.dispatch(addedSampleSpotIdToUpload(sampleId)));
  const startUpload = await pressGetIGSN(getApi);
  expect(getAlertTitles()).toContain('Upload Project First');
  expect(Linking.openURL).not.toHaveBeenCalled();
  expect(startUpload).not.toHaveBeenCalled();
});
