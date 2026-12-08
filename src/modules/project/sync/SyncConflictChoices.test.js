import React from 'react';
import {Text} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SyncConflictChoices from './SyncConflictChoices';
import connectionsReducer from '../../connections/connections.slice';
import projectReducer from '../projects.slice';

const mockAlert = jest.fn();
const mockDeleteDataset = jest.fn();
const mockKeepDeviceConflict = jest.fn();
const mockKeepServerConflict = jest.fn();
let mockIsReadOnly;

jest.mock('../../../shared/ui/alert', () => (...args) => mockAlert(...args));
jest.mock('../../../services/files/useDownload', () => () => ({keepServerConflict: mockKeepServerConflict}));
jest.mock('../../../services/files/useUpload', () => () => ({keepDeviceConflict: mockKeepDeviceConflict}));
jest.mock('../datasets/useDeleteDataset', () => () => ({
  deleteDataset: mockDeleteDataset,
  getDatasetDeleteCheck: () => ({readOnlyMessage: null}),
}));
jest.mock('../useProject', () => () => ({isReadOnlyDataset: () => mockIsReadOnly}));
jest.mock('./SyncConflictComparison', () => () => null);  // Tested on its own

// Dataset 12 changed here and on the server
const renderChoices = (onLastResolved, {isOnline = true} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        conflictedDatasetIds: ['12'],
        isOnline: {isConnected: isOnline, isInternetReachable: isOnline},
        pendingUploadDatasetIds: [12],
      },
      project: {...projectReducer(undefined, {type: 'init'}), datasets: {12: {id: 12, name: 'Dataset', spotIds: []}}},
    },
    reducer: combineReducers({connections: connectionsReducer, project: projectReducer}),
  });
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Provider store={store}><SyncConflictChoices onLastResolved={onLastResolved}/></Provider>);
  });
  return {renderer, store};
};

const press = async (renderer, title) => {
  const button = renderer.root.findAll(node => node.props.title === title && typeof node.props.onPress === 'function')[0];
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

it('keeps the server\'s copy without asking when the server still has it', async () => {
  mockKeepServerConflict.mockResolvedValue(true);
  const onLastResolved = jest.fn();
  const {renderer} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(mockAlert).not.toHaveBeenCalled();
  expect(onLastResolved).toHaveBeenCalled();
});

// Nothing is left on either side to come back as a pending upload or a conflict
it('deletes the dataset here too when the server\'s copy was deleted and the user chooses so', async () => {
  answerWith('Delete Here');
  const onLastResolved = jest.fn();
  const {renderer, store} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(mockDeleteDataset).toHaveBeenCalledWith(expect.objectContaining({id: 12}));
  expect(store.getState().connections.conflictedDatasetIds).toEqual([]);
  expect(store.getState().connections.pendingUploadDatasetIds).toEqual([]);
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

it('stays unresolved when the delete is refused', async () => {
  answerWith('Delete Here');
  mockDeleteDataset.mockResolvedValue(false);
  const onLastResolved = jest.fn();
  const {renderer, store} = renderChoices(onLastResolved);
  await press(renderer, 'Keep Server');
  expect(store.getState().connections.conflictedDatasetIds).toEqual(['12']);
  expect(onLastResolved).not.toHaveBeenCalled();
});
