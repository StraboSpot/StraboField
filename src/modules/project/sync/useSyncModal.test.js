import React from 'react';
import {Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useSyncModal from './useSyncModal';
import {MODAL_TRANSITION_DELAY} from '../../../shared/ui/modals/modal.constants';
import connectionsReducer from '../../connections/connections.slice';
import userReducer from '../../user/userProfile.slice';

const mockAlert = jest.fn();

jest.mock('../../connections/useConnectionStatus', () => () => true);
jest.mock('../../../shared/ui/alert', () => (...args) => mockAlert(...args));

// The store of the last hook rendered
let store;

const renderHook = (encodedLogin = 'login') => {
  store = configureStore({
    preloadedState: {user: {...userReducer(undefined, {type: 'init'}), encoded_login: encodedLogin}},
    reducer: combineReducers({connections: connectionsReducer, user: userReducer}),
  });
  let api;
  const Probe = () => {
    api = useSyncModal();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return () => api;
};

const pressSyncNow = (getApi, closeStatusModal) => ReactTestRenderer.act(() => {
  getApi().startSyncFromStatusModal(closeStatusModal);
});

describe('Sync Now from the Backup & Sync Status modal', () => {
  const originalOS = Platform.OS;
  afterEach(() => {
    Platform.OS = originalOS;
  });

  // iOS drops a modal presented while another dismisses
  it('opens the sync modal on iOS only once the status modal has had time to go', () => {
    jest.useFakeTimers();
    Platform.OS = 'ios';
    const getApi = renderHook();
    const closeStatusModal = jest.fn();
    pressSyncNow(getApi, closeStatusModal);
    expect(closeStatusModal).toHaveBeenCalled();
    expect(getApi().isSyncModalVisible).toBe(false);
    expect(getApi().isSyncPending).toBe(true);
    ReactTestRenderer.act(() => jest.advanceTimersByTime(MODAL_TRANSITION_DELAY));
    expect(getApi()).toEqual(expect.objectContaining({isSyncAutoStart: true, isSyncModalVisible: true,
      isSyncPending: false}));
    jest.useRealTimers();
  });

  it('opens the sync modal at once on Android', () => {
    Platform.OS = 'android';
    const getApi = renderHook();
    pressSyncNow(getApi, jest.fn());
    expect(getApi()).toEqual(expect.objectContaining({isSyncAutoStart: true, isSyncModalVisible: true}));
  });

  // A guest, or anyone offline, would get a sync that fails partway, so it says why and leaves the status modal open
  it('says sync is unavailable without a login, opening nothing', () => {
    Platform.OS = 'android';
    mockAlert.mockClear();
    const getApi = renderHook('');
    const closeStatusModal = jest.fn();
    pressSyncNow(getApi, closeStatusModal);
    expect(mockAlert).toHaveBeenCalledWith('Sync Unavailable', expect.any(String));
    expect(closeStatusModal).not.toHaveBeenCalled();
    expect(getApi().isSyncModalVisible).toBe(false);
  });
});

describe('Sync from an alert, as Get IGSN offers it', () => {
  const originalOS = Platform.OS;
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('opens the sync modal on a device once the alert has had time to go', () => {
    jest.useFakeTimers();
    Platform.OS = 'android';
    const getApi = renderHook();
    ReactTestRenderer.act(() => getApi().startSyncAfterAlert());
    expect(getApi().isSyncModalVisible).toBe(false);
    ReactTestRenderer.act(() => jest.advanceTimersByTime(MODAL_TRANSITION_DELAY));
    expect(getApi()).toEqual(expect.objectContaining({isSyncAutoStart: true, isSyncModalVisible: true}));
    jest.useRealTimers();
  });

  // The web sends through its own sync cycle, as Sync Now there does
  it('asks the web sync to run now instead of opening the sync modal', () => {
    Platform.OS = 'web';
    const getApi = renderHook();
    ReactTestRenderer.act(() => getApi().startSyncAfterAlert());
    expect(store.getState().connections.isManualSyncRequested).toBe(true);
    expect(getApi().isSyncModalVisible).toBe(false);
  });
});
