import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {STEREONET_HEADERS} from './maps.constants';
import useStereonet from './useStereonet';
import copyToClipboard from '../../shared/copyToClipboard';

jest.mock('../../shared/copyToClipboard', () => jest.fn(() => Promise.resolve(true)));
jest.mock('../form/form.helpers', () => ({...jest.requireActual('../form/form.helpers'), getLabel: name => name}));

// A measurement nobody rated must not be exported as the best quality
describe('getStereonet quality', () => {
  const QUALITY_COLUMN = STEREONET_HEADERS.indexOf('Strabo Quality');

  const exportQualities = async (orientationData) => {
    const spot = {
      geometry: {coordinates: [-95, 39], type: 'Point'},
      properties: {modified_timestamp: 1756000000000, orientation_data: orientationData, time: '2026-01-01'},
    };
    const store = configureStore({reducer: {user: () => ({name: 'Geologist'})}});
    let stereonet;
    const Probe = () => {
      stereonet = useStereonet();
      return null;
    };
    await ReactTestRenderer.act(async () => {
      ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
    });
    await ReactTestRenderer.act(() => stereonet.getStereonet([spot]));
    const rows = copyToClipboard.mock.calls.at(-1)[0].trim().split('\n').slice(1);
    return rows.map(row => row.split('\t')[QUALITY_COLUMN]);
  };

  it('leaves an unrated measurement blank and keeps a rated one', async () => {
    const qualities = await exportQualities([
      {dip: 40, strike: 350, type: 'planar_orientation'},
      {dip: 30, quality: '2', strike: 10, type: 'planar_orientation'},
    ]);
    expect(qualities).toEqual(['', '2']);
  });
});
