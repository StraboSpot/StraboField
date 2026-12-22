import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useProjectConflicts from './useProjectConflicts';
import {PROJECT_PART} from '../../../services/files/projectMerge.helpers';
import listenerMiddleware from '../../../store/listenerMiddleware';
import propagateModifiedTimestamps from '../../../store/propagateModifiedTimestamps';
import connectionsReducer from '../../connections/connections.slice';
import {CUSTOM_MAP_SOURCES} from '../../maps/custom-maps/customMaps.constants';
import mapReducer, {addedCustomMap} from '../../maps/maps.slice';
import spotReducer from '../../spots/spots.slice';
import projectReducer, {addedProjectFromServer} from '../projects.slice';

let mockStore;

jest.mock('../../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

const note = {date: '2026-12-14T15:00:00.000Z', notes: 'Clear here'};
const memo = {id: 'memo-1', modified_timestamp: 5, notes: 'Here', subject: 'Day 3'};

// The project name, a daily note and a memo, each changed here and on the server
const PARTS = {
  dailyNote: {device: note, id: note.date, server: {...note, notes: 'Windy there'}, type: PROJECT_PART.DAILY_NOTE},
  memo: {device: memo, id: 'memo-1', server: {...memo, notes: 'There'}, type: PROJECT_PART.MEMO},
  projectName: {device: 'North', key: 'project_name', server: 'South', type: PROJECT_PART.DESCRIPTION},
};

const renderHook = () => {
  mockStore = configureStore({
    middleware: getDefaultMiddleware => getDefaultMiddleware().prepend(listenerMiddleware.middleware),
    preloadedState: {
      connections: {...connectionsReducer(undefined, {type: 'init'}), conflictedProjectParts: Object.values(PARTS)},
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        project: {description: {daily_setup: [note], project_name: 'North'}, id: 1, modified_timestamp: 5,
          reports: [memo]},
      },
    },
    reducer: propagateModifiedTimestamps(combineReducers(
      {connections: connectionsReducer, map: mapReducer, project: projectReducer, spot: spotReducer})),
  });
  let hookApi;
  const Probe = () => {
    hookApi = useProjectConflicts();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={mockStore}><Probe/></Provider>);
  });
  return hookApi;
};

const choose = (choice) => {
  ReactTestRenderer.act(() => choice());
};

const getProject = () => mockStore.getState().project.project;
const getConflictTypes = () => mockStore.getState().connections.conflictedProjectParts.map(part => part.type);

// Another device finds the choice only by the project's timestamp moving, and this one sends it only if flagged
const expectSentAsAChange = () => {
  expect(getProject().modified_timestamp).toBeGreaterThan(5);
  expect(mockStore.getState().connections.isProjectSyncNeeded).toBe(true);
};

it('keeps this device\'s value as a change to send, though the value is the same', () => {
  const {keepDevicePart} = renderHook();
  choose(() => keepDevicePart(PARTS.projectName));
  expect(getProject().description.project_name).toBe('North');
  expectSentAsAChange();
  expect(getConflictTypes()).toEqual([PROJECT_PART.DAILY_NOTE, PROJECT_PART.MEMO]);
});

it('takes the server\'s value', () => {
  const {keepServerPart} = renderHook();
  choose(() => keepServerPart(PARTS.projectName));
  expect(getProject().description.project_name).toBe('South');
  expectSentAsAChange();
});

// The server keeps out what was deleted there until it forgets the delete
describe('keeping this device\'s copy of what the server deleted', () => {
  const getRestores = () => mockStore.getState().project.restoredDeletionsToUpload;

  it('has the server forget the delete of a memo', () => {
    const {keepDevicePart} = renderHook();
    choose(() => keepDevicePart({...PARTS.memo, server: undefined}));
    expect(getProject().reports).toEqual([memo]);
    expect(getRestores()).toEqual([{id: 'memo-1', type: 'report'}]);
  });

  it('has the server forget a Spot taken out of a tag there', () => {
    const {keepDevicePart} = renderHook();
    const tag = {id: 't1', name: 'Unit', spots: [1, 2]};
    choose(() => mockStore.dispatch(addedProjectFromServer({...getProject(), tags: [tag]})));
    choose(() => keepDevicePart({device: tag, id: 't1', server: {...tag, spots: [1]}, type: PROJECT_PART.TAG}));
    expect(getRestores()).toEqual([{id: 't1/2', type: 'tag_spot'}]);
  });

  it('has the server forget nothing when it still has the item', () => {
    const {keepDevicePart} = renderHook();
    choose(() => keepDevicePart(PARTS.memo));
    expect(getRestores()).toEqual([]);
  });
});

it('deletes the part here too when it was deleted on the server', () => {
  const {keepServerPart} = renderHook();
  choose(() => keepServerPart({...PARTS.memo, server: undefined}));
  expect(getProject().reports).toEqual([]);
});

it('shows the server\'s copy of a custom map once it is chosen', () => {
  const {keepServerPart} = renderHook();
  const map = {id: 'user/style', source: CUSTOM_MAP_SOURCES.MAPBOX_STYLES, title: 'Here'};
  choose(() => {
    mockStore.dispatch(addedProjectFromServer({...getProject(), other_maps: [map]}));
    mockStore.dispatch(addedCustomMap(map));
  });
  choose(() => keepServerPart(
    {device: map, id: map.id, server: {...map, title: 'There'}, type: PROJECT_PART.CUSTOM_MAP}));
  expect(mockStore.getState().map.customMaps[map.id].title).toBe('There');
});

describe('keeping both', () => {
  it('keeps the server\'s memo and this device\'s beside it as a copy', () => {
    const {keepBothParts} = renderHook();
    choose(() => keepBothParts(PARTS.memo));
    const [kept, copy] = getProject().reports;
    expect(kept).toEqual(PARTS.memo.server);
    expect(copy).toEqual(expect.objectContaining({notes: 'Here', subject: 'Day 3 (copy)'}));
    expect(copy.id).not.toBe('memo-1');
    expectSentAsAChange();
  });

  // Daily notes are told apart by their date
  it('dates this device\'s daily note a second after the server\'s', () => {
    const {keepBothParts} = renderHook();
    choose(() => keepBothParts(PARTS.dailyNote));
    expect(getProject().description.daily_setup).toEqual([
      PARTS.dailyNote.server, {...note, date: '2026-12-14T15:00:01.000Z'}]);
  });
});
