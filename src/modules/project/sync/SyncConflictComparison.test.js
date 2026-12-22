import React from 'react';
import {Text} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {getProjectPartTitle, ProjectPartComparison, SpotConflictComparison} from './SyncConflictComparison';
import {PROJECT_PART} from '../../../services/files/projectMerge.helpers';
import connectionsReducer from '../../connections/connections.slice';
import mapReducer from '../../maps/maps.slice';
import spotReducer from '../../spots/spots.slice';
import projectReducer from '../projects.slice';

const makeSpot = modifiedTimestamp => ({properties: {id: 2, modified_timestamp: modifiedTimestamp, name: 'Spot 2'}});

// Spot 2 in conflict, changed here at 9 with any properties given, beside the server's copy (null when deleted there)
const renderComparison = async (serverSpot, deviceProperties = {}) => {
  const store = configureStore({
    preloadedState: {
      spot: {
        ...spotReducer(undefined, {type: 'init'}),
        spots: {2: {properties: {...makeSpot(9).properties, notes: 'Fault gouge', ...deviceProperties}}},
      },
    },
    reducer: combineReducers({
      connections: connectionsReducer,
      map: mapReducer,
      project: projectReducer,
      spot: spotReducer,
      user: (state = {}) => state,
    }),
  });
  let renderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <Provider store={store}>
        <SpotConflictComparison conflict={{datasetId: 12, serverSpot: serverSpot, spotId: 2}}/>
      </Provider>);
  });
  // Nested Text, as a group's title is, joined into the line it reads as
  const getText = node => (typeof node === 'string' ? node
    : [node.props.children].flat().map(child => (child?.props ? getText(child) : child ?? '')).join(''));
  return renderer.root.findAllByType(Text).filter(node => node.parent?.type !== Text).map(getText);
};

// A row is its label, then this device's side, then the server's
const expectRow = (lines, label, deviceText, serverText) => {
  const i = lines.indexOf(label);
  expect(i).toBeGreaterThan(-1);
  expect(lines.slice(i, i + 3)).toEqual([label, deviceText, serverText]);
};

it('lays out what differs with this device on the left and the server on the right', async () => {
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'Fault gouge, red';
  serverSpot2.properties.orientation_data = [{}, {}];
  const lines = await renderComparison(serverSpot2);
  // The Spot's name on its own, then when either copy last changed, the newer marked
  expect(lines.slice(0, 7)).toEqual(['', 'This Device', 'Server', 'Spot 2', 'Last changed',
    expect.stringMatching(/ \(newer\)$/), expect.not.stringContaining('newer')]);
  expectRow(lines, 'Notes', 'Fault gouge', 'Fault gouge, red');
  expectRow(lines, 'Measurements', 'Empty', '2 entries');
});

it('says when the server\'s copy was deleted, comparing nothing with it', async () => {
  const lines = await renderComparison(null);
  expect(lines.slice(3)).toEqual(['Spot 2', 'Last changed', expect.any(String), 'Deleted']);
});

// A conflict inside a measurement shows the values that differ, under the measurement's name on each side, so they read
// as one measurement even when its name is what changed
// Fields and choices go by their labels in the measurement's own form: feature_type is labeled differently by each
it('groups the values that differ inside a measurement under its name, leaving out the rest of it', async () => {
  const planar = {dip: 30, feature_type: 'fault', id: 'p1', label: 'Fault', strike: 120, type: 'planar_orientation'};
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'Fault gouge';
  serverSpot2.properties.orientation_data = [{...planar, feature_type: 'shear_zone', label: 'Shear Zone', strike: 125}];
  const lines = await renderComparison(serverSpot2, {orientation_data: [planar]});
  const titleIndex = lines.indexOf('Measurements');
  expect(lines.slice(titleIndex, titleIndex + 12)).toEqual(['Measurements', '', '',
    'Label', 'Fault', 'Shear Zone', 'Planar Feature Type', 'fault', 'shear zone', 'Strike', '120', '125']);
  expect(lines).not.toContain('Dip');
});

