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

// A Spot's choice, or uploading the project again, only changes this device, so the last choice closes it and
// finishes the sync the conflict held up
it('closes and syncs once the last conflict is resolved with a choice that needs a sync', () => {
  const store = renderModal();
  act(() => mockChoicesProps.onLastResolved(true));
  expect(store.getState().home.isSyncConflictModalVisible).toBe(false);
  expect(store.getState().connections.isManualSyncRequested).toBe(true);
  expect(store.getState().connections.nextAutoSyncTime).not.toBeNull();
});

it('closes without a sync when the last choice needs none', () => {
  const store = renderModal();
  act(() => mockChoicesProps.onLastResolved(false));
  expect(store.getState().home.isSyncConflictModalVisible).toBe(false);
  expect(store.getState().connections.isManualSyncRequested).toBe(false);
});

// A choice made before closing is sent by the choices themselves as they close (SyncConflictChoices.test.js)
it('closes without a sync of its own', () => {
  const store = renderModal();
  act(() => mockModalProps.closeModal());
  expect(store.getState().home.isSyncConflictModalVisible).toBe(false);
  expect(store.getState().connections.isManualSyncRequested).toBe(false);
});
