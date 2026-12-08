import React from 'react';
import {Text} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SyncConflictComparison from './SyncConflictComparison';
import connectionsReducer from '../../connections/connections.slice';
import spotReducer from '../../spots/spots.slice';
import projectReducer from '../projects.slice';

const mockServer = {getDatasetSpots: jest.fn(), getDatasets: jest.fn()};

jest.mock('../../../services/network/useServerRequests', () => () => mockServer);

const makeSpot = (id, modifiedTimestamp) => ({properties: {id: id, modified_timestamp: modifiedTimestamp, name: 'Spot ' + id}});

// Dataset 12 holds Spots 1 and 2 on this device
const renderComparison = async ({isOnline = true} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        isOnline: {isConnected: isOnline, isInternetReachable: isOnline},
      },
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        datasets: {12: {id: 12, modified_timestamp: 9, name: 'Dataset', spotIds: [1, 2]}},
        project: {id: 1},
      },
      spot: {
        ...spotReducer(undefined, {type: 'init'}),
        spots: {1: makeSpot(1, 5), 2: {properties: {...makeSpot(2, 9).properties, notes: 'Fault gouge'}}},
      },
      user: {encoded_login: 'login'},
    },
    reducer: combineReducers({
      connections: connectionsReducer,
      project: projectReducer,
      spot: spotReducer,
      user: (state = {}) => state,
    }),
  });
  let renderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(<Provider store={store}><SyncConflictComparison datasetId={'12'}/></Provider>);
  });
  // Nested Text, as a group's title is, joined into the line it reads as
  const getText = node => (typeof node === 'string' ? node
    : [node.props.children].flat().map(child => (child?.props ? getText(child) : child ?? '')).join(''));
  return renderer.root.findAllByType(Text).filter(node => node.parent?.type !== Text).map(getText);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockServer.getDatasets.mockResolvedValue({datasets: [{id: 12, modified_timestamp: 7}]});
});

// A row is its label, then this device's side, then the server's
const expectRow = (lines, label, deviceText, serverText) => {
  const i = lines.indexOf(label);
  expect(i).toBeGreaterThan(-1);
  expect(lines.slice(i, i + 3)).toEqual([label, deviceText, serverText]);
};

// The new Spot is only here, the changed one differs, and the one deleted here is only on the server
it('lays out what differs with this device on the left and the server on the right', async () => {
  const serverSpot2 = makeSpot(2, 7);
  serverSpot2.properties.notes = 'Fault gouge, red';
  serverSpot2.properties.orientation_data = [{}, {}];
  mockServer.getDatasetSpots.mockResolvedValue({features: [serverSpot2, makeSpot(3, 5)]});
  const lines = await renderComparison();
  expect(mockServer.getDatasetSpots).toHaveBeenCalledWith('12', 'login');
  expectRow(lines, '', 'This Device', 'Server');
  expectRow(lines, 'Spots', '2', '2');
  expect(lines).toContain('Spots only on one side');
  expect(lines).toEqual(expect.arrayContaining(['Spot 1', 'Spot 3']));
  expect(lines.indexOf('Spot 3')).toBe(lines.indexOf('Spot 1') + 1);
  expect(lines).toContain('1 Spot differs');
  // The Spot's name on its own, then when either copy last changed, the newer marked
  const spotIndex = lines.indexOf('Spot 2');
  expect(lines.slice(spotIndex, spotIndex + 4)).toEqual(['Spot 2', 'Last changed',
    expect.stringMatching(/ \(newer\)$/), expect.not.stringContaining('newer')]);
  expectRow(lines, 'Notes', '"Fault gouge"', '"Fault gouge, red"');
  expectRow(lines, 'Measurements', 'nothing', '2 entries');
});

it('says when the server no longer has the dataset', async () => {
  mockServer.getDatasets.mockResolvedValue({datasets: []});
  const lines = await renderComparison();
  expect(mockServer.getDatasetSpots).not.toHaveBeenCalled();
  expect(lines).toEqual(['This dataset has been deleted on the server.']);
});

it('says when the server\'s copy could not be fetched', async () => {
  mockServer.getDatasets.mockRejectedValue('Network timeout');
  const lines = await renderComparison();
  expect(lines).toEqual(['Couldn\'t get the server\'s copy to compare: Network timeout']);
});

// The conflict list already asks for a connection
it('shows nothing and asks the server nothing offline', async () => {
  const lines = await renderComparison({isOnline: false});
  expect(mockServer.getDatasets).not.toHaveBeenCalled();
  expect(lines).toEqual([]);
});
