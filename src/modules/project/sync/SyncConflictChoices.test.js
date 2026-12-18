import React from 'react';
import {Platform, Text} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SyncConflictChoices from './SyncConflictChoices';
import {MISSING_PROJECT_STATUS} from '../../connections/connections.constants';
import connectionsReducer from '../../connections/connections.slice';
import spotReducer from '../../spots/spots.slice';
import projectReducer from '../projects.slice';

const mockAlert = jest.fn();
const mockDeleteDataset = jest.fn();
const mockKeepDeviceConflict = jest.fn();
const mockKeepDeviceSpots = jest.fn();
const mockKeepServerConflict = jest.fn();
const mockKeepServerSpots = jest.fn();
const mockKeepBothParts = jest.fn();
const mockKeepDevicePart = jest.fn();
let mockIsReadOnly;

jest.mock('../../../shared/ui/alert', () => (...args) => mockAlert(...args));
jest.mock('../../../services/files/useDownload', () => () => ({keepServerConflict: mockKeepServerConflict}));
jest.mock('../../../services/files/useUpload', () => () => ({keepDeviceConflict: mockKeepDeviceConflict}));
jest.mock('../datasets/useDeleteDataset', () => () => ({
  deleteDataset: mockDeleteDataset,
  getDatasetDeleteCheck: () => ({readOnlyMessage: null}),
}));
jest.mock('../useProject', () => () => ({isReadOnlyDataset: () => mockIsReadOnly}));
jest.mock('../../../services/device/useDevice', () => () => ({deleteProfileImageFile: jest.fn()}));
jest.mock('./useSpotConflicts', () => () => (
  {keepDeviceSpots: mockKeepDeviceSpots, keepServerSpots: mockKeepServerSpots}));
jest.mock('./useProjectConflicts', () => () => (
  {keepBothParts: mockKeepBothParts, keepDevicePart: mockKeepDevicePart, keepServerPart: jest.fn()}));
// Tested on their own
jest.mock('./SyncConflictComparison', () => ({
  __esModule: true,
  default: () => null,
  getProjectPartTitle: () => 'Part',
  ProjectPartComparison: () => null,
  SpotConflictComparison: () => null,
}));

// Spot conflicts found by merging dataset 13: Spot 5 changed on both sides, Spot 6 deleted on the server
const SPOT_CONFLICTS = [
  {datasetId: 13, serverSpot: {properties: {id: 5, modified_timestamp: 9}, type: 'Feature'}, spotId: 5},
  {datasetId: 13, serverSpot: null, spotId: 6},
];

// By default dataset 12 changed here and on the server, so it can only be kept whole
const renderChoices = (onLastResolved, {
  conflictedDatasetIds = ['12'], conflictedProjectParts = [], conflictedSpots = [], isAutoSyncing = false,
  isOnline = true, missingProjectStatus = null,
} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        conflictedDatasetIds: conflictedDatasetIds,
        conflictedProjectParts: conflictedProjectParts,
        conflictedSpots: conflictedSpots,
        isAutoSyncing: isAutoSyncing,
        isOnline: {isConnected: isOnline, isInternetReachable: isOnline},
        lastSyncedDatasetTimestamps: {12: 4},
        missingProjectStatus: missingProjectStatus,
      },
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        datasets: {12: {id: 12, name: 'Dataset', spotIds: []}, 13: {id: 13, name: 'Second Dataset', spotIds: [5, 6]}},
        project: {description: {project_name: 'Field Project'}, id: 1, reports: [{id: 'memo-1', subject: 'Here'}]},
      },
    },
    reducer: combineReducers({connections: connectionsReducer, project: projectReducer, spot: spotReducer}),
  });
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <Provider store={store}>
        <SyncConflictChoices onLastResolved={onLastResolved}/>
      </Provider>,
    );
  });
  return {renderer, store};
};

const findButtons = (renderer, title) => renderer.root.findAll(
  node => node.props.title === title && typeof node.props.onPress === 'function');

const press = async (renderer, title, index = 0) => {
  const button = findButtons(renderer, title)[index];
  await ReactTestRenderer.act(async () => {
    await button.props.onPress();
  });
};

