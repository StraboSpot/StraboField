import React from 'react';
import {AppState, Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useAutoSync from './useAutoSync';
import {PROJECT_SAVE_STATUS} from '../../modules/connections/connections.constants';
import connectionsReducer, {
  clearProjectSyncNeeded,
  requestedSyncNow,
  setLastSyncedProject,
  setManualSyncRequested,
  setProjectSaveStatus,
  setProjectSyncNeeded,
  setSyncAfterEditsRequested,
} from '../../modules/connections/connections.slice';
import homeReducer, {setUnsavedEdit} from '../../modules/home/home.slice';
import mapReducer, {setIsMapEditing} from '../../modules/maps/maps.slice';
import projectReducer, {addedDataset, addedProjectFromServer} from '../../modules/project/projects.slice';
import spotReducer from '../../modules/spots/spots.slice';
import userReducer, {setUserData} from '../../modules/user/userProfile.slice';

const mockDownload = {applyServerDownloads: jest.fn(), mergeServerProject: jest.fn()};
const mockUpload = {
  classifyServerDatasets: jest.fn(),
  uploadDatasetDeletes: jest.fn(),
  uploadDatasetsByIds: jest.fn(),
  uploadDeletions: jest.fn(),
  uploadProject: jest.fn(),
};
let mockIsManualSyncRunning;
let mockStore;
let renderer;
const mockToastShow = jest.fn();

jest.mock('react-native-toast-notifications', () => ({Toast: {show: (...args) => mockToastShow(...args)}}));

// Each render's functions carry the login of that render, as the real ones do, so each call records the login it went
// out with ahead of its own arguments
jest.mock('../files/useDownload', () => ({
  __esModule: true,
  default: () => {
    const encodedLogin = require('react-redux').useSelector(state => state.user.encoded_login);
    return {
      applyServerDownloads: (...args) => mockDownload.applyServerDownloads(encodedLogin, ...args),
      mergeServerProject: () => mockDownload.mergeServerProject(),
    };
  },
  isDownloadRunning: () => false,
}));
jest.mock('../files/useUpload', () => ({
  __esModule: true,
  default: () => mockUpload,
  isManualSyncRunning: () => mockIsManualSyncRunning,
}));
jest.mock('../files/useUploadImages', () => () => ({initializeImageUpload: jest.fn()}));
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

// Online with auto sync on, so the hook syncs as soon as it mounts (it counts that as coming online), unless a map
// edit or something else open has unsaved changes
const renderHook = ({
  conflictedDatasetIds = [],
  hasUnsavedEdit = false,
  isEndpointSelected = false,
  isInternetReachable = true,
  isMapEditing = false,
  isProjectSyncNeeded = false,
  syncFrequency = 5,
} = {}) => {
  const store = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        backupFrequency: {save: 0, sync: syncFrequency},
        conflictedDatasetIds: conflictedDatasetIds,
        databaseEndpoint: {endpoint: 'http://192.168.1.10', isSelected: isEndpointSelected, isVerified: true},
        isOnline: {isConnected: true, isInternetReachable: isInternetReachable, type: 'wifi'},
        isProjectSyncNeeded: isProjectSyncNeeded,
      },
      home: {...homeReducer(undefined, {type: 'init'}), unsavedEditIds: hasUnsavedEdit ? ['memo'] : []},
      map: {...mapReducer(undefined, {type: 'init'}), isMapEditing: isMapEditing},
      project: {...projectReducer(undefined, {type: 'init'}), project: {id: 1, modified_timestamp: 1}},
      user: {...userReducer(undefined, {type: 'init'}), encoded_login: 'old login'},
    },
    reducer: combineReducers({
      connections: connectionsReducer,
      home: homeReducer,
      map: mapReducer,
      project: projectReducer,
      spot: spotReducer,
      user: userReducer,
    }),
  });
  mockStore = store;
  const Probe = () => {
    useAutoSync();
    return null;
  };
  return ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <Provider store={store}><Probe/></Provider>);
  });
};

