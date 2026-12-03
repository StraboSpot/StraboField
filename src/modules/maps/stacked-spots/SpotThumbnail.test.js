import React from 'react';
import {Image} from 'react-native';

import * as turf from '@turf/turf';
import ReactTestRenderer from 'react-test-renderer';

import SpotThumbnail from './SpotThumbnail';

jest.mock('./SpotThumbnailSymbology', () => () => null);

const spot = turf.point([-105, 40], {id: 1});

const renderThumbnail = (props) => {
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<SpotThumbnail spot={spot} {...props}/>);
  });
  return renderer.root;
};

describe('SpotThumbnail', () => {
  it('draws the map background behind the Spot when it is given one', () => {
    const root = renderThumbnail({mapBackgroundUri: 'file:///background.png'});

    expect(root.findByType(Image).props.source).toEqual({uri: 'file:///background.png'});
  });

  it('leaves the frame plain without a map background', () => {
    const root = renderThumbnail({});

    expect(root.findAllByType(Image)).toHaveLength(0);
  });
});