// Answers the deleted-on-the-server question with the button given
const answerWith = text => mockAlert.mockImplementation((title, message, buttons) => (
  buttons.find(button => button.text === text).onPress()
));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsReadOnly = false;
  mockDeleteDataset.mockResolvedValue(true);
  mockKeepServerConflict.mockResolvedValue(false);
});

describe('parts of the project', () => {
  const memoPart = {device: {id: 'memo-1'}, id: 'memo-1', server: {id: 'memo-1', subject: 'There'}, type: 'memo'};
  const namePart = {device: 'North', key: 'project_name', server: 'South', type: 'description'};

  const renderParts = (onLastResolved = jest.fn()) => (
    renderChoices(onLastResolved, {conflictedDatasetIds: [], conflictedProjectParts: [namePart, memoPart]}).renderer);

  // A memo is an item two copies of can stand side by side; a project has one name
  it('offers Keep Both only for an item both copies of can be kept', () => {
    const renderer = renderParts();
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(2);
    expect(findButtons(renderer, 'Keep Both')).toHaveLength(1);
  });

  it('doesn\'t offer Keep Both for an item deleted on one side', () => {
    const {renderer} = renderChoices(jest.fn(), {conflictedDatasetIds: [], conflictedProjectParts: [
      {...memoPart, server: undefined}]});
    expect(findButtons(renderer, 'Keep Both')).toHaveLength(0);
  });

  // The choice changed only this device, so the caller sends it
  it('keeps both and, as the last choice, says a sync is needed', async () => {
    const onLastResolved = jest.fn();
    const {renderer} = renderChoices(onLastResolved, {conflictedDatasetIds: [], conflictedProjectParts: [memoPart]});
    await press(renderer, 'Keep Both');
    expect(mockKeepBothParts).toHaveBeenCalledWith(memoPart);
    expect(onLastResolved).toHaveBeenCalledWith(true);
  });

  it('waits for the rest when there are more to choose', async () => {
    const onLastResolved = jest.fn();
    await press(renderParts(onLastResolved), 'Keep Device');
    expect(mockKeepDevicePart).toHaveBeenCalledWith(namePart);
    expect(onLastResolved).not.toHaveBeenCalled();
  });
});

it('keeps the server\'s copy without asking when the server still has it', async () => {
  mockKeepServerConflict.mockResolvedValue(true);
  const onLastResolved = jest.fn();
  const {renderer} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(mockAlert).not.toHaveBeenCalled();
  expect(onLastResolved).toHaveBeenCalled();
});

// Nothing is left on either side to come back as a conflict
it('deletes the dataset here too when the server\'s copy was deleted and the user chooses so', async () => {
  answerWith('Delete Here');
  const onLastResolved = jest.fn();
  const {renderer, store} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(mockDeleteDataset).toHaveBeenCalledWith(expect.objectContaining({id: 12}));
  expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
  expect(onLastResolved).toHaveBeenCalled();
});

it('uploads this device\'s copy when the server\'s was deleted and the user chooses so', async () => {
  answerWith('Upload This Copy');
  const onLastResolved = jest.fn();
  const {renderer} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(mockKeepDeviceConflict).toHaveBeenCalledWith('12');
  expect(mockDeleteDataset).not.toHaveBeenCalled();
  expect(onLastResolved).toHaveBeenCalled();
});

it('leaves the conflict as it was when the user cancels', async () => {
  answerWith('Cancel');
  const onLastResolved = jest.fn();
  const {renderer, store} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(mockDeleteDataset).not.toHaveBeenCalled();
  expect(mockKeepDeviceConflict).not.toHaveBeenCalled();
  expect(store.getState().connections.conflictedDatasetIds).toEqual(['12']);
  expect(onLastResolved).not.toHaveBeenCalled();
});

// Delete would be refused, and the toast saying so would be hidden behind the modal
it('does not offer to delete a read only dataset', async () => {
  mockIsReadOnly = true;
  answerWith('Cancel');
  const {renderer} = renderChoices(jest.fn());
  await press(renderer, 'Keep Server');
  const buttons = mockAlert.mock.calls[0][2].map(button => button.text);
  expect(buttons).toEqual(['Cancel', 'Upload This Copy']);
  expect(mockAlert.mock.calls[0][1]).toContain('Dataset is read only.');
});