// What the server check finds, by default the project there with nothing changed
const serverCheckResult = found => (
  {conflictIds: [], isProjectOnServer: true, mergedIds: [], mergedReceivedIds: [], toPull: [], ...found});

// Unmounting clears the timer for the next scheduled sync, which would otherwise keep Jest running
afterEach(() => {
  ReactTestRenderer.act(() => renderer.unmount());
});

beforeEach(() => {
  mockIsManualSyncRunning = false;
  mockUpload.uploadDatasetsByIds.mockReset();
  mockUpload.uploadProject.mockReset();
  mockDownload.applyServerDownloads.mockReset().mockResolvedValue(undefined);
  mockDownload.mergeServerProject.mockReset().mockResolvedValue({isSendNeeded: false});
  mockUpload.classifyServerDatasets.mockReset().mockResolvedValue(serverCheckResult());
});

it('syncs when nothing is in the way', async () => {
  await renderHook();
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalled();
});

// A field hotspot with no uplink: connected to a network, but the server can't be reached through it
it('waits while connected to a network with no Internet behind it', async () => {
  await renderHook({isInternetReachable: false});
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  expect(mockStore.getState().connections.nextAutoSyncTime).toBeNull();
});

// A field camp running its own copy of the server, with no Internet: the network is enough to reach it
it('syncs with a custom endpoint on a network with no Internet behind it', async () => {
  await renderHook({isEndpointSelected: true, isInternetReachable: false});
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalled();
  expect(mockStore.getState().connections.nextAutoSyncTime).not.toBeNull();
});

// A conflict recorded by an earlier sync can since have been settled, e.g. by a later upload the server took
it('drops a conflict the server check no longer finds', async () => {
  await renderHook({conflictedDatasetIds: ['12']});
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual([]);
});

it('keeps a conflict the server check still finds', async () => {
  mockUpload.classifyServerDatasets.mockResolvedValue(serverCheckResult({conflictIds: ['12']}));
  await renderHook({conflictedDatasetIds: ['12']});
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual(['12']);
});

// Spots taken from the server in a merge can show images this device doesn't have yet
it('looks for the images of Spots a merge took from the server', async () => {
  mockUpload.classifyServerDatasets.mockResolvedValue(serverCheckResult({mergedIds: ['12']}));
  await renderHook();
  expect(mockDownload.applyServerDownloads).toHaveBeenCalledWith('old login', [],
    expect.objectContaining({hasMergedSpots: true}));
});

