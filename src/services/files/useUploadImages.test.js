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
const mockServer = {uploadImage: jest.fn(), verifyImagesExistence: jest.fn()};

jest.mock('../network/useServerRequests', () => () => mockServer);
jest.mock('../device/useDevice', () => () => ({deleteTempImagesFolder: async () => {}, doesDeviceDirExist: async () => true}));
jest.mock('../../modules/images/useImages', () => () => ({getAllImages: () => [PHOTO, SKETCH]}));
jest.mock('../../modules/images/useImageSize', () => () => ({resizeImageForUpload: async image => image}));

const renderHook = () => {
  const store = configureStore({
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
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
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

beforeEach(() => {
  mockServer.uploadImage.mockReset();
  mockServer.verifyImagesExistence.mockResolvedValue([String(PHOTO.id), String(SKETCH.id)]);
});

// The server keeps the timestamp it is sent, so it has to be when the image last changed rather than when it went up
it('sends each image with when it last changed', async () => {
  mockServer.uploadImage.mockResolvedValue('{}');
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
