import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import FeaturesLayers from './FeaturesLayers';
import homeReducer from '../../home/home.slice';
import projectReducer, {updatedProject} from '../../project/projects.slice';
import spotReducer from '../../spots/spots.slice';
import {TAG_TYPES} from '../../tags/tags.constants';
import {MAP_MODES} from '../maps.constants';
import mapReducer from '../maps.slice';

// Capture the features handed to the not-selected layer, the one that draws a point's tag color halo source
const mockRendered = {features: undefined};
jest.mock('./FeaturesNotSelectedLayers', () => ({features}) => {
  mockRendered.features = features;
  return null;
});
jest.mock('./FeatureHalosLayers', () => () => null);
jest.mock('./FeaturesReadOnlyLayers', () => () => null);
jest.mock('./FeaturesSelectedLayers', () => () => null);
jest.mock('./SampleLayers', () => () => null);
jest.mock('../features/useMapFeatures', () => () => ({getSpotsAsFeatures: features => features}));
jest.mock('../strat-section/useStratSectionSymbology', () => () => ({}));
jest.mock('../../project/useProject', () => () => ({isSpotInReadOnlyDataset: () => false}));

const spot = {geometry: {coordinates: [-105, 40], type: 'Point'}, properties: {id: 1}, type: 'Feature'};
const unit = {color: '#ff0000', id: 'unit', spots: [1], type: TAG_TYPES.GEOLOGIC_UNIT};

// The map's Spots only change when a Spot does, so a tag edit alone must still recolor the Spots it is on
describe('FeaturesLayers', () => {
  it('recolors a Spot when its geologic unit\'s color changes', () => {
    const store = configureStore({
      preloadedState: {
        map: {...mapReducer(undefined, {type: ''}), tagTypeForColor: TAG_TYPES.GEOLOGIC_UNIT},
        project: {...projectReducer(undefined, {type: ''}), project: {tags: [unit]}},
      },
      reducer: {home: homeReducer, map: mapReducer, project: projectReducer, spot: spotReducer},
    });
    const spotsNotSelected = [spot];
    let renderer;
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <Provider store={store}>
          <FeaturesLayers mapMode={MAP_MODES.VIEW} spotsNotSelected={spotsNotSelected} spotsSelected={[]}/>
        </Provider>,
      );
    });
    expect(mockRendered.features[0].properties.symbology.circleColor).toBe('rgba(255, 0, 0, 0.4)');

    ReactTestRenderer.act(() => {
      store.dispatch(updatedProject({field: 'tags', value: [{...unit, color: '#0000ff'}]}));
    });
    expect(mockRendered.features[0].properties.symbology.circleColor).toBe('rgba(0, 0, 255, 0.4)');
    ReactTestRenderer.act(() => renderer.unmount());
  });
});