// Saved after a sync, unsaved changes would go up over what it brought in
describe('with unsaved changes open', () => {
  const dispatch = action => ReactTestRenderer.act(async () => {
    mockStore.dispatch(action);
  });
  const endEdit = () => dispatch(setUnsavedEdit({id: 'memo', isUnsaved: false}));

  it('waits for a map edit, then syncs once it ends', async () => {
    await renderHook({isMapEditing: true});
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    await dispatch(setIsMapEditing(false));
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  });

  it('waits for the last of them, then syncs once', async () => {
    await renderHook({hasUnsavedEdit: true});
    await dispatch(setUnsavedEdit({id: 'page', isUnsaved: true}));
    await endEdit();
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    await dispatch(setUnsavedEdit({id: 'page', isUnsaved: false}));
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  });

  it('doesn\'t sync as they end when none came due meanwhile', async () => {
    await renderHook();
    mockUpload.classifyServerDatasets.mockClear();
    await dispatch(setUnsavedEdit({id: 'memo', isUnsaved: true}));
    await endEdit();
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  });

  // The sync had begun, so it stops where it would have brought something in
  it.each([['saved after it stopped', false], ['saved before it stopped', true]])(
    'runs again once an edit started during it is %s', async (_, isSavedBeforeStop) => {
      let stopSync;
      mockUpload.classifyServerDatasets.mockImplementationOnce(() => new Promise((resolve) => {
        stopSync = () => resolve(serverCheckResult({isHeld: true}));
      }));
      await renderHook();
      await dispatch(setUnsavedEdit({id: 'memo', isUnsaved: true}));
      if (isSavedBeforeStop) await endEdit();
      await ReactTestRenderer.act(async () => stopSync());
      if (!isSavedBeforeStop) {
        expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
        await endEdit();
      }
      expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
      expect(mockStore.getState().connections.isAutoSyncing).toBe(false);
    });

  it('runs a Sync Now stopped by an edit again after it, with auto sync off', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockImplementationOnce(async () => {
      mockStore.dispatch(setUnsavedEdit({id: 'memo', isUnsaved: true}));
      return serverCheckResult({isHeld: true});
    });
    // Sync Now runs on a timer set for now
    await ReactTestRenderer.act(async () => {
      mockStore.dispatch(requestedSyncNow());
      await new Promise(resolve => setTimeout(resolve, 20));
    });
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    await endEdit();
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
    expect(mockStore.getState().connections.isManualSyncRequested).toBe(false);
  });

  // Stops at a dataset in conflict, as only a sync the user started does
  it('runs a sync the user started once they end, with auto sync off, as one they started', async () => {
    mockUpload.classifyServerDatasets.mockResolvedValue(serverCheckResult({conflictIds: ['12']}));
    await renderHook({hasUnsavedEdit: true, syncFrequency: 0});
    await dispatch(addedDataset({id: 12, name: 'Default'}));
    await dispatch(setSyncAfterEditsRequested(true));
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    await endEdit();
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    expect(mockDownload.mergeServerProject).not.toHaveBeenCalled();
    expect(mockStore.getState().connections.isSyncAfterEditsRequested).toBe(false);
  });
});

it('waits while a manual sync runs', async () => {
  mockIsManualSyncRunning = true;
  await renderHook();
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
});

// Signing in again after a 401 changes only the login, none of what else the sync reads
it('syncs with the login from signing in again', async () => {
  await renderHook();
  await ReactTestRenderer.act(async () => {
    mockStore.dispatch(setUserData({encoded_login: 'new login'}));
  });
  // The listener in place now, as the app coming to the foreground would call it
  const onAppStateChange = AppState.addEventListener.mock.calls.filter(([type]) => type === 'change').at(-1)[1];
  await ReactTestRenderer.act(async () => {
    await onAppStateChange('active');
  });
  expect(mockDownload.applyServerDownloads.mock.calls.map(([login]) => login)).toEqual(['old login', 'new login']);
});

// As on closing the conflict screen after a choice made while the sync that found the conflict was still uploading:
// the choice changed this device after that sync began, so it needs one of its own
it('runs a Sync Now asked for during a sync once that sync ends', async () => {
  let endFirstSync;
  mockUpload.classifyServerDatasets.mockImplementationOnce(() => new Promise((resolve) => {
    endFirstSync = () => resolve(serverCheckResult());
  }));
  await renderHook();
  const onAppStateChange = AppState.addEventListener.mock.calls.filter(([type]) => type === 'change').at(-1)[1];
  await ReactTestRenderer.act(async () => {
    mockStore.dispatch(setManualSyncRequested(true));
    await onAppStateChange('active');
  });
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  await ReactTestRenderer.act(async () => endFirstSync());
  expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
  expect(mockStore.getState().connections.isManualSyncRequested).toBe(false);
});

