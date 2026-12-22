import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useUploadImages from './useUploadImages';
import connectionsReducer, {
  setDatasetConflicts,
  updatedImageFileVersions,
} from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import projectReducer from '../../modules/project/projects.slice';
import spotReducer, {addedSpotsFromServer, deletedSpot} from '../../modules/spots/spots.slice';

const PHOTO = {id: 17500000000003};  // Never redrawn, so its id is all that says when it was made
const SKETCH = {id: 17500000000004, modified_timestamp: 1760000000000};
const mockServer = {getProjectImages: jest.fn(), uploadImage: jest.fn(), verifyImagesExistence: jest.fn()};
const PHOTO_SPOT_ID = 4;
const SKETCH_SPOT_ID = 5;
let mockStore;

jest.mock('../network/useServerRequests', () => () => mockServer);
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));
jest.mock('../device/useDevice', () => () => ({
  deleteTempImagesFolder: async () => {},
  doesDeviceDirExist: async () => true,
  getSizeOnDevice: async () => 1000,
}));
jest.mock('../../modules/images/useImageSize', () => () => ({resizeImageForUpload: async image => image}));

const makeSpot = (id, images) => ({
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {id: id, images: images, modified_timestamp: 1},
  type: 'Feature',
});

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
  mockStore = store;
  store.dispatch(addedSpotsFromServer([makeSpot(PHOTO_SPOT_ID, [PHOTO]), makeSpot(SKETCH_SPOT_ID, [SKETCH])]));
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

const getUploadedIds = () => mockServer.uploadImage.mock.calls.map(([formData]) => formData.get('id')).sort();

beforeEach(() => {
  mockServer.uploadImage.mockReset();
  mockServer.uploadImage.mockResolvedValue('{}');
  mockServer.verifyImagesExistence.mockReset();
  mockServer.verifyImagesExistence.mockResolvedValue([]);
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

// A sync brought the redrawn image before its file: what is here is the old picture, so it must not go up as the new
it('does not send an image whose file here is behind it', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: String(SKETCH.modified_timestamp - 1)},
  ]);
  const getHook = renderHook();
  mockStore.dispatch(updatedImageFileVersions({[SKETCH.id]: SKETCH.modified_timestamp - 1}));
  await uploadImages(getHook);
  expect(getUploadedIds()).toEqual([]);
});

// Its Spot came back from the server with the version of the server's file before this one went up
it('sends a file redrawn here by its own version, whatever its Spot gives', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: String(SKETCH.modified_timestamp)},
  ]);
  const getHook = renderHook();
  mockStore.dispatch(updatedImageFileVersions({[SKETCH.id]: SKETCH.modified_timestamp + 1}));
  await uploadImages(getHook);
  const sent = mockServer.uploadImage.mock.calls.map(([formData]) => [formData.get('id'), formData.get('modified_timestamp')]);
  expect(sent).toEqual([[String(SKETCH.id), String(SKETCH.modified_timestamp + 1)]]);
});

// The user kept the server's copy of its Spot
it('does not send a file thrown away for the server\'s', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: null},
  ]);
  const getHook = renderHook();
  mockStore.dispatch(updatedImageFileVersions({[SKETCH.id]: 0}));
  await uploadImages(getHook);
  expect(getUploadedIds()).toEqual([]);
});

// Kept from the server, the redrawn file is the one thrown away, so it must not reach the server before the user chooses
it('does not send the image of a Spot in conflict', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: String(SKETCH.modified_timestamp - 1)},
  ]);
  const getHook = renderHook();
  mockStore.dispatch(setDatasetConflicts({conflicts: [{serverSpot: null, spotId: SKETCH_SPOT_ID}], datasetId: 12}));
  await uploadImages(getHook);
  expect(getUploadedIds()).toEqual([]);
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

// Its Spot was deleted there and uploaded again, so the server gives the timestamp the Spot was sent with
it('sends an image the server lists with a timestamp but has no file for', async () => {
  mockServer.getProjectImages.mockResolvedValue([
    {id: PHOTO.id, modified_timestamp: '1750000000000'},
    {id: SKETCH.id, modified_timestamp: String(SKETCH.modified_timestamp)},
  ]);
  mockServer.verifyImagesExistence.mockResolvedValue([String(SKETCH.id)]);
  await uploadImages(renderHook());
  expect(getUploadedIds()).toEqual([String(SKETCH.id)]);
});

// Deleting a dataset on the conflict screen goes on to sync before the hook renders again
it('does not send the image of a Spot deleted since the last render', async () => {
  const {initializeImageUpload} = renderHook()();
  await ReactTestRenderer.act(async () => {
    mockStore.dispatch(deletedSpot(SKETCH_SPOT_ID));
    await initializeImageUpload();
  });
  expect(getUploadedIds()).toEqual([String(PHOTO.id)]);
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

// Kept in the store, so the sync modal and the status bar show the same upload whichever sync sent it
it('reports the percent of the whole batch\'s bytes as they go up, then clears the progress', async () => {
  const getHook = renderHook();
  const seen = [];
  mockServer.uploadImage.mockImplementation(async (formData, isProfileImage, onProgress) => {
    [0.004, 0.5, 0.501, 1].forEach((fraction) => {
      onProgress(fraction);
      seen.push({...mockStore.getState().connections.imageUploadProgress});
    });
    return '{}';
  });
  await uploadImages(getHook);
  // Two images of 1000 bytes each, so the first is the batch's first half. Only a new whole percent is reported.
  expect(seen.map(({percent, success, total}) => [success, total, percent])).toEqual([
    [0, 2, 0], [0, 2, 25], [0, 2, 25], [0, 2, 50],
    [1, 2, 50], [1, 2, 75], [1, 2, 75], [1, 2, 100],
  ]);
  expect(mockStore.getState().connections.imageUploadProgress).toBeNull();
});

// One that fails counts as done, so the batch still ends complete
it('counts the bytes of an image that failed as done', async () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const getHook = renderHook();
  const percents = [];
  mockServer.uploadImage.mockImplementationOnce(async () => {
    throw new Error('Server unavailable');
  }).mockImplementationOnce(async () => {
    percents.push(mockStore.getState().connections.imageUploadProgress.percent);
    return '{}';
  });
  expect(await uploadImages(getHook)).toEqual({failed: 1, success: 1});
  expect(percents).toEqual([50]);
  consoleError.mockRestore();
});
