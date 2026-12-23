import React from 'react';
import {Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {BACKUP_ICON_NAMES} from './backup.constants';
import BackupStatusIcons from './BackupStatusIcons';
import * as themes from '../../../shared/styles.constants';
import connectionsReducer from '../../connections/connections.slice';
import spotReducer from '../../spots/spots.slice';
import projectReducer from '../projects.slice';

// Tested on their own; the status modal stands in as its visibility
jest.mock('./BackupStatusModal', () => ({isVisible}) => (isVisible ? 'Status modal' : null));
jest.mock('../sync/SyncConflictModal', () => () => null);
jest.mock('../sync/SyncModal', () => () => null);
jest.mock('../sync/useSyncModal', () => () => ({isSyncModalVisible: false, isSyncPending: false}));

const renderers = [];

// An icon bounces for as long as it shows a running sync, which would keep Jest from exiting
afterEach(() => {
  ReactTestRenderer.act(() => renderers.splice(0).forEach(renderer => renderer.unmount()));
});

// Nothing waiting to save or send, with auto sync on and a project open unless they are given
const renderIcons = ({connections = {}, project = {id: 1}} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {...connectionsReducer(undefined, {type: 'init'}), backupFrequency: {save: 0, sync: 30}, ...connections},
      project: {...projectReducer(undefined, {type: 'init'}), project: project},
    },
    reducer: combineReducers({connections: connectionsReducer, project: projectReducer, spot: spotReducer}),
  });
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Provider store={store}><BackupStatusIcons/></Provider>);
  });
  renderers.push(renderer);
  return renderer;
};

const getIcons = renderer => renderer.root.findAll(node => typeof node.props.name === 'string'
  && node.props.type === 'material-community');

const getIconNames = renderer => getIcons(renderer).map(node => node.props.name);

// The color of the sync icon, whichever of its two it is
const getSyncIconColor = renderer => getIcons(renderer)
  .find(node => [BACKUP_ICON_NAMES.SYNC, BACKUP_ICON_NAMES.SYNC_OFF].includes(node.props.name)).props.color;

// So Backup & Sync Status and its Sync Now are a tap away, whatever the screen size
it('shows the sync icon grey and with no arrow with nothing waiting, which opens the status', () => {
  const renderer = renderIcons();
  expect(getIconNames(renderer)).toEqual([BACKUP_ICON_NAMES.SYNC]);
  expect(getSyncIconColor(renderer)).toBe(themes.MEDIUMGREY);
  ReactTestRenderer.act(() => {
    renderer.root.findByProps({accessibilityLabel: 'Backup & Sync Status'}).props.onPress();
  });
  expect(renderer.toJSON()).toEqual(expect.arrayContaining(['Status modal']));
});

it('shows the sync icon blue when changes wait to go up', () => {
  const renderer = renderIcons({connections: {isProjectSyncNeeded: true}});
  expect(getIconNames(renderer)).toContain(BACKUP_ICON_NAMES.SYNC);
  expect(getSyncIconColor(renderer)).toBe(themes.PRIMARY_ACCENT_COLOR);
});

it('puts an arrow on the sync icon for each way changes wait to go', () => {
  const upOnly = getIconNames(renderIcons({connections: {isProjectSyncNeeded: true}}));
  expect(upOnly).toContain(BACKUP_ICON_NAMES.SYNC_UP);
  expect(upOnly).not.toContain(BACKUP_ICON_NAMES.SYNC_DOWN);
  const incoming = {datasets: [], isProjectChanged: true};
  const downOnly = getIconNames(renderIcons({connections: {incomingChanges: incoming}}));
  expect(downOnly).toEqual(expect.arrayContaining([BACKUP_ICON_NAMES.SYNC, BACKUP_ICON_NAMES.SYNC_DOWN]));
  expect(downOnly).not.toContain(BACKUP_ICON_NAMES.SYNC_UP);
  const both = getIconNames(renderIcons({connections: {incomingChanges: incoming, isProjectSyncNeeded: true}}));
  expect(both).toEqual(expect.arrayContaining([BACKUP_ICON_NAMES.SYNC_UP, BACKUP_ICON_NAMES.SYNC_DOWN]));
});

describe('with auto sync off', () => {
  const autoSyncOff = {backupFrequency: {save: 0, sync: 0}};

  it('shows the sync icon crossed out with nothing waiting', () => {
    const renderer = renderIcons({connections: autoSyncOff});
    expect(getIconNames(renderer)).toEqual([BACKUP_ICON_NAMES.SYNC_OFF]);
    expect(getSyncIconColor(renderer)).toBe(themes.MEDIUMGREY);
  });

  it('keeps it crossed out and grey, with its arrow, when changes wait', () => {
    const renderer = renderIcons({connections: {...autoSyncOff, isProjectSyncNeeded: true}});
    const names = getIconNames(renderer);
    expect(names).toEqual(expect.arrayContaining([BACKUP_ICON_NAMES.SYNC_OFF, BACKUP_ICON_NAMES.SYNC_UP]));
    expect(names).not.toContain(BACKUP_ICON_NAMES.SYNC);
    expect(getSyncIconColor(renderer)).toBe(themes.MEDIUMGREY);
  });

  it('shows a running sync as usual', () => {
    const names = getIconNames(renderIcons({connections: {...autoSyncOff, isAutoSyncing: true}}));
    expect(names).toContain(BACKUP_ICON_NAMES.SYNC);
    expect(names).not.toContain(BACKUP_ICON_NAMES.SYNC_OFF);
  });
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

// It pulls every 30 seconds, so a sync shows there only while changes made there go up
it('shows nothing on the web for a sync with nothing to send, and the sync icon for one sending', () => {
  const os = Platform.OS;
  Platform.OS = 'web';
  try {
    expect(renderIcons({connections: {isAutoSyncing: true}}).toJSON()).toBeNull();
    const sending = renderIcons({connections: {isAutoSyncing: true, isProjectSyncNeeded: true}});
    expect(getIconNames(sending)).toContain(BACKUP_ICON_NAMES.SYNC);
  }
  finally {
    Platform.OS = os;
  }
});