// A system screen such as a permission request sends the app to the background for a moment, which isn't leaving it
describe('coming back to the foreground on a device', () => {
  const START = 1000000;
  let now;
  let onAppStateChange;
  // At a time this many milliseconds after the start
  const changeAppStateAt = (ms, appState) => ReactTestRenderer.act(async () => {
    now = START + ms;
    await onAppStateChange(appState);
  });

  beforeEach(async () => {
    now = START;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    await renderHook();
    onAppStateChange = AppState.addEventListener.mock.calls.filter(([type]) => type === 'change').at(-1)[1];
    mockUpload.classifyServerDatasets.mockClear();
  });

  afterEach(() => {
    Date.now.mockRestore();
  });

  it('doesn\'t sync after a moment away', async () => {
    await changeAppStateAt(0, 'background');
    await changeAppStateAt(1000, 'active');
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  });

  it('syncs after 30 seconds away', async () => {
    await changeAppStateAt(0, 'background');
    await changeAppStateAt(30000, 'active');
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  });

  // iOS passes through 'inactive' on its way to 'background'
  it('times the time away from the first state away', async () => {
    await changeAppStateAt(0, 'inactive');
    await changeAppStateAt(20000, 'background');
    await changeAppStateAt(30000, 'active');
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  });

  it('times each time away on its own', async () => {
    await changeAppStateAt(0, 'background');
    await changeAppStateAt(1000, 'active');
    await changeAppStateAt(40000, 'background');
    await changeAppStateAt(41000, 'active');
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  });
});

