import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useMemoModal from './useMemoModal';
import homeReducer, {setModalValues} from '../home/home.slice';
import {selectHasUnsavedEdits} from '../home/useUnsavedEdit';
import mapReducer from '../maps/maps.slice';
import projectReducer from '../project/projects.slice';
import userReducer from '../user/userProfile.slice';

const memo = {id: 'memo-1', notes: 'Clear', spots: [1], subject: 'Day 3'};

const openMemo = () => {
  const store = configureStore({
    reducer: combineReducers({home: homeReducer, map: mapReducer, project: projectReducer, user: userReducer}),
  });
  store.dispatch(setModalValues(memo));
  let hookApi;
  let renderer;
  const Probe = () => {
    hookApi = useMemoModal({openSpotInNotebook: () => {}});
    return null;
  };
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {
    getHasUnsavedEdits: () => selectHasUnsavedEdits(store.getState()),
    getHook: () => hookApi,
    unmount: () => ReactTestRenderer.act(() => renderer.unmount()),
  };
};

it('holds no sync for a memo only opened to read', () => {
  expect(openMemo().getHasUnsavedEdits()).toBe(false);
});

it('holds syncs while the memo is changed, until it closes', () => {
  const {getHasUnsavedEdits, getHook, unmount} = openMemo();
  ReactTestRenderer.act(() => getHook().handleSpotChecked(2));
  expect(getHasUnsavedEdits()).toBe(true);
  unmount();
  expect(getHasUnsavedEdits()).toBe(false);
});
