import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SyncConflictModal from './SyncConflictModal';
import connectionsReducer from '../../connections/connections.slice';
import homeReducer from '../../home/home.slice';

let mockChoicesProps;
let mockModalProps;

// Only what this component adds is tested: what it does on closing
jest.mock('./SyncConflictChoices', () => (props) => {
  mockChoicesProps = props;
  return null;
});
jest.mock('../../../shared/ui/modals/ModalWrapper', () => (props) => {
  mockModalProps = props;
  return props.children;
});

const renderModal = () => {
  const store = configureStore({
    preloadedState: {home: {...homeReducer(undefined, {type: 'init'}), isSyncConflictModalVisible: true}},
    reducer: combineReducers({connections: connectionsReducer, home: homeReducer}),
  });
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><SyncConflictModal/></Provider>);
  });
  return store;
};

const act = callback => ReactTestRenderer.act(callback);

// A Spot's choice only changes this device, so closing finishes the sync the conflict held up
it('syncs on closing once a Spot\'s copy was chosen', () => {
  const store = renderModal();
  act(() => mockChoicesProps.onSpotsChosen());
  act(() => mockModalProps.closeModal());
  expect(store.getState().home.isSyncConflictModalVisible).toBe(false);
  expect(store.getState().connections.isManualSyncRequested).toBe(true);
  expect(store.getState().connections.nextAutoSyncTime).not.toBeNull();
});

// The last choice closes it too, which is when the sync is wanted most
it('syncs once the last conflict is resolved with a Spot\'s choice', () => {
  const store = renderModal();
  act(() => {
    mockChoicesProps.onSpotsChosen();
    mockChoicesProps.onLastResolved();
  });
  expect(store.getState().connections.isManualSyncRequested).toBe(true);
});

it('does not sync on closing with no Spot chosen', () => {
  const store = renderModal();
  act(() => mockModalProps.closeModal());
  expect(store.getState().connections.isManualSyncRequested).toBe(false);
});
