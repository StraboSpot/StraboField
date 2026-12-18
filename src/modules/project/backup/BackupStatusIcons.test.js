import React from 'react';
import {Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {BACKUP_ICON_NAMES} from './backup.constants';
import BackupStatusIcons from './BackupStatusIcons';
import connectionsReducer from '../../connections/connections.slice';
import projectReducer from '../projects.slice';

// Tested on their own; the status modal stands in as its visibility
jest.mock('./BackupStatusModal', () => ({isVisible}) => (isVisible ? 'Status modal' : null));
jest.mock('../sync/SyncConflictModal', () => () => null);
jest.mock('../sync/SyncModal', () => () => null);
jest.mock('../sync/useSyncModal', () => () => ({isSyncModalVisible: false, isSyncPending: false}));

// Nothing waiting to save or send, with a project open unless project is given
const renderIcons = ({connections = {}, project = {id: 1}} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {...connectionsReducer(undefined, {type: 'init'}), backupFrequency: {save: 0, sync: 0}, ...connections},
      project: {...projectReducer(undefined, {type: 'init'}), project: project},
    },
    reducer: combineReducers({connections: connectionsReducer, project: projectReducer}),
  });
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Provider store={store}><BackupStatusIcons/></Provider>);
  });
  return renderer;
};

const getIconNames = renderer => renderer.root.findAll(node => typeof node.props.name === 'string'
  && node.props.type === 'material-community').map(node => node.props.name);

// So Backup & Sync Status and its Sync Now are a tap away, whatever the screen size
it('shows a quiet icon with nothing waiting, which opens the status', () => {
  const renderer = renderIcons();
  expect(getIconNames(renderer)).toContain(BACKUP_ICON_NAMES.UP_TO_DATE);
  ReactTestRenderer.act(() => {
    renderer.root.findByProps({accessibilityLabel: 'Backup & Sync Status'}).props.onPress();
  });
  expect(renderer.toJSON()).toEqual(expect.arrayContaining(['Status modal']));
});

it('gives way to the sync icon when changes wait to go up', () => {
  const names = getIconNames(renderIcons({connections: {isProjectSyncNeeded: true}}));
  expect(names).toContain(BACKUP_ICON_NAMES.SYNC);
  expect(names).not.toContain(BACKUP_ICON_NAMES.UP_TO_DATE);
});

it('shows nothing with no project open', () => {
  expect(renderIcons({project: {}}).toJSON()).toBeNull();
});

// The web brings in what others sent every 30 seconds, so Sync Now is seldom needed there
it('shows nothing on the web with nothing waiting', () => {
  const os = Platform.OS;
  Platform.OS = 'web';
  try {
    expect(renderIcons().toJSON()).toBeNull();
  }
  finally {
    Platform.OS = os;
  }
});
