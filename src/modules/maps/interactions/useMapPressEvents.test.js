import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import * as turf from '@turf/turf';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useMapPressEvents from './useMapPressEvents';
import {LeavePageContext} from '../../notebook-panel/LeavePageContext';
import projectReducer from '../../project/projects.slice';
import spotReducer from '../../spots/spots.slice';
import {MAP_EDIT_CHOICES} from '../editing/editing.constants';
import {MapEditContext} from '../MapEditContext';
import {MAP_MODES} from '../maps.constants';
import mapReducer from '../maps.slice';

jest.mock('../../project/useProject', () => () => ({isReadOnlyDataset: () => false}));
jest.mock('../../spots/useSpots', () => () => ({}));
jest.mock('../features/useMapFeatures', () => () => ({getAllMappedSpots: () => []}));
jest.mock('../features/useMapFeaturesCalculated', () => () => ({
  getDrawFeatureAtPress: async () => ({}),
  getSpotsAtPress: async () => mockSpotsAtPress,
}));
jest.mock('../useMap', () => () => ({isDrawMode: () => false}));
jest.mock('../useMapMeasure', () => () => ({}));

// jest.mock factories may only read variables prefixed with mock
let mockSpotsAtPress = [];

const editedSpot = turf.lineString([[-105, 40], [-104, 41]], {id: 1});
const otherSpot = turf.point([-105, 40], {id: 2});
const press = {geometry: {coordinates: [-105, 40], type: 'Point'}, properties: {screenPointX: 100, screenPointY: 200}};

// The Spot being edited is selected, with its edit copy's geometry. Stored without geometry, it is a Spot given its
// first geometry by Set in Current View. In view mode the same Spot is simply the one selected.
const renderHook = ({getZoom = async () => 14, isNewGeometry, mapMode = MAP_MODES.EDIT}) => {
  const storedSpot = isNewGeometry ? {...editedSpot, geometry: undefined} : editedSpot;
  const store = configureStore({
    preloadedState: {spot: {...spotReducer(undefined, {type: ''}), selectedSpot: editedSpot, spots: {1: storedSpot}}},
    reducer: {map: mapReducer, project: projectReducer, spot: spotReducer},
  });
  const handlers = {
    clearSelectedSpots: jest.fn(),
    editSpot: jest.fn(),
    setIsShowStackedSpotsPicker: jest.fn(),
    setSpotToEditFromPicker: jest.fn(),
    setStackedSpots: jest.fn(),
  };
  const endMapEditing = jest.fn();
  let hookApi;
  const Probe = () => {
    hookApi = useMapPressEvents({
      ...handlers,
      getEditSession: () => 0,
      isEditingSpot: mapMode === MAP_MODES.EDIT,
      mapMode: mapMode,
      mapRef: {current: {getZoom}},
    });
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(
      <Provider store={store}>
        <LeavePageContext.Provider value={{confirmLeavePage: async () => true, hasUnsavedPageChanges: () => false}}>
          <MapEditContext.Provider value={{endMapEditing}}>
            <Probe/>
          </MapEditContext.Provider>
        </LeavePageContext.Provider>
      </Provider>,
    );
  });
  const pressMap = spotsAtPress => ReactTestRenderer.act(async () => {
    mockSpotsAtPress = spotsAtPress;
    await hookApi.handleMapPress(press);
  });
  return {endMapEditing, handlers, pressMap, store};
};

describe('handleMapPress in view mode', () => {
  const pointSpot = turf.point([-105, 40], {id: 3});

  it('selects the Spot a press on several plainly means without asking', async () => {
    const {handlers, pressMap, store} = renderHook({mapMode: MAP_MODES.VIEW});
    await pressMap([editedSpot, pointSpot]);
    expect(store.getState().spot.selectedSpot).toEqual(pointSpot);
    expect(handlers.setIsShowStackedSpotsPicker).not.toHaveBeenCalled();
  });

  it('asks which Spot when several tie', async () => {
    const {handlers, pressMap} = renderHook({mapMode: MAP_MODES.VIEW});
    await pressMap([otherSpot, pointSpot]);
    expect(handlers.setStackedSpots).toHaveBeenCalledWith([otherSpot, pointSpot]);
    expect(handlers.setIsShowStackedSpotsPicker).toHaveBeenCalledWith(true);
  });

  it('clears the selection when it asks which Spot, so closing without a pick leaves none selected', async () => {
    const {handlers, pressMap} = renderHook({mapMode: MAP_MODES.VIEW});
    await pressMap([otherSpot, pointSpot]);
    expect(handlers.clearSelectedSpots).toHaveBeenCalled();
  });

  it('still asks which Spot when the map cannot give its zoom for the backgrounds', async () => {
    const getZoom = async () => {
      throw new Error('Map not ready');
    };
    const {handlers, pressMap} = renderHook({getZoom, mapMode: MAP_MODES.VIEW});
    await pressMap([otherSpot, pointSpot]);
    expect(handlers.setIsShowStackedSpotsPicker).toHaveBeenCalledWith(true);
  });

  it('clears the selection on a press on empty map', async () => {
    const {handlers, pressMap} = renderHook({mapMode: MAP_MODES.VIEW});
    await pressMap([]);
    expect(handlers.clearSelectedSpots).toHaveBeenCalled();
  });
});

// Set in Current View's geometry is the whole edit, so pressing off it ends the edit the way Cancel does
describe('handleMapPress in edit mode', () => {
  it('cancels a new geometry on a press on empty map', async () => {
    const {endMapEditing, handlers, pressMap} = renderHook({isNewGeometry: true});
    await pressMap([]);
    expect(endMapEditing).toHaveBeenCalledWith(MAP_EDIT_CHOICES.CANCEL);
    expect(handlers.editSpot).not.toHaveBeenCalled();
  });

  it('cancels a new geometry on a press on another Spot', async () => {
    const {endMapEditing, handlers, pressMap} = renderHook({isNewGeometry: true});
    await pressMap([otherSpot]);
    expect(endMapEditing).toHaveBeenCalledWith(MAP_EDIT_CHOICES.CANCEL);
    expect(handlers.setSpotToEditFromPicker).not.toHaveBeenCalled();
  });

  it('keeps a new geometry on a press on it', async () => {
    const {endMapEditing, pressMap} = renderHook({isNewGeometry: true});
    await pressMap([editedSpot]);
    expect(endMapEditing).not.toHaveBeenCalled();
  });

  it('only deselects a Spot that already had geometry on a press on empty map', async () => {
    const {endMapEditing, handlers, pressMap} = renderHook({isNewGeometry: false});
    await pressMap([]);
    expect(endMapEditing).not.toHaveBeenCalled();
    expect(handlers.editSpot).toHaveBeenCalled();
  });
});
