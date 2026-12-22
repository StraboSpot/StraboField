import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import * as turf from '@turf/turf';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useMapEditor from './useMapEditor';
import projectReducer from '../../project/projects.slice';
import spotReducer from '../../spots/spots.slice';
import {MAP_MODES} from '../maps.constants';
import mapReducer from '../maps.slice';

jest.mock('./useMapDisplayedSpots', () => () => ({setDisplayedSpots: () => {}, setDisplayedSpotsWhileEditing: () => {}}));
jest.mock('./useMapDraw', () => () => ({drawFeatures: [], setDrawFeatures: () => {}}));
jest.mock('./useMapEditVertex', () => () => mockEditVertex);
jest.mock('./useMapSelectionModes', () => () => ({}));
jest.mock('../features/useMapFeaturesCalculated', () => () => mockFeaturesCalculated);
jest.mock('../../project/useProject', () => () => ({
  getDatasetIdFromSpotId: spotId => Object.values(mockState.project.datasets)
    .find(dataset => dataset.spotIds.includes(spotId))?.id,
  getTargetDatasetFromId: () => mockState.project.datasets.target,
}));

// jest.mock factories may only read variables prefixed with mock. Each test sets the two hooks' results.
let mockEditVertex;
let mockFeaturesCalculated;
const mockState = {
  project: {
    datasets: {
      copiedTo: {id: 'copiedTo', modified_timestamp: 0, spotIds: [1]},
      lineIn: {id: 'lineIn', modified_timestamp: 0, spotIds: [3]},
      target: {id: 'target', modified_timestamp: 0, spotIds: []},
    },
    project: {modified_timestamp: 0},
  },
};

const renderEditor = (preloadedState) => {
  const store = configureStore({
    preloadedState: preloadedState,
    reducer: {map: mapReducer, project: projectReducer, spot: spotReducer},
  });
  let hookApi;
  const Probe = () => {
    hookApi = useMapEditor({mapMode: MAP_MODES.EDIT, mapRef: {current: null}});
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {getHookApi: () => hookApi, store: store};
};

// Saving geometry never moves a Spot to the target dataset. A split line's new half goes in with its line, and only a
// new Spot with no dataset on record falls back to the target.
describe('saveEdits', () => {
  it('leaves every Spot in its dataset and files a split half with its line', () => {
    // Spot 1 is a copy given its first geometry, Spot 2 the new half of line 3, and Spot 4 a new Spot with no
    // dataset on record
    mockEditVertex = {
      clearEditing: () => {},
      getSplitLineDatasetId: spotId => (spotId === 2 ? 'lineIn' : undefined),
      spotEditing: {},
      spotsEdited: [1, 2, 3, 4].map(id => turf.point([-105, 40], {id: id})),
    };
    mockFeaturesCalculated = {};
    const {getHookApi, store} = renderEditor(mockState);
    ReactTestRenderer.act(() => getHookApi().saveEdits());

    const {datasets} = store.getState().project;
    expect(datasets.copiedTo.spotIds).toEqual([1]);
    expect(datasets.lineIn.spotIds).toEqual([3, 2]);
    expect(datasets.target.spotIds).toEqual([4]);
    expect(Object.keys(store.getState().spot.spots)).toEqual(['1', '2', '3', '4']);
  });
});

// Whatever a press selects can be saved later (map edit Save, the Geography page), so selecting a Spot must hand on
// its geometry exactly as stored. A repeated vertex and a point exactly in line with its neighbors are both kept:
// they are what a clean-up would silently drop.
describe('editSpot', () => {
  it('selects a pressed Spot with its geometry exactly as stored', async () => {
    const storedLine = turf.lineString([[-105, 40], [-105, 40], [-104, 40], [-103, 40]], {id: 5});
    const storedGeometryJson = JSON.stringify(storedLine.geometry);
    const setSelectedSpotToEdit = jest.fn();
    mockEditVertex = {
      getEditSession: () => 0,
      setSelectedSpotToEdit: setSelectedSpotToEdit,
      setSelectedVertexToEdit: async () => {},
      setVertexIndex: () => {},
      spotEditing: turf.point([-100, 30], {id: 6}),
      spotsEdited: [],
    };
    mockFeaturesCalculated = {
      getDrawFeatureAtPress: async () => undefined,
      getSpotAtPress: async () => storedLine,
      getSpotsAtPress: async () => [storedLine],
      identifyClosestVertexOnSpotPress: async () => [turf.point([-104, 40]), 2],
    };
    const {getHookApi, store} = renderEditor({
      ...mockState,
      spot: {...spotReducer(undefined, {type: 'init'}), spots: {5: storedLine}},
    });
    await ReactTestRenderer.act(() => getHookApi().editSpot({properties: {screenPointX: 0, screenPointY: 0}}, 0));

    expect(JSON.stringify(setSelectedSpotToEdit.mock.calls[0][0].geometry)).toBe(storedGeometryJson);
    expect(JSON.stringify(store.getState().spot.selectedSpot.geometry)).toBe(storedGeometryJson);
  });
});
