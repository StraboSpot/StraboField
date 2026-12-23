import React from 'react';
import {Text, View} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SyncModal from './SyncModal';
import {SYNC_STATUS, SYNC_STEP} from '../../connections/connections.constants';
import connectionsReducer, {
  finishedImageUpload,
  setConflictedProjectParts,
  setDatasetConflicts,
  startedImageUpload,
  updatedImageUploadPercent,
} from '../../connections/connections.slice';
import homeReducer from '../../home/home.slice';
import spotReducer from '../../spots/spots.slice';
import {BACKUP_ICON_NAMES, ICON_TYPE} from '../backup/backup.constants';
import projectReducer, {addedDataset} from '../projects.slice';

let mockStore;
const mockSyncProjectNow = jest.fn();

jest.mock('../../../services/network/useSync', () => () => ({
  backupStatusMessage: '',
  syncProjectNow: (...args) => mockSyncProjectNow(...args),
}));
jest.mock('../../../shared/ui/modals/ModalWrapper', () => props => props.children);
jest.mock('./SyncConflictChoices', () => () => null);
// Named, so which animation shows can be read off the screen
jest.mock('../../../utils/animations/LottieAnimations', () => {
  const {Text: MockText} = require('react-native');
  return ({type}) => <MockText>{'animation: ' + type}</MockText>;
});
jest.mock('../../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

// The sync the modal starts, held open until the test ends it: step(key) ends a step (a SYNC_STEP), finish(result)
// the sync
const holdSync = () => {
  const held = {};
  mockSyncProjectNow.mockImplementation(({onStepDone}) => new Promise((resolve) => {
    held.step = onStepDone;
    held.finish = resolve;
  }));
  return held;
};

const renderModal = async () => {
  mockStore = configureStore({
    reducer: combineReducers(
      {connections: connectionsReducer, home: homeReducer, project: projectReducer, spot: spotReducer}),
  });
  let renderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <Provider store={mockStore}><SyncModal autoStart closeModal={() => {}} isVisible/></Provider>);
  });
  return renderer;
};

const getLines = renderer => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));

// Each step of the checklist with its state, as said to a screen reader
const getStepStates = renderer => renderer.root.findAll(node => node.type === View
  && typeof node.props.accessibilityLabel === 'string').map(node => node.props.accessibilityLabel);

const act = callback => ReactTestRenderer.act(callback);

it('lists the steps as a checklist while it runs, each marked done, running or waiting', async () => {
  const sync = holdSync();
  const renderer = await renderModal();
  expect(getStepStates(renderer)).toEqual(
    ['Send changes: running', 'Upload images: waiting', 'Bring in changes: waiting']);
  await act(async () => sync.step(SYNC_STEP.SEND));
  expect(getStepStates(renderer)).toEqual(
    ['Send changes: done', 'Upload images: running', 'Bring in changes: waiting']);
  expect(getLines(renderer)).not.toContain('animation: complete');
});

// The checklist said how it went step by step; once it ends, what was done is what matters
it('shows what the sync did in place of the checklist once it ends, leaving out the steps that did nothing', async () => {
  const sync = holdSync();
  const renderer = await renderModal();
  await act(async () => {
    Object.values(SYNC_STEP).forEach(sync.step);
    mockStore.dispatch(addedDataset({id: 12, modified_timestamp: 1, name: 'Bedding'}));
    sync.finish({imageStatus: {success: 0}, receivedDatasetIds: [], sentDatasetIds: ['12'], status: SYNC_STATUS.DONE});
  });
  expect(getStepStates(renderer)).toEqual([]);
  const lines = getLines(renderer);
  expect(lines.filter(line => line === 'animation: complete')).toHaveLength(1);  // One for the sync, not one a step
  expect(lines).toContain('Sent changes in Bedding.');
  expect(lines.some(line => line.includes('image'))).toBe(false);
  expect(lines.some(line => line.includes('Brought in'))).toBe(false);
});

// Spots waiting for the user's choice mean the project isn't up to date, and are marked as needing attention
describe('a sync that leaves Spots in conflict', () => {
  const syncLeavingAConflict = async () => {
    const sync = holdSync();
    const renderer = await renderModal();
    await act(async () => {
      mockStore.dispatch(setDatasetConflicts({conflicts: [{serverSpot: {properties: {id: 1}}, spotId: 1}], datasetId: 12}));
      sync.finish({conflictCount: 1, imageStatus: {success: 0}, receivedDatasetIds: [], sentDatasetIds: [],
        status: SYNC_STATUS.DONE});
    });
    return renderer;
  };

  it('says nothing moved rather than that everything is up to date', async () => {
    const lines = getLines(await syncLeavingAConflict());
    expect(lines).toContain('Nothing new to send or bring in.');
    expect(lines).not.toContain('Everything was already up to date.');
  });

  it('marks the conflict line with the icon the status bar shows for a conflict', async () => {
    const renderer = await syncLeavingAConflict();
    expect(renderer.root.findAll(node => node.props.name === BACKUP_ICON_NAMES.CONFLICT
      && node.props.type === ICON_TYPE)).not.toHaveLength(0);
  });

  it('names the parts of the project left in conflict with the Spots', async () => {
    const sync = holdSync();
    const renderer = await renderModal();
    await act(async () => {
      mockStore.dispatch(setDatasetConflicts({conflicts: [{serverSpot: {properties: {id: 1}}, spotId: 1}], datasetId: 12}));
      mockStore.dispatch(setConflictedProjectParts([{key: 'project_name', type: 'description'}]));
      sync.finish({conflictCount: 2, status: SYNC_STATUS.DONE});
    });
    expect(getLines(renderer)).toContain('1 Spot and 1 part of the project changed here and on the server.');
  });
});

it('says the sync waits for unsaved changes, and asks for it to run after them', async () => {
  const sync = holdSync();
  const renderer = await renderModal();
  await act(async () => sync.finish({status: SYNC_STATUS.UNSAVED_EDITS}));
  expect(getLines(renderer)).toContain('You have unsaved changes. The sync will start once you save or discard them.');
  expect(mockStore.getState().connections.isSyncAfterEditsRequested).toBe(true);
});

// Whichever sync sends them, as the progress is the connections slice's rather than the hook's
it('shows how much of the batch of images has gone up under its step', async () => {
  const sync = holdSync();
  const renderer = await renderModal();
  await act(async () => sync.step(SYNC_STEP.SEND));
  await act(async () => {
    mockStore.dispatch(startedImageUpload(3));
    mockStore.dispatch(finishedImageUpload(true));
    mockStore.dispatch(updatedImageUploadPercent(43));
  });
  expect(getLines(renderer)).toContain('43% of 3 images');
  await act(async () => sync.finish({status: SYNC_STATUS.DONE}));
});