// The web has no other way to save a change to the server, so it syncs on its own after each, auto sync on or off
describe('on the web', () => {
  // The tests run without a DOM, so the page's listeners are kept here
  let pageListeners;
  // Whether the page is seen, which the browser reports as the app's state. The mock's own is a function, which
  // replaceProperty won't swap for a value.
  const mockedCurrentState = AppState.currentState;
  const setAppState = (state) => {
    AppState.currentState = state;
  };
  beforeEach(() => {
    jest.useFakeTimers();
    jest.replaceProperty(Platform, 'OS', 'web');
    setAppState('active');
    mockToastShow.mockClear();
    pageListeners = {};
    global.window.addEventListener = (type, listener) => {
      pageListeners[type] = listener;
    };
    global.window.removeEventListener = (type) => {
      delete pageListeners[type];
    };
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
  // Only once every test has unmounted, which the afterEach at the top does after this block's own
  afterAll(() => {
    setAppState(mockedCurrentState);
    delete global.window.addEventListener;
    delete global.window.removeEventListener;
  });

  // What leaving the page does, and whether the page asked first
  const leavePage = () => {
    const event = {preventDefault: jest.fn()};
    pageListeners.beforeunload(event);
    return event.preventDefault.mock.calls.length > 0;
  };

  const advance = ms => ReactTestRenderer.act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  const change = () => ReactTestRenderer.act(async () => {
    mockStore.dispatch(setProjectSyncNeeded());
  });

  it('sends a change a moment after it is made', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear();
    await change();
    expect(mockStore.getState().connections.projectSaveStatus).toBe(PROJECT_SAVE_STATUS.SAVING);
    await advance(1000);
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    await advance(500);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    expect(mockUpload.uploadProject).toHaveBeenCalled();
    expect(mockStore.getState().connections.projectSaveStatus).toBe(PROJECT_SAVE_STATUS.SAVED);
  });

  // A change made after the project went up waits for a sync of its own, which may still save it
  it('leaves a save made during a sync waiting when the sync saved', async () => {
    await renderHook({syncFrequency: 0});
    mockDownload.applyServerDownloads.mockImplementation(async () => {
      mockStore.dispatch(setProjectSaveStatus(PROJECT_SAVE_STATUS.SAVING));
    });
    await change();
    await advance(1500);
    expect(mockUpload.uploadProject).toHaveBeenCalled();
    expect(mockStore.getState().connections.projectSaveStatus).toBe(PROJECT_SAVE_STATUS.SAVING);
  });

  // Synced before and gone from the server, it saves nothing until the user chooses, so a dialog waiting on the save
  // must not wait for good
  it('says the save failed when the project is no longer on the server', async () => {
    await renderHook({syncFrequency: 0});
    await ReactTestRenderer.act(async () => {
      mockStore.dispatch(setLastSyncedProject({id: 1, modified_timestamp: 1}));
    });
    mockUpload.classifyServerDatasets.mockClear().mockResolvedValue(serverCheckResult({isProjectOnServer: false}));
    await change();
    await advance(1500);
    expect(mockUpload.uploadProject).not.toHaveBeenCalled();
    expect(mockStore.getState().connections.projectSaveStatus).toBe(PROJECT_SAVE_STATUS.ERROR);
    expect(mockToastShow).toHaveBeenCalledTimes(1);
    expect(mockToastShow.mock.calls[0][0]).toContain('no longer on the server');
  });

  // The change stays recorded, so nothing is lost while the server can't be reached
  it('tries a failed save again later and later, saying so once', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear().mockRejectedValue('Network request failed');
    await change();
    await advance(1500);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    expect(mockStore.getState().connections.projectSaveStatus).toBe(PROJECT_SAVE_STATUS.ERROR);
    await advance(5000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
    await advance(14000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
    await advance(1000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(3);
    expect(mockToastShow).toHaveBeenCalledTimes(1);
    expect(mockToastShow.mock.calls[0][0])
      .toBe('Changes not saved yet. Network request failed. They will be saved when the server can be reached.');
  });

  it('doesn\'t end the failure\'s own sentence twice', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockRejectedValue(Error('The server is down for maintenance.'));
    await change();
    await advance(1500);
    expect(mockToastShow.mock.calls[0][0]).toBe(
      'Changes not saved yet. The server is down for maintenance. They will be saved when the server can be reached.');
  });

  // The server turned its copy down, as another device synced since the check, so the next sync merges it and sends it
  it('syncs again soon when a dataset was left unsent', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear();
    await ReactTestRenderer.act(async () => {
      mockStore.dispatch(addedDataset({id: 12, modified_timestamp: 5, name: 'Dataset', spotIds: []}));
      mockStore.dispatch(setProjectSyncNeeded());
    });
    await advance(1500);
    expect(mockUpload.uploadDatasetsByIds).toHaveBeenCalledWith(['12'], expect.anything());
    await advance(1500);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
    await advance(4000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);  // Longer each time in a row
    await advance(1000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(3);
  });

  // What other devices send reaches a page that is only being looked at
  it('asks the server again 30 seconds after each sync', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear();
    mockDownload.applyServerDownloads.mockClear();
    await advance(29999);
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    await advance(1);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    expect(mockDownload.applyServerDownloads).toHaveBeenCalledTimes(1);
    await advance(30000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
  });

  it('counts the 30 seconds again from the sync of a change', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear();
    await advance(20000);
    await change();
    await advance(1500);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    await advance(29999);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
  });

  it('doesn\'t ask while the page is hidden, and syncs once it is seen again', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear();
    setAppState('background');
    await advance(90000);
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    setAppState('active');
    const onAppStateChange = AppState.addEventListener.mock.calls.filter(([type]) => type === 'change').at(-1)[1];
    await ReactTestRenderer.act(async () => {
      await onAppStateChange('active');
    });
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    await advance(30000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
  });

  it('holds its pulls while something open has unsaved changes, and asks again after', async () => {
    await renderHook({syncFrequency: 0});
    await ReactTestRenderer.act(async () => mockStore.dispatch(setUnsavedEdit({id: 'page', isUnsaved: true})));
    mockUpload.classifyServerDatasets.mockClear();
    await advance(60000);
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => mockStore.dispatch(setUnsavedEdit({id: 'page', isUnsaved: false})));
    await advance(1500);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    await advance(30000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
  });

  // The save that ends the wait has a sync of its own coming, so the one that waited is the same one
  it('syncs once for a save that ends the wait', async () => {
    await renderHook({hasUnsavedEdit: true, syncFrequency: 0});
    await ReactTestRenderer.act(async () => {
      mockStore.dispatch(setProjectSyncNeeded());
      mockStore.dispatch(setUnsavedEdit({id: 'memo', isUnsaved: false}));
    });
    await advance(10000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
  });

  // As loading tags does, with a notebook page changed behind it
  it('tells a dialog waiting for its save that it waits for unsaved changes', async () => {
    await renderHook({hasUnsavedEdit: true, syncFrequency: 0});
    await change();
    await advance(1500);
    expect(mockStore.getState().connections.projectSaveStatus).toBe(PROJECT_SAVE_STATUS.WAITING);
  });

  // Nothing is lost, so there is nothing to say, but a change made while the server still can't be reached is reported
  it('fails a pull with nothing to save quietly, and tries again at the next', async () => {
    await renderHook({syncFrequency: 0});
    mockUpload.classifyServerDatasets.mockClear().mockRejectedValue('Network request failed');
    await advance(30000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(1);
    await advance(30000);
    expect(mockUpload.classifyServerDatasets).toHaveBeenCalledTimes(2);
    expect(mockToastShow).not.toHaveBeenCalled();
    await change();
    await advance(1500);
    expect(mockToastShow).toHaveBeenCalledTimes(1);
  });

  // A map edit saves whole copies of its Spots taken when it began
  it('waits for a map edit to end', async () => {
    await renderHook({isMapEditing: true, syncFrequency: 0});
    await change();
    await advance(1500);
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  });

  // The next page opened can be another project, which downloads over what is still to go up
  it('asks before the page is left while a change is still to go up, and not once it has', async () => {
    await renderHook({syncFrequency: 0});
    expect(leavePage()).toBe(false);
    await change();
    expect(leavePage()).toBe(true);
    mockUpload.uploadProject.mockImplementation(() => {
      mockStore.dispatch(clearProjectSyncNeeded());
    });
    await advance(1500);
    expect(leavePage()).toBe(false);
  });

  // A sync runs as the page opens, and the server is asked what changed whether or not anything is to go up
  it('doesn\'t ask before the page is left during a sync with nothing to send', async () => {
    let endSync;
    mockUpload.classifyServerDatasets.mockImplementationOnce(() => new Promise((resolve) => {
      endSync = () => resolve(serverCheckResult());
    }));
    await renderHook({syncFrequency: 0});
    expect(leavePage()).toBe(false);
    await ReactTestRenderer.act(async () => endSync());
  });

  it('stops listening once closed', async () => {
    await renderHook({syncFrequency: 0});
    ReactTestRenderer.act(() => renderer.unmount());
    expect(pageListeners.beforeunload).toBeUndefined();
    await renderHook({syncFrequency: 0});  // For the unmount after each test
  });
});

// Native leaves a change for the next sync, which auto sync off never starts
it('doesn\'t sync after a change on its own with auto sync off', async () => {
  jest.useFakeTimers();
  await renderHook({syncFrequency: 0});
  await ReactTestRenderer.act(async () => {
    mockStore.dispatch(setProjectSyncNeeded());
    await jest.advanceTimersByTimeAsync(2000);
  });
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  jest.useRealTimers();
});

// A device asks the server on the schedule its user chose, and with auto sync off not at all
it('doesn\'t ask the server every 30 seconds on a device', async () => {
  jest.useFakeTimers();
  await renderHook({syncFrequency: 0});
  await ReactTestRenderer.act(async () => {
    await jest.advanceTimersByTimeAsync(90000);
  });
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  jest.useRealTimers();
});

// What the server was checked against belongs to the project that was open, so none of it may land on the new one
it('stops when another project is opened while checking the server', async () => {
  mockUpload.classifyServerDatasets.mockImplementation(async () => {
    mockStore.dispatch(addedProjectFromServer({id: 2, modified_timestamp: 1}));
    return serverCheckResult({conflictIds: ['7']});
  });
  await renderHook({isProjectSyncNeeded: true});
  expect(mockUpload.uploadProject).not.toHaveBeenCalled();
  expect(mockDownload.applyServerDownloads).not.toHaveBeenCalled();
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual([]);
});
