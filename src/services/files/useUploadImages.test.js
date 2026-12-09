import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useUploadImages from './useUploadImages';
import connectionsReducer from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import projectReducer from '../../modules/project/projects.slice';
import spotReducer from '../../modules/spots/spots.slice';

const PHOTO = {id: 17500000000003};  // Never redrawn, so its id is all that says when it was made
const SKETCH = {id: 17500000000004, modified_timestamp: 1760000000000};
const mockServer = {getProjectImages: jest.fn(), uploadImage: jest.fn(), verifyImagesExistence: jest.fn()};

let mockStore;

jest.mock('../network/useServerRequests', () => () => mockServer);
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));
jest.mock('../device/useDevice', () => () => ({deleteTempImagesFolder: async () => {}, doesDeviceDirExist: async () => true}));
jest.mock('../../modules/images/useImages', () => () => ({getAllImages: () => [PHOTO, SKETCH]}));
jest.mock('../../modules/images/useImageSize', () => () => ({resizeImageForUpload: async image => image}));

const renderHook = () => {
  mockStore = configureStore({
    reducer: combineReducers({
      connections: connectionsReducer,
      home: homeReducer,
      project: projectReducer,
      spot: spotReducer,
      user: (state = {encoded_login: 'login'}) => state,
    }),
  });
  let hookApi;
  const Probe = () => {
    hookApi = useUploadImages();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={mockStore}><Probe/></Provider>);
  });
  return () => hookApi;
};

const uploadImages = async (getHook) => {
  let status;
  await ReactTestRenderer.act(async () => {
    status = await getHook().initializeImageUpload();
  });
  return status;
};

const getUploadedIds = () => mockServer.uploadImage.mock.calls.map(([formData]) => formData.get('id')).sort();

beforeEach(() => {
  mockServer.uploadImage.mockReset();
  mockServer.uploadImage.mockResolvedValue('{}');
  mockServer.verifyImagesExistence.mockReset();
  mockServer.getProjectImages.mockResolvedValue(
    [{id: PHOTO.id, modified_timestamp: null}, {id: SKETCH.id, modified_timestamp: null}]);
});

// A redrawn image keeps its id, so the server has it by id and only its timestamp shows the copy there is older
it('sends a redrawn image when the server has an older copy', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: String(SKETCH.modified_timestamp - 1)},
  ]);
  await uploadImages(renderHook());
  expect(getUploadedIds()).toEqual([String(SKETCH.id)]);
});

it('sends nothing when the server has every image as it is on the device', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: String(SKETCH.modified_timestamp)},
  ]);
  await uploadImages(renderHook());
  expect(getUploadedIds()).toEqual([]);
});

// An older app uploaded without a timestamp: that copy is current unless the image has been redrawn since
it('sends an image uploaded without a timestamp only if it has been redrawn', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: ''},
    {id: SKETCH.id, modified_timestamp: ''},
  ]);
  await uploadImages(renderHook());
  expect(getUploadedIds()).toEqual([String(SKETCH.id)]);
});

// Upload images only can run before the Spots holding them are uploaded, so the server does not list them yet
it('asks by id about images the server does not list', async () => {
  mockServer.getProjectImages.mockResolvedValue([{id: SKETCH.id, modified_timestamp: null}]);
  mockServer.verifyImagesExistence.mockResolvedValue([]);
  await uploadImages(renderHook());
  expect(mockServer.verifyImagesExistence).toHaveBeenCalledWith([PHOTO.id], 'login');
  expect(getUploadedIds()).toEqual([String(SKETCH.id)]);
});

it('asks by id about every image when the server cannot list them', async () => {
  const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockServer.getProjectImages.mockRejectedValue(new Error('Not Found'));
  mockServer.verifyImagesExistence.mockResolvedValue([String(PHOTO.id)]);
  await uploadImages(renderHook());
  expect(getUploadedIds()).toEqual([String(PHOTO.id)]);
  consoleWarn.mockRestore();
});

// The server keeps the timestamp it is sent, so it has to be when the image last changed rather than when it went up
it('sends each image with when it last changed', async () => {
  await uploadImages(renderHook());
  const sentTimestamps = Object.fromEntries(mockServer.uploadImage.mock.calls
    .map(([formData]) => [formData.get('id'), formData.get('modified_timestamp')]));
  expect(sentTimestamps).toEqual({[PHOTO.id]: '1750000000000', [SKETCH.id]: String(SKETCH.modified_timestamp)});
});

it('logs which image failed to upload, and why', async () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  mockServer.uploadImage.mockRejectedValue('Server unavailable');
  expect(await uploadImages(renderHook())).toEqual({failed: 2, success: 0});
  const logs = consoleError.mock.calls.map(args => args.map(arg => arg?.message ?? String(arg)).join(' '));
  expect(logs).toContainEqual(expect.stringMatching(new RegExp(`Failed to upload image ${PHOTO.id}.*Server unavailable`)));
  consoleError.mockRestore();
});
