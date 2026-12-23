import React from 'react';
import {Platform, Text} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SyncConflictChoices from './SyncConflictChoices';
import {makeServerCopies} from '../../../../jest/serverCopies';
import {compareDatasetsWithServer, selectConflictCount} from '../../../services/files/syncConflicts.helpers';
import {MISSING_PROJECT_STATUS} from '../../connections/connections.constants';
import connectionsReducer from '../../connections/connections.slice';
import homeReducer, {setUnsavedEdit} from '../../home/home.slice';
import mapReducer from '../../maps/maps.slice';
import spotReducer, {restoredSpots} from '../../spots/spots.slice';
import projectReducer from '../projects.slice';

const mockAlert = jest.fn();
const mockDeleteDataset = jest.fn();
const mockKeepChosenFeatures = jest.fn();
const mockUploadDatasetAgain = jest.fn();
const mockKeepDeviceSpots = jest.fn();
const mockSettleIfBackOnServer = jest.fn();
const mockKeepServerSpots = jest.fn();
const mockKeepBothParts = jest.fn();
const mockKeepDevicePart = jest.fn();
let mockIsReadOnly;

jest.mock('../../../shared/ui/alert', () => (...args) => mockAlert(...args));
jest.mock('../../../services/files/useUpload', () => () => (
  {settleIfBackOnServer: mockSettleIfBackOnServer, uploadDatasetAgain: mockUploadDatasetAgain}));
jest.mock('../datasets/useDeleteDataset', () => () => ({
  deleteDataset: mockDeleteDataset,
  getDatasetDeleteCheck: () => ({readOnlyMessage: null}),
}));
jest.mock('../useProject', () => () => ({isReadOnlyDataset: () => mockIsReadOnly}));
jest.mock('../../../services/device/useDevice', () => () => ({deleteProfileImageFile: jest.fn()}));
jest.mock('./useSpotConflicts', () => () => (
  {keepChosenFeatures: mockKeepChosenFeatures, keepDeviceSpots: mockKeepDeviceSpots,
    keepServerSpots: mockKeepServerSpots}));
jest.mock('./useProjectConflicts', () => () => (
  {keepBothParts: mockKeepBothParts, keepDevicePart: mockKeepDevicePart, keepServerPart: jest.fn()}));
// Tested on their own, but for the comparison of a Spot, which shows the choices for its features
jest.mock('./SyncConflictComparison', () => ({
  getProjectPartTitle: () => 'Part',
  ProjectPartComparison: () => null,
  DatasetNameComparison: jest.requireActual('./SyncConflictComparison').DatasetNameComparison,
  SpotConflictComparison: jest.requireActual('./SyncConflictComparison').SpotConflictComparison,
}));

// Spot conflicts found by merging dataset 13: Spot 5 changed on both sides, Spot 6 deleted on the server
const SPOT_CONFLICTS = [
  {datasetId: 13, serverSpot: {properties: {id: 5, modified_timestamp: 9}, type: 'Feature'}, spotId: 5},
  {datasetId: 13, serverSpot: null, spotId: 6},
];

const DEVICE_SPOTS = {
  5: {properties: {id: 5, modified_timestamp: 7}, type: 'Feature'},
  6: {properties: {id: 6, modified_timestamp: 7}, type: 'Feature'},
};

// By default dataset 12 changed here and was deleted on the server, so it can only be kept whole
const renderChoices = (onLastResolved, {
  conflictedDatasetDeletes = [], conflictedDatasetIds = ['12'], conflictedDatasetNames = [], conflictedProjectParts = [],
  conflictedSpots = [], isAutoSyncing = false, isOnline = true, missingProjectStatus = null, projectState = {}, spots = DEVICE_SPOTS,
} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        conflictedDatasetDeletes: conflictedDatasetDeletes,
        conflictedDatasetIds: conflictedDatasetIds,
        conflictedDatasetNames: conflictedDatasetNames,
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
        ...projectState,
      },
      spot: {...spotReducer(undefined, {type: 'init'}), spots: spots},
    },
    reducer: combineReducers({connections: connectionsReducer, home: homeReducer, map: mapReducer,
      project: projectReducer, spot: spotReducer}),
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

// Answers the question asked before a delete with the button given
const answerWith = text => mockAlert.mockImplementation((title, message, buttons) => (
  buttons.find(button => button.text === text).onPress?.()
));