// Either choice needs the server, and offline it would end on a bare network error
it('asks for a connection before either choice can be made', () => {
  const {renderer} = renderChoices(jest.fn(), {isOnline: false});
  const buttons = renderer.root.findAll(node => ['Keep Device', 'Keep Server'].includes(node.props.title)
    && typeof node.props.onPress === 'function');
  expect(buttons.length).toBeGreaterThan(0);
  buttons.forEach(button => expect(button.props.disabled).toBe(true));
  const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
  expect(texts.some(text => text.includes('to resolve conflicts.'))).toBe(true);
});

describe('Spots changed on both sides', () => {
  const renderSpotChoices = onLastResolved => renderChoices(onLastResolved,
    {conflictedDatasetIds: [], conflictedSpots: SPOT_CONFLICTS});

  it('keeps one Spot\'s copy at a time', async () => {
    const onLastResolved = jest.fn();
    const {renderer} = renderSpotChoices(onLastResolved);
    await press(renderer, 'Keep Server', 1);
    expect(mockKeepServerSpots).toHaveBeenCalledWith([SPOT_CONFLICTS[1]]);
    expect(onLastResolved).not.toHaveBeenCalled();  // Spot 5 is still to choose
  });

  // Kept whole, one side or the other, the dataset takes its Spots with it
  it('leaves out the Spots of a dataset in conflict whole, asking about it once', () => {
    const {renderer} = renderChoices(jest.fn(), {conflictedDatasetIds: ['13'], conflictedSpots: SPOT_CONFLICTS});
    const dividers = renderer.root.findAll(node => node.props.dividerText === 'Dataset: Second Dataset'
      && typeof node.type === 'function');
    expect(dividers).toHaveLength(1);
    expect(findButtons(renderer, 'Keep Device for All Spots')).toEqual([]);
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(1);
  });

  // The choice changes only this device, so closing before the last one still sends it
  it('asks for a sync on closing once a Spot\'s copy was chosen', async () => {
    const {renderer, store} = renderSpotChoices(jest.fn());
    await press(renderer, 'Keep Device');
    expect(store.getState().connections.isManualSyncRequested).toBe(false);
    ReactTestRenderer.act(() => renderer.unmount());
    expect(store.getState().connections.isManualSyncRequested).toBe(true);
  });

  it('asks for no sync on closing with nothing chosen', () => {
    const {renderer, store} = renderSpotChoices(jest.fn());
    ReactTestRenderer.act(() => renderer.unmount());
    expect(store.getState().connections.isManualSyncRequested).toBe(false);
  });

  // The last choice leaves the sync to whatever shows the choices, so closing then asks for no second one
  it('keeps one side\'s copy of every Spot at once', async () => {
    const onLastResolved = jest.fn();
    const {renderer, store} = renderSpotChoices(onLastResolved);
    await press(renderer, 'Keep Device for All Spots');
    expect(mockKeepDeviceSpots).toHaveBeenCalledWith(SPOT_CONFLICTS);
    expect(onLastResolved).toHaveBeenCalledWith(true);
    ReactTestRenderer.act(() => renderer.unmount());
    expect(store.getState().connections.isManualSyncRequested).toBe(false);
  });

  it('offers to keep all only when there is more than one Spot', () => {
    const {renderer} = renderChoices(jest.fn(), {conflictedDatasetIds: [], conflictedSpots: [SPOT_CONFLICTS[0]]});
    expect(findButtons(renderer, 'Keep Device for All Spots')).toEqual([]);
  });

  // The server's copy was kept by the merge, so either choice changes only this device
  it('can be chosen offline', () => {
    const {renderer} = renderChoices(jest.fn(),
      {conflictedDatasetIds: [], conflictedSpots: SPOT_CONFLICTS, isOnline: false});
    findButtons(renderer, 'Keep Device').forEach(button => expect(button.props.disabled).toBe(false));
    const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
    expect(texts.some(text => text.includes('to resolve conflicts.'))).toBe(false);
  });
});