// Under one title, each measurement's values after its name, and two with the same name told apart by their places
it('heads several measurements once, telling apart two of the same name by their places', async () => {
  const first = {id: 'b1', label: 'Bedding', strike: 10};
  const second = {id: 'b2', label: 'Bedding', strike: 20};
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'Fault gouge';
  serverSpot2.properties.orientation_data = [{...first, strike: 11}, {...second, strike: 21}];
  const lines = await renderComparison(serverSpot2, {orientation_data: [first, second]});
  expect(lines.filter(line => line === 'Measurements')).toHaveLength(1);
  const titleIndex = lines.indexOf('Measurements');
  expect(lines.slice(titleIndex + 3, titleIndex + 15)).toEqual([
    'Label', 'Bedding (1 of 2)', 'Bedding (1 of 2)', 'Strike', '10', '11',
    'Label', 'Bedding (2 of 2)', 'Bedding (2 of 2)', 'Strike', '20', '21',
  ]);
});

// Only a value picked from a list goes by its label: typed text is shown as typed, even when it reads as a choice's name
it('shows typed text as typed, even where it matches a choice', async () => {
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'shear_zone';
  const lines = await renderComparison(serverSpot2, {notes: 'constructor'});
  expectRow(lines, 'Notes', 'constructor', 'shear_zone');
});

// Changed on both but only reordered, which loses no data whichever copy is kept
it('says when nothing entered differs between the two copies of a Spot', async () => {
  const first = {id: 'b1', label: 'Bedding', strike: 10};
  const second = {id: 'b2', label: 'Joint', strike: 20};
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'Fault gouge';
  serverSpot2.properties.orientation_data = [second, first];
  const lines = await renderComparison(serverSpot2, {orientation_data: [first, second]});
  expect(lines).toContain('Nothing entered differs. Either copy keeps the same data.');
  expect(lines).not.toContain('Measurements');
});

it('shows a measurement on only one side by its name, and the other as not having it', async () => {
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'Fault gouge';
  serverSpot2.properties.orientation_data = [{id: 'p1', label: 'Bedding', strike: 10}];
  const lines = await renderComparison(serverSpot2, {orientation_data: []});
  expectRow(lines, 'Label', 'Not in this copy', 'Bedding');
  expect(lines).not.toContain('Strike');
});

it('shows an image on only one side with its title, and the other as having no image', async () => {
  const serverSpot2 = makeSpot(7);
  serverSpot2.properties.notes = 'Fault gouge';
  serverSpot2.properties.images = [{id: 101, modified_timestamp: 7, title: 'Outcrop'}];
  const lines = await renderComparison(serverSpot2);
  expectRow(lines, 'Images', 'No image', 'Outcrop');
});

describe('a part of the project', () => {
  const tag = {id: 'tag-1', name: 'Fault zone', spots: [1, 2], type: 'geologic_unit'};

  // This device's side is read from the open project, which holds the tag given
  const renderPart = async (part, deviceTag = tag) => {
    const store = configureStore({
      preloadedState: {project: {...projectReducer(undefined, {type: 'init'}), project: {id: 1, tags: [deviceTag]}}},
      reducer: combineReducers({project: projectReducer}),
    });
    let renderer;
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<Provider store={store}><ProjectPartComparison part={part}/></Provider>);
    });
    return renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
  };

  it('names it as the conflict screen shows it', () => {
    expect(getProjectPartTitle({device: tag, id: 'tag-1', type: PROJECT_PART.TAG})).toBe('Geologic unit: Fault zone');
    expect(getProjectPartTitle({id: '2026-12-17T15:00:00.000Z', type: PROJECT_PART.DAILY_NOTE}))
      .toBe('Daily note, Dec 17, 2026');
  });

  // Ids say nothing to the user choosing between two copies
  it('shows what differs, counting a tag\'s Spots', async () => {
    const lines = await renderPart({id: 'tag-1', server: {...tag, name: 'Main fault', spots: [1]}, type: PROJECT_PART.TAG});
    expect(lines).toEqual(expect.arrayContaining(['Fault zone', 'Main fault', '2 Spots', '1 Spot']));
  });

  it('says which side deleted it', async () => {
    const lines = await renderPart({id: 'tag-1', server: undefined, type: PROJECT_PART.TAG});
    expect(lines).toEqual(expect.arrayContaining(['Changed', 'Deleted']));
  });
});
