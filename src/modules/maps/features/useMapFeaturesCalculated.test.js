import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import * as turf from '@turf/turf';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useMapFeaturesCalculated from './useMapFeaturesCalculated';
import spotReducer from '../../spots/spots.slice';
import mapReducer from '../maps.slice';

const pointNearPress = turf.point([-105, 40], {id: 1});
const pointLabelAtPress = turf.point([-104, 40], {id: 2});
const lineAtPress = turf.lineString([[-106, 40], [-103, 40]], {id: 3});
const mockStoredSpots = {1: pointNearPress, 2: pointLabelAtPress, 3: lineAtPress};
// Where each point is drawn on screen; the press is at [100, 100]
const screenPoints = {'-105,40': [105, 96], '-104,40': [150, 100]};

jest.mock('./useMapFeatures', () => () => ({isSpotOnCurrentMap: () => true}));
jest.mock('../view/useMapCoords', () => () => ({getPressBBox: ([x, y], r) => [y + r, x + r, y - r, x - r]}));
jest.mock('../../nesting/useNesting', () => () => ({}));
jest.mock('../../spots/useSpots', () => () => ({getSpotsByIds: ids => ids.map(id => mockStoredSpots[id])}));

// By default the map finds every feature: the line runs under the press, one point's label reaches it
const renderHook = (featuresFound = [pointNearPress, pointLabelAtPress, lineAtPress]) => {
  const mapRef = {
    current: {
      getPointInView: async coords => screenPoints[coords.join(',')],
      queryRenderedFeaturesInRect: async () => ({features: featuresFound}),
    },
  };
  const store = configureStore({reducer: {map: mapReducer, spot: spotReducer}});
  let hookApi;
  const Probe = () => {
    hookApi = useMapFeaturesCalculated(mapRef);
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return hookApi;
};

describe('getSpotsAtPress', () => {
  it('counts a point only when the point itself is in the press box, not its symbol or label', async () => {
    const {getSpotsAtPress} = renderHook();
    const spots = await getSpotsAtPress(100, 100);
    expect(spots.map(spot => spot.properties.id)).toEqual([1, 3]);
  });
});

describe('getSpotAtPress', () => {
  it('finds no Spot when only a point\'s symbol or label is in the press box', async () => {
    const {getSpotAtPress} = renderHook([pointLabelAtPress]);
    expect(await getSpotAtPress(100, 100)).toEqual({});
  });

  it('finds a point whose point is in the press box', async () => {
    const {getSpotAtPress} = renderHook([pointNearPress, pointLabelAtPress]);
    expect(await getSpotAtPress(100, 100)).toBe(pointNearPress);
  });
});