// Synced before and gone from the server: deleted there, maybe on purpose, so the user says what happens to it
describe('a project the server no longer has', () => {
  const renderMissingProject = onLastResolved => renderChoices(onLastResolved,
    {conflictedDatasetIds: [], missingProjectStatus: MISSING_PROJECT_STATUS.MISSING});

  // Only a sync sends it, and what it was synced with is kept until that sync finds the server still without it
  it('is uploaded again by the next sync when the user chooses so', async () => {
    const onLastResolved = jest.fn();
    const {renderer, store} = renderMissingProject(onLastResolved);
    await press(renderer, 'Upload It Again');
    const {connections} = store.getState();
    expect(connections.missingProjectStatus).toBe(MISSING_PROJECT_STATUS.UPLOAD_AGAIN);
    expect(connections.lastSyncedDatasetTimestamps).toEqual({12: 4});
    expect(onLastResolved).toHaveBeenCalledWith(true);
  });

  it('stops syncing when the user keeps it on this device', async () => {
    const onLastResolved = jest.fn();
    const {renderer, store} = renderMissingProject(onLastResolved);
    await press(renderer, 'Keep on This Device');
    expect(store.getState().connections.missingProjectStatus).toBe(MISSING_PROJECT_STATUS.KEPT_ON_DEVICE);
    expect(onLastResolved).toHaveBeenCalledWith(false);
  });

  // The web works on the server's copy, so it can't keep the project apart from the server: deleted there, it is
  // deleted here too
  describe('on the web', () => {
    const originalOS = Platform.OS;
    beforeEach(() => {
      Platform.OS = 'web';
    });
    afterEach(() => {
      Platform.OS = originalOS;
    });

    it('offers leaving it deleted, not keeping it', () => {
      const {renderer} = renderMissingProject(jest.fn());
      expect(findButtons(renderer, 'Upload It Again')).toHaveLength(1);
      expect(findButtons(renderer, 'Leave It Deleted')).toHaveLength(1);
      expect(findButtons(renderer, 'Keep on This Device')).toHaveLength(0);
    });

    it('deletes it here too once the user confirms', async () => {
      answerWith('Delete');
      const onLastResolved = jest.fn();
      const {renderer, store} = renderMissingProject(onLastResolved);
      await press(renderer, 'Leave It Deleted');
      expect(store.getState().project.project).toEqual({});
      expect(store.getState().connections.missingProjectStatus).toBeNull();
      expect(onLastResolved).toHaveBeenCalled();
    });

    // The question is left unanswered, as Cancel does
    it('keeps it when the user cancels', async () => {
      mockAlert.mockReset();
      const onLastResolved = jest.fn();
      const {renderer, store} = renderMissingProject(onLastResolved);
      await press(renderer, 'Leave It Deleted');
      expect(store.getState().project.project.id).toBe(1);
      expect(onLastResolved).not.toHaveBeenCalled();
    });
  });

  // The intro is about copies changed on both sides, which this isn't
  it('shows only the project\'s choice when nothing else is in conflict', () => {
    const {renderer} = renderMissingProject(jest.fn());
    const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
    expect(texts.some(text => text.includes('changed on both this device and the server'))).toBe(false);
    expect(texts.some(text => text.includes('no longer on the server'))).toBe(true);
  });
});

// A running sync can still find more conflicts, and is sending what a dataset's choice would send
it('waits for a running sync to finish before any choice can be made', () => {
  const {renderer} = renderChoices(jest.fn(), {conflictedSpots: SPOT_CONFLICTS, isAutoSyncing: true});
  const buttons = renderer.root.findAll(node => typeof node.props.title === 'string'
    && node.props.title.startsWith('Keep') && typeof node.props.onPress === 'function');
  expect(buttons.length).toBeGreaterThan(0);
  buttons.forEach(button => expect(button.props.disabled).toBe(true));
  const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
  expect(texts).toContain('Waiting for the sync to finish…');
});

it('stays unresolved when the delete is refused', async () => {
  answerWith('Delete Here');
  mockDeleteDataset.mockResolvedValue(false);
  const onLastResolved = jest.fn();
  const {renderer, store} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(store.getState().connections.conflictedDatasetIds).toEqual(['12']);
  expect(onLastResolved).not.toHaveBeenCalled();
});