beforeEach(() => {
  jest.clearAllMocks();
  mockIsReadOnly = false;
  mockDeleteDataset.mockResolvedValue(true);
  mockSettleIfBackOnServer.mockResolvedValue(false);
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

// Dataset 12
describe('a dataset the server no longer has', () => {
  const getTexts = renderer => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));

  it('is uploaded again when the user chooses so', async () => {
    const onLastResolved = jest.fn();
    const {renderer} = renderChoices(onLastResolved);
    await press(renderer, 'Upload It Again');
    expect(mockUploadDatasetAgain).toHaveBeenCalledWith('12');
    expect(mockDeleteDataset).not.toHaveBeenCalled();
    expect(onLastResolved).toHaveBeenCalled();
  });

  // Nothing is left on either side to come back as a conflict
  it('is deleted here too once the user confirms it', async () => {
    answerWith('Delete');
    const onLastResolved = jest.fn();
    const {renderer, store} = renderChoices(onLastResolved);
    await press(renderer, 'Delete Here Too');
    expect(mockAlert.mock.calls[0][1]).toContain('Dataset and its 0 Spots will be deleted from this device');
    expect(mockDeleteDataset).toHaveBeenCalledWith(expect.objectContaining({id: 12}));
    expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
    expect(onLastResolved).toHaveBeenCalled();
  });

  // Deleting it here would then delete it there too with the next sync
  it('is not deleted here when it has been put back on the server meanwhile', async () => {
    mockSettleIfBackOnServer.mockResolvedValue(true);
    answerWith('Delete');
    const onLastResolved = jest.fn();
    const {renderer} = renderChoices(onLastResolved);
    await press(renderer, 'Delete Here Too');
    expect(mockDeleteDataset).not.toHaveBeenCalled();
    expect(onLastResolved).toHaveBeenCalled();
  });

  it('stays in conflict when the user cancels', async () => {
    answerWith('Cancel');
    const onLastResolved = jest.fn();
    const {renderer, store} = renderChoices(onLastResolved);
    await press(renderer, 'Delete Here Too');
    expect(mockDeleteDataset).not.toHaveBeenCalled();
    expect(store.getState().connections.conflictedDatasetIds).toEqual(['12']);
    expect(onLastResolved).not.toHaveBeenCalled();
  });

  it('stays in conflict when the delete is refused', async () => {
    answerWith('Delete');
    mockDeleteDataset.mockResolvedValue(false);
    const onLastResolved = jest.fn();
    const {renderer, store} = renderChoices(onLastResolved);
    await press(renderer, 'Delete Here Too');
    expect(store.getState().connections.conflictedDatasetIds).toEqual(['12']);
    expect(onLastResolved).not.toHaveBeenCalled();
  });

  // Delete would be refused, and the toast saying so would be hidden behind the modal
  it('says why it can\'t be deleted when read only, offering only the upload', () => {
    mockIsReadOnly = true;
    const {renderer} = renderChoices(jest.fn());
    expect(findButtons(renderer, 'Upload It Again')).not.toHaveLength(0);
    expect(findButtons(renderer, 'Delete Here Too')).toEqual([]);
    expect(getTexts(renderer).some(text => text.includes('can\'t be deleted here: Dataset is read only.'))).toBe(true);
  });

  // The server changed nothing of it but its delete
  it('is not said to have changed on both sides, as a Spot beside it is', () => {
    const isIntroShown = renderer => getTexts(renderer).some(text => text.includes('changed on both this device'));
    expect(isIntroShown(renderChoices(jest.fn()).renderer)).toBe(false);
    expect(isIntroShown(renderChoices(jest.fn(), {conflictedSpots: SPOT_CONFLICTS}).renderer)).toBe(true);
  });

  // Either choice needs the server, and offline it would end on a bare network error
  it('asks for a connection before either choice can be made', () => {
    const {renderer} = renderChoices(jest.fn(), {isOnline: false});
    const buttons = ['Upload It Again', 'Delete Here Too'].flatMap(title => findButtons(renderer, title));
    expect(buttons).not.toHaveLength(0);
    buttons.forEach(button => expect(button.props.disabled).toBe(true));
    expect(getTexts(renderer).some(text => text.includes('to resolve conflicts.'))).toBe(true);
  });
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

  // Uploaded or deleted whole, the dataset takes its Spots with it
  it('leaves out the Spots of a dataset in conflict whole, asking about it once', () => {
    const {renderer} = renderChoices(jest.fn(), {conflictedDatasetIds: ['13'], conflictedSpots: SPOT_CONFLICTS});
    const dividers = renderer.root.findAll(node => node.props.dividerText === 'Dataset: Second Dataset'
      && typeof node.type === 'function');
    expect(dividers).toHaveLength(1);
    expect(findButtons(renderer, 'Keep Device for Dataset')).toEqual([]);
    expect(findButtons(renderer, 'Keep Device')).toEqual([]);
    expect(findButtons(renderer, 'Upload It Again')).toHaveLength(1);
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
  it('keeps one side\'s copy of every Spot in a dataset at once', async () => {
    const onLastResolved = jest.fn();
    const {renderer, store} = renderSpotChoices(onLastResolved);
    await press(renderer, 'Keep Device for Dataset');
    expect(mockKeepDeviceSpots).toHaveBeenCalledWith(SPOT_CONFLICTS);
    expect(onLastResolved).toHaveBeenCalledWith(true);
    ReactTestRenderer.act(() => renderer.unmount());
    expect(store.getState().connections.isManualSyncRequested).toBe(false);
  });

  // Spot 7 is in conflict in dataset 12, so settling dataset 13 leaves it, and a dataset with one Spot needs no pair
  it('leaves the Spots in other datasets to choose', async () => {
    const onLastResolved = jest.fn();
    const otherConflict = {datasetId: 12, serverSpot: {properties: {id: 7, modified_timestamp: 9}, type: 'Feature'}, spotId: 7};
    const {renderer} = renderChoices(onLastResolved,
      {conflictedDatasetIds: [], conflictedSpots: [...SPOT_CONFLICTS, otherConflict]});
    expect(findButtons(renderer, 'Keep Server for Dataset')).toHaveLength(1);
    await press(renderer, 'Keep Server for Dataset');
    expect(mockKeepServerSpots).toHaveBeenCalledWith(SPOT_CONFLICTS);
    expect(onLastResolved).not.toHaveBeenCalled();
  });

  it('offers to keep all only when there is more than one Spot', () => {
    const {renderer} = renderChoices(jest.fn(), {conflictedDatasetIds: [], conflictedSpots: [SPOT_CONFLICTS[0]]});
    expect(findButtons(renderer, 'Keep Device for Dataset')).toEqual([]);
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
    && /^(Delete|Keep|Upload)/.test(node.props.title) && typeof node.props.onPress === 'function');
  expect(buttons.length).toBeGreaterThan(0);
  buttons.forEach(button => expect(button.props.disabled).toBe(true));
  const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
  expect(texts).toContain('Waiting for the sync to finish…');
});

// Spot 6 was deleted on the server, then here too before the user chose, so neither side has a copy left to keep
// Saved after a choice, they would go over the copy just chosen
it('waits for unsaved changes elsewhere before any choice can be made, and says so', () => {
  const {renderer, store} = renderChoices(jest.fn(), {conflictedSpots: SPOT_CONFLICTS});
  const getChoices = () => ['Upload It Again', 'Delete Here Too', 'Keep Device', 'Keep Server']
    .flatMap(title => findButtons(renderer, title));
  const getMessages = () => renderer.root.findAllByType(Text)
    .filter(node => [node.props.children].flat().join('').includes('unsaved changes'));
  const setUnsaved = isUnsaved => ReactTestRenderer.act(() => {
    store.dispatch(setUnsavedEdit({id: 'page', isUnsaved: isUnsaved}));
  });
  expect(getChoices().some(button => button.props.disabled)).toBe(false);
  expect(getMessages()).toHaveLength(0);
  setUnsaved(true);
  expect(getChoices().every(button => button.props.disabled)).toBe(true);
  expect(getMessages()).toHaveLength(1);
  setUnsaved(false);
  expect(getChoices().some(button => button.props.disabled)).toBe(false);
});

describe('a Spot in conflict deleted on both sides', () => {
  const {6: deletedSpot, ...spotsLeft} = DEVICE_SPOTS;

  it('leaves nothing to choose', () => {
    const {renderer, store} = renderChoices(jest.fn(),
      {conflictedDatasetIds: [], conflictedSpots: [SPOT_CONFLICTS[1]], spots: spotsLeft});
    expect(findButtons(renderer, 'Keep Device')).toEqual([]);
    expect(selectConflictCount(store.getState())).toBe(0);
  });

  it('leaves the other Spots to choose, the last of which ends the choices', async () => {
    const onLastResolved = jest.fn();
    const {renderer} = renderChoices(onLastResolved,
      {conflictedDatasetIds: [], conflictedSpots: SPOT_CONFLICTS, spots: spotsLeft});
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(1);
    await press(renderer, 'Keep Device');
    expect(onLastResolved).toHaveBeenCalledWith(true);
  });

  // Undoing the delete puts the Spot back as it was, still in conflict with its delete on the server
  it('is to choose again once its delete here is undone', () => {
    const {renderer, store} = renderChoices(jest.fn(),
      {conflictedDatasetIds: [], conflictedSpots: [SPOT_CONFLICTS[1]], spots: spotsLeft});
    ReactTestRenderer.act(() => {
      store.dispatch(restoredSpots({6: deletedSpot}));
    });
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(1);
  });
});

// Spot 5's name and notes changed on both sides, and its images only on the server
describe('a Spot with several features in conflict', () => {
  const makeSpot5 = (timestamp, properties) => ({properties: {id: 5, modified_timestamp: timestamp, ...properties}, type: 'Feature'});
  const conflict = {datasetId: 13, serverSpot: makeSpot5(9, {images: [{id: 50}], name: 'There', notes: 'Gray'}), spotId: 5};

  const renderSeveral = (onLastResolved = jest.fn(), device = {name: 'Here', notes: 'Red'}) => renderChoices(onLastResolved, {
    conflictedDatasetIds: [],
    conflictedSpots: [conflict],
    projectState: {
      expectedServerCopies: makeServerCopies({5: 1}, {5: makeSpot5(1, {name: 'Before', notes: 'Brown'})}),
    },
    spots: {5: makeSpot5(7, device)},
  });

  it('waits for a choice for each, which can be changed until the last', async () => {
    const onLastResolved = jest.fn();
    const {renderer} = renderSeveral(onLastResolved);
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(2);
    await press(renderer, 'Keep Device', 0);
    await press(renderer, 'Keep Server', 0);
    expect(mockKeepChosenFeatures).not.toHaveBeenCalled();
    expect(onLastResolved).not.toHaveBeenCalled();
    await press(renderer, 'Keep Device', 1);
    expect(mockKeepChosenFeatures).toHaveBeenCalledWith(conflict, {name: 'server', notes: 'device'});
    expect(onLastResolved).toHaveBeenCalledWith(true);
  });

  it('offers one copy for all of them at once', async () => {
    const {renderer} = renderSeveral();
    await press(renderer, 'Keep Server for All');
    expect(mockKeepServerSpots).toHaveBeenCalledWith([conflict]);
  });

  it('shows the features in conflict and no others', () => {
    const {renderer} = renderSeveral();
    const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
    expect(texts).toEqual(expect.arrayContaining(['Red', 'Gray', 'Everything else changed in this Spot is kept from both copies.']));
    expect(texts).not.toContain('Images');
  });

  // With the list gone from this device, each measurement changed there is still named above its own choice
  it('names each record of a list deleted here', () => {
    const [bedding, joint] = [{id: 'm1', label: 'Bedding', strike: 10}, {id: 'm2', label: 'Joint', strike: 20}];
    const {renderer} = renderChoices(jest.fn(), {
      conflictedDatasetIds: [],
      conflictedSpots: [{...conflict,
        serverSpot: makeSpot5(9, {orientation_data: [{...bedding, strike: 11}, {...joint, strike: 21}]})}],
      projectState: {
        expectedServerCopies: makeServerCopies({5: 1}, {5: makeSpot5(1, {orientation_data: [bedding, joint]})}),
      },
      spots: {5: makeSpot5(7, {})},
    });
    const texts = renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
    expect(texts.filter(text => ['Bedding', 'Joint'].includes(text))).toEqual(['Bedding', 'Joint']);
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(2);
  });

  it('has the one choice when only one feature is in conflict', () => {
    const {renderer} = renderSeveral(jest.fn(), {name: 'Here', notes: 'Brown'});
    expect(findButtons(renderer, 'Keep Device')).toHaveLength(1);
    expect(findButtons(renderer, 'Keep Device for All')).toEqual([]);
  });
});

// Dataset 14 was deleted here at 5, last synced at 4, and the server has it changed at 9
describe('a dataset deleted here and changed on the server', () => {
  const serverDataset = {id: 14, modified_timestamp: 9, name: 'Third Dataset'};
  const renderDeleted = onLastResolved => renderChoices(onLastResolved, {
    conflictedDatasetDeletes: [serverDataset],
    conflictedDatasetIds: [],
    isOnline: false,
    projectState: {deletedDatasetsToUpload: [{datasetId: 14, deletedTimestamp: 5}]},
  });
  const compare = store => compareDatasetsWithServer(store.getState(), [serverDataset],
    {isDatasetListReceived: true, projectId: 1});

  it('comes back down with the next sync when brought back', async () => {
    const onLastResolved = jest.fn();
    const {renderer, store} = renderDeleted(onLastResolved);
    await press(renderer, 'Bring It Back');
    expect(selectConflictCount(store.getState())).toBe(0);
    expect(onLastResolved).toHaveBeenCalledWith(true);
    expect(compare(store)).toMatchObject({deleteConflicts: [], deleteIdsToSend: [], toPull: [serverDataset]});
  });

  it('is deleted there by the next sync, as of now, once the user confirms it', async () => {
    answerWith('Delete');
    const onLastResolved = jest.fn();
    const {renderer, store} = renderDeleted(onLastResolved);
    await press(renderer, 'Delete There Too');
    expect(selectConflictCount(store.getState())).toBe(0);
    expect(onLastResolved).toHaveBeenCalledWith(true);
    expect(compare(store)).toMatchObject({deleteConflicts: [], deleteIdsToSend: [14], toPull: []});
    expect(store.getState().project.deletedDatasetsToUpload[0].deletedTimestamp).toBeGreaterThan(9);
  });

  it('stays in conflict when the user cancels', async () => {
    answerWith('Cancel');
    const onLastResolved = jest.fn();
    const {renderer, store} = renderDeleted(onLastResolved);
    await press(renderer, 'Delete There Too');
    expect(selectConflictCount(store.getState())).toBe(1);
    expect(onLastResolved).not.toHaveBeenCalled();
  });
});

// Dataset 13 is Second Dataset here and was given another name on the server
describe('a dataset name changed on both sides', () => {
  const nameConflict = {datasetId: 13, serverName: 'East Side'};
  const renderName = (onLastResolved = jest.fn(), options = {}) => renderChoices(onLastResolved,
    {conflictedDatasetIds: [], conflictedDatasetNames: [nameConflict], ...options});

  it('shows both names', () => {
    const texts = renderName().renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
    expect(texts).toEqual(expect.arrayContaining(['Name', 'Second Dataset', 'East Side']));
  });

  // Neither choice touches a Spot, and either is still to go up
  it.each([['Keep Device', 'Second Dataset'], ['Keep Server', 'East Side']])(
    'settles only the name with %s', async (title, name) => {
      const onLastResolved = jest.fn();
      const {renderer, store} = renderName(onLastResolved);
      const datasetBefore = store.getState().project.datasets[13];
      await press(renderer, title);
      const {connections, project} = store.getState();
      expect(project.datasets[13]).toMatchObject({name: name, spotIds: datasetBefore.spotIds});
      expect(project.datasets[13]).not.toBe(datasetBefore);
      expect(connections.conflictedDatasetNames).toEqual([]);
      expect(mockKeepDeviceSpots).not.toHaveBeenCalled();
      expect(mockKeepServerSpots).not.toHaveBeenCalled();
      expect(onLastResolved).toHaveBeenCalledWith(true);
    });

  it('is settled with the Spots of its dataset by the pair for the dataset', async () => {
    const onLastResolved = jest.fn();
    const {renderer, store} = renderName(onLastResolved, {conflictedSpots: [SPOT_CONFLICTS[0]]});
    await press(renderer, 'Keep Server for Dataset');
    expect(store.getState().project.datasets[13].name).toBe('East Side');
    expect(mockKeepServerSpots).toHaveBeenCalledWith([SPOT_CONFLICTS[0]]);
    expect(onLastResolved).toHaveBeenCalledWith(true);
  });

  it('counts as a choice of its own beside a Spot', async () => {
    const onLastResolved = jest.fn();
    const {renderer} = renderName(onLastResolved, {conflictedSpots: [SPOT_CONFLICTS[0]]});
    await press(renderer, 'Keep Device');
    expect(onLastResolved).not.toHaveBeenCalled();
  });
});
