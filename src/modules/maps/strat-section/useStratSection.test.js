import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useStratSection from './useStratSection';
import connectionsReducer from '../../connections/connections.slice';
import homeReducer from '../../home/home.slice';
import projectReducer from '../../project/projects.slice';
import spotReducer from '../../spots/spots.slice';
import userReducer from '../../user/userProfile.slice';
import mapReducer from '../maps.slice';

const mockToastShow = jest.fn();
jest.mock('react-native-toast-notifications', () => ({useToast: () => ({show: mockToastShow})}));

const SECTION_ID = 9;
const holder = {properties: {id: 100, name: 'Section', sed: {strat_section: {strat_section_id: SECTION_ID}}}};
const makeInterval = (id, minY, maxY) => ({
  geometry: {coordinates: [[[0, minY], [0, maxY], [10, maxY], [10, minY], [0, minY]]], type: 'Polygon'},
  properties: {id: id, name: 'Interval ' + id, strat_section_id: SECTION_ID,
    surface_feature: {surface_feature_type: 'strat_interval'}},
  type: 'Feature',
});
const makePoint = (id, y) => (
  {geometry: {coordinates: [5, y], type: 'Point'}, properties: {id: id, strat_section_id: SECTION_ID}, type: 'Feature'});

const renderHook = (sectionType, spots) => {
  const store = configureStore({
    preloadedState: {
      map: {...mapReducer(undefined, {type: 'init'}), stratSection: {section_type: sectionType}},
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        activeDatasetsIds: [12],
        datasets: {12: {id: 12, spotIds: spots.map(spot => spot.properties.id)}},
        project: {id: 1},
      },
      spot: {...spotReducer(undefined, {type: 'init'}),
        spots: Object.fromEntries(spots.map(spot => [spot.properties.id, spot]))},
    },
    reducer: combineReducers({connections: connectionsReducer, home: homeReducer, map: mapReducer,
      project: projectReducer, spot: spotReducer, user: userReducer}),
  });
  let hookApi;
  const Probe = () => {
    hookApi = useStratSection();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  // Deletes an interval, giving its Undo
  const deleteInterval = (id) => {
    mockToastShow.mockClear();
    ReactTestRenderer.act(() => hookApi.deleteInterval(store.getState().spot.spots[id]));
    const {onUndo} = mockToastShow.mock.calls[0][1].data;
    return () => ReactTestRenderer.act(() => onUndo());
  };
  const getGeometries = () => Object.fromEntries(
    Object.values(store.getState().spot.spots).map(spot => [spot.properties.id, spot.geometry]));
  return {deleteInterval, getGeometries};
};

// Of different heights, so one put back in another's place would show. A point sits beside B and one beside C.
describe.each([
  ['a section', undefined, [[1, 0, 10], [2, 10, 25], [3, 25, 45], [4, 45, 50]], [12, 30]],
  ['a core', 'core', [[1, -10, 0], [2, -25, -10], [3, -45, -25], [4, -50, -45]], [-12, -30]],
])('undoing an interval delete on %s', (name, sectionType, intervals, [besideB, besideC]) => {
  const spots = [holder, ...intervals.map(interval => makeInterval(...interval)), makePoint(5, besideB), makePoint(6, besideC)];

  it('makes room for it again', () => {
    const {deleteInterval, getGeometries} = renderHook(sectionType, spots);
    const before = getGeometries();
    const undo = deleteInterval(2);
    expect(getGeometries()[3]).not.toEqual(before[3]);
    undo();
    expect(getGeometries()).toEqual(before);
  });

  it.each([['last', [1, 0]], ['first', [0, 1]]])('puts two back with the %s deleted undone first', (_, order) => {
    const {deleteInterval, getGeometries} = renderHook(sectionType, spots);
    const before = getGeometries();
    const undos = [deleteInterval(3), deleteInterval(1)];
    order.forEach(i => undos[i]());
    expect(getGeometries()).toEqual(before);
  });

  it('puts one back against those left when another stays deleted', () => {
    const {deleteInterval, getGeometries} = renderHook(sectionType, spots);
    const undo = deleteInterval(3);
    deleteInterval(1);
    undo();
    const ys = id => getGeometries()[id].coordinates[0].map(([, y]) => Math.abs(y));
    expect([2, 3, 4].map(id => [Math.min(...ys(id)), Math.max(...ys(id))])).toEqual([[0, 15], [15, 35], [35, 40]]);
  });
});
