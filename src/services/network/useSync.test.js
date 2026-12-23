import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useSync from './useSync';
import {MISSING_PROJECT_STATUS, SYNC_STATUS, SYNC_STEP} from '../../modules/connections/connections.constants';
import connectionsReducer, {
  choseUploadProjectAgain,
  clearProjectSyncNeeded,
  keptMissingProjectOnDevice,
  openedProjectFromDevice,
  setAutoSyncing,
  setConflictedDatasetIds,
  setLastSyncedDatasets,
  setProjectMissingOnServer,
} from '../../modules/connections/connections.slice';
import homeReducer, {setUnsavedEdit} from '../../modules/home/home.slice';
import mapReducer from '../../modules/maps/maps.slice';
import projectReducer, {addedDataset, addedSampleSpotIdToUpload} from '../../modules/project/projects.slice';
import spotReducer from '../../modules/spots/spots.slice';
import userReducer from '../../modules/user/userProfile.slice';
import {selectConflictCount} from '../files/syncConflicts.helpers';

const mockServer = {getMyProjects: jest.fn()};
const mockApplyServerDownloads = jest.fn();
const mockInitializeImageUpload = jest.fn();
const mockMergeServerProject = jest.fn();
const mockUpload = {
  classifyServerDatasets: jest.fn(),
  deleteDatasetsGoneFromServer: jest.fn(),
  getServerDatasets: jest.fn(),
  uploadDatasetDeletes: jest.fn(),
  uploadDatasetsByIds: jest.fn(),
  uploadDeletions: jest.fn(),
  uploadProject: jest.fn(),
};
let mockStore;

jest.mock('../files/useDownload', () => ({
  __esModule: true,
  default: () => ({applyServerDownloads: mockApplyServerDownloads, mergeServerProject: mockMergeServerProject}),
  isDownloadRunning: () => false,
}));
jest.mock('../files/useUpload', () => ({__esModule: true, default: () => mockUpload, isManualSyncRunning: () => false}));
jest.mock('../files/useUploadImages', () => () => ({initializeImageUpload: mockInitializeImageUpload}));
jest.mock('./useServerRequests', () => () => mockServer);
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

// On a cell connection with images set to Wi-Fi only, and a project change to send
const renderHook = () => {
  mockStore = configureStore({
    preloadedState: {
      connections: {
        ...connectionsReducer(undefined, {type: 'init'}),
        isOnline: {isConnected: true, type: 'cellular'},
        isProjectSyncNeeded: true,
        isWifiOnlyForImages: true,
      },
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        datasets: {12: {id: 12, modified_timestamp: 1, name: 'Default'}},
        project: {id: 1, modified_timestamp: 1},
      },
      spot: spotReducer(undefined, {type: 'init'}),
      user: {...userReducer(undefined, {type: 'init'}), encoded_login: 'login'},
    },
    reducer: combineReducers({connections: connectionsReducer, home: homeReducer, map: mapReducer,
      project: projectReducer, spot: spotReducer, user: userReducer}),
  });
  let api;
  const Probe = () => {
    api = useSync();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={mockStore}><Probe/></Provider>);
  });
  return () => api;
};

// What the server check finds, by default nothing changed there
const serverCheckFinds = found => mockUpload.classifyServerDatasets.mockResolvedValue(
  {conflictIds: [], goneDeleteIds: [], isProjectOnServer: true, mergedIds: [], mergedReceivedIds: [], toPull: [], ...found});

const getMissingProjectStatus = () => mockStore.getState().connections.missingProjectStatus;

// The datasets the sync sent, and the samples it said to send with them whatever else changed
const getSentDatasetIds = () => mockUpload.uploadDatasetsByIds.mock.calls[0]?.[0];
const getSentSampleSpotIds = () => [...mockUpload.uploadDatasetsByIds.mock.calls[0][1].sampleSpotIds];

beforeEach(() => {
  mockApplyServerDownloads.mockReset().mockResolvedValue(undefined);
  mockInitializeImageUpload.mockReset().mockResolvedValue({failed: 0, success: 2});
  mockMergeServerProject.mockReset().mockResolvedValue({isSendNeeded: false});
  Object.values(mockUpload).forEach(mockFn => mockFn.mockReset());
  mockUpload.deleteDatasetsGoneFromServer.mockReturnValue({deletedDatasetNames: []});
  Object.values(mockServer).forEach(mockFn => mockFn.mockReset());
  serverCheckFinds();
});

// Saved after a sync, they would go up over what it brought in
it('doesn\'t start a sync the user asked for while something open has unsaved changes', async () => {
  const getApi = renderHook();
  ReactTestRenderer.act(() => {
    mockStore.dispatch(setUnsavedEdit({id: 'memo', isUnsaved: true}));
  });
  expect(await getApi().syncProjectNow()).toEqual({status: SYNC_STATUS.UNSAVED_EDITS});
  expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
});

// Sent without merging the server's copy first, the project would write over it
describe('stopped by an edit started while it ran', () => {
  const sync = async (getApi) => {
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getApi().syncProject();
    });
    return result;
  };

  it.each([
    ['datasets', () => serverCheckFinds({isHeld: true})],
    ['project', () => mockMergeServerProject.mockResolvedValue({isHeld: true})],
  ])('sends nothing when the %s couldn\'t be merged', async (_, hold) => {
    hold();
    expect(await sync(renderHook())).toEqual({status: SYNC_STATUS.UNSAVED_EDITS});
    expect(mockUpload.uploadProject).not.toHaveBeenCalled();
    expect(mockUpload.uploadDeletions).not.toHaveBeenCalled();
    expect(mockUpload.uploadDatasetsByIds).not.toHaveBeenCalled();
  });

  it('says so when it sent the changes here but couldn\'t bring the server\'s in', async () => {
    mockApplyServerDownloads.mockResolvedValue({isHeld: true});
    expect(await sync(renderHook())).toEqual({status: SYNC_STATUS.UNSAVED_EDITS});
    expect(mockUpload.uploadProject).toHaveBeenCalled();
  });
});

describe('the project', () => {
  // Nothing of this device's waiting to go up: no project change flagged, and dataset 12 as last synced
  const renderWithNothingToSend = () => {
    const getApi = renderHook();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(clearProjectSyncNeeded());
      mockStore.dispatch(setLastSyncedDatasets([{id: '12', modified_timestamp: 1}]));
    });
    return getApi;
  };

  const sync = async (getApi) => {
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject();
    });
  };

  // So what goes up has the server's changes in it, rather than writing over them
  it('is merged with the server\'s before it goes up', async () => {
    const calls = [];
    mockMergeServerProject.mockImplementation(async () => {
      calls.push('merge');
      return {isSendNeeded: false};
    });
    mockUpload.uploadProject.mockImplementation(async () => {
      calls.push('upload');
    });
    await sync(renderHook());
    expect(calls).toEqual(['merge', 'upload']);
  });

  // Changed there between the merge and the upload, which would have written over it
  it('is merged and sent again when the server\'s copy changed meanwhile', async () => {
    mockMergeServerProject.mockResolvedValueOnce({isSendNeeded: true, serverTimestamp: 7})
      .mockResolvedValue({isSendNeeded: true, serverTimestamp: 9});
    mockUpload.uploadProject.mockResolvedValueOnce(true).mockResolvedValue(false);
    await sync(renderHook());
    expect(mockUpload.uploadProject.mock.calls).toEqual([[{expectedTimestamp: 7}], [{expectedTimestamp: 9}]]);
    expect(mockUpload.uploadDatasetsByIds).toHaveBeenCalled();
  });

  it('isn\'t sent again when something open was edited meanwhile', async () => {
    mockMergeServerProject.mockResolvedValueOnce({isSendNeeded: true, serverTimestamp: 7})
      .mockResolvedValue({isHeld: true});
    mockUpload.uploadProject.mockResolvedValue(true);
    await sync(renderHook());
    expect(mockUpload.uploadProject).toHaveBeenCalledTimes(1);
    expect(mockUpload.uploadDatasetsByIds).not.toHaveBeenCalled();
  });

  it('fails the sync when the server\'s copy keeps changing', async () => {
    mockUpload.uploadProject.mockResolvedValue(true);
    const getApi = renderHook();
    await ReactTestRenderer.act(async () => {
      await expect(getApi().syncProject()).rejects.toThrow('kept changing');
    });
    expect(mockUpload.uploadProject).toHaveBeenCalledTimes(3);
  });

  it('goes up when the merge left the server lacking something, with nothing flagged here', async () => {
    mockMergeServerProject.mockResolvedValue({isSendNeeded: true});
    await sync(renderWithNothingToSend());
    expect(mockUpload.uploadProject).toHaveBeenCalled();
  });

  it('stays down when neither side has anything the other lacks', async () => {
    await sync(renderWithNothingToSend());
    expect(mockMergeServerProject).toHaveBeenCalled();
    expect(mockUpload.uploadProject).not.toHaveBeenCalled();
  });

  // A delete held by a conflict, or one that failed to go up, changes nothing that would send the project
  it('sends the deletes waiting to be recorded, whether or not the project goes up', async () => {
    await sync(renderWithNothingToSend());
    expect(mockUpload.uploadDeletions).toHaveBeenCalled();
  });

  // The server keeps what an upload leaves out, so the project's reply would bring back what was deleted here. The
  // datasets' uploads delete Spots, recorded once they are up, and datasets are recorded once deleted there.
  it('records the deletes before the project goes up, and again once the datasets are up and deleted', async () => {
    const calls = [];
    mockUpload.uploadDeletions.mockImplementation(async () => calls.push('deletes'));
    mockUpload.uploadProject.mockImplementation(async () => {
      calls.push('project');
    });
    mockUpload.uploadDatasetsByIds.mockImplementation(async () => {
      calls.push('datasets');
      return [];
    });
    mockUpload.uploadDatasetDeletes.mockImplementation(async () => calls.push('dataset deletes'));
    await sync(renderHook());
    expect(calls).toEqual(['deletes', 'project', 'datasets', 'dataset deletes', 'deletes']);
  });

  // Deleting one takes its Spots out of the tags and memos, which the merge would take for changes made here
  it('is merged before the datasets gone from the server are deleted, and sent after', async () => {
    const calls = [];
    mockMergeServerProject.mockImplementation(async () => {
      calls.push('merge');
      return {isSendNeeded: true};
    });
    mockUpload.deleteDatasetsGoneFromServer.mockImplementation(() => {
      calls.push('delete');
      return {deletedDatasetNames: ['Gone']};
    });
    mockUpload.uploadProject.mockImplementation(async () => {
      calls.push('send');
    });
    await sync(renderHook());
    expect(calls).toEqual(['merge', 'delete', 'send']);
  });

  // Its Spots go back in their tags and memos only once they are here, after the project went up
  it('goes up again when a dataset brought back put its Spots back in their tags', async () => {
    mockApplyServerDownloads.mockResolvedValue({areLinksRestored: true});
    serverCheckFinds({toPull: [{id: 13}]});
    const getApi = renderHook();
    await sync(getApi);
    const uploadCount = mockUpload.uploadProject.mock.calls.length;
    mockUpload.uploadProject.mockClear();
    mockApplyServerDownloads.mockResolvedValue({areLinksRestored: false});
    await sync(getApi);
    expect(uploadCount).toBe(mockUpload.uploadProject.mock.calls.length + 1);
  });

  // Never there, so there is nothing to merge with, and it goes up whole
  it('isn\'t merged when the server doesn\'t have it', async () => {
    serverCheckFinds({isProjectOnServer: false});
    await sync(renderHook());
    expect(mockMergeServerProject).not.toHaveBeenCalled();
    expect(mockUpload.uploadProject).toHaveBeenCalled();
  });
});

it('sends, uploads images, then brings down changes, saying as each step ends', async () => {
  const getApi = renderHook();
  // What has run by the end of each step: sending, images, bringing in
  const steps = [];
  const onStepDone = stepKey => steps.push([stepKey, ...[mockUpload.uploadProject, mockInitializeImageUpload,
    mockApplyServerDownloads].map(mockFn => mockFn.mock.calls.length)]);
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true, onStepDone: onStepDone});
  });
  expect(steps).toEqual([[SYNC_STEP.SEND, 1, 0, 0], [SYNC_STEP.IMAGES, 1, 1, 0], [SYNC_STEP.BRING_IN, 1, 1, 1]]);
  expect(result).toEqual(expect.objectContaining({imageStatus: {failed: 0, success: 2}, status: SYNC_STATUS.DONE}));
});

// Another sync would only have it refused again
it('doesn\'t say to retry a dataset the server refused as deleted, which waits for the user', async () => {
  const getApi = renderHook();
  mockUpload.uploadDatasetsByIds.mockImplementation(async (ids) => {
    mockStore.dispatch(setConflictedDatasetIds(ids));
    return [];
  });
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject();
  });
  expect(result).toEqual(expect.objectContaining({conflictCount: 1, hasUnsentDatasets: false}));
});

// For the summary at the end of a sync the user asked for. A dataset merged brought in the server's changes too, and
// one the server turned down wasn't sent.
it('reports the datasets sent, brought in and deleted', async () => {
  mockUpload.deleteDatasetsGoneFromServer.mockReturnValue({deletedDatasetNames: ['Gone']});
  serverCheckFinds({mergedIds: ['13'], mergedReceivedIds: ['13'],
    toPull: [{id: 14, modified_timestamp: 5}]});
  const getApi = renderHook();
  ReactTestRenderer.act(() => {
    mockStore.dispatch(addedDataset({id: 15, modified_timestamp: 9, name: 'Changed here'}));
  });
  // The server takes 15, which records it as synced, and turns down 12, which stays to send
  const datasetTimestamp = id => mockStore.getState().project.datasets[id].modified_timestamp;
  mockUpload.uploadDatasetsByIds.mockImplementation(() => {
    mockStore.dispatch(setLastSyncedDatasets([{id: '15', modified_timestamp: datasetTimestamp(15)}]));
  });
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true});
  });
  expect(getSentDatasetIds()).toEqual(['12', '15']);
  expect(result).toEqual(expect.objectContaining({
    deletedDatasetNames: ['Gone'],
    hasUnsentDatasets: true,
    isProjectSent: true,
    receivedDatasetIds: ['14', '13'],
    sentDatasetIds: ['15'],
  }));
});

// A merge that found only Spots in conflict took nothing from the server
it('reports a merged dataset as brought in only if the merge took something from the server', async () => {
  serverCheckFinds({mergedIds: ['12', '13'], mergedReceivedIds: ['13']});
  const getApi = renderHook();
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true});
  });
  expect(result).toEqual(expect.objectContaining({receivedDatasetIds: ['13']}));
});

// A merge moves the dataset's timestamp, so it goes up with nothing of its own changed here, as when its only change
// is a Spot held in conflict, and takes the project with it. Neither is reported as sent then.
it.each([
  ['none of its Spots went up', [], []],
  ['one of its Spots went up', ['12'], ['12']],
])('reports a merged dataset as sent only if one of its Spots went up: %s', async (_, spotChangeSentIds, sentIds) => {
  serverCheckFinds({mergedIds: ['12']});
  const getApi = renderHook();
  ReactTestRenderer.act(() => {
    mockStore.dispatch(clearProjectSyncNeeded());
  });
  mockUpload.uploadDatasetsByIds.mockImplementation(async () => {
    mockStore.dispatch(setLastSyncedDatasets([{id: '12', modified_timestamp: 1}]));
    return spotChangeSentIds;
  });
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true});
  });
  expect(mockUpload.uploadProject).toHaveBeenCalled();
  expect(result).toEqual(expect.objectContaining({isProjectSent: false, sentDatasetIds: sentIds}));
});

it('sends nothing when the user asked and a dataset is in conflict whole', async () => {
  serverCheckFinds({conflictIds: ['12']});
  const getApi = renderHook();
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true});
  });
  expect(result).toEqual({status: SYNC_STATUS.CONFLICTS});
  expect(mockUpload.uploadProject).not.toHaveBeenCalled();
  expect(mockApplyServerDownloads).not.toHaveBeenCalled();
  expect(mockStore.getState().connections.conflictedDatasetIds).toEqual(['12']);
});

it('syncs the rest around a dataset in conflict when no one asked', async () => {
  serverCheckFinds({conflictIds: ['12']});
  const getApi = renderHook();
  await ReactTestRenderer.act(async () => {
    await getApi().syncProject();
  });
  expect(mockUpload.uploadProject).toHaveBeenCalled();
  expect(mockApplyServerDownloads).toHaveBeenCalled();
});

// Deleting a dataset leaves its conflict recorded, and with no copy here to keep it could never be resolved
it('doesn\'t stop for a conflict of a dataset no longer on this device', async () => {
  serverCheckFinds({conflictIds: ['99']});
  const getApi = renderHook();
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true});
  });
  expect(result.status).toBe(SYNC_STATUS.DONE);
  expect(mockUpload.uploadProject).toHaveBeenCalled();
});

// Listed as not on strabospot.org, as a save opened can leave it, its dataset looks unchanged and would never send it
describe('a sample not on strabospot.org yet, in a dataset with nothing else to send', () => {
  const syncWithSampleToSend = async ({isUserStarted}) => {
    const getApi = renderHook();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(addedDataset({id: 13, modified_timestamp: 3, name: 'Samples', spotIds: [7]}));
      mockStore.dispatch(setLastSyncedDatasets([{id: '13', modified_timestamp: 3}]));
      mockStore.dispatch(addedSampleSpotIdToUpload(7));
    });
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject({isUserStarted: isUserStarted});
    });
  };

  it('goes up with its dataset when the user asks', async () => {
    await syncWithSampleToSend({isUserStarted: true});
    expect(getSentDatasetIds()).toEqual(['12', '13']);
    expect(getSentSampleSpotIds()).toEqual(['7']);
  });

  // One that can't go up, as in conflict, would otherwise send its dataset again on every sync
  it('is left to the user\'s sync by auto sync', async () => {
    await syncWithSampleToSend({isUserStarted: false});
    expect(getSentDatasetIds()).toEqual(['12']);
    expect(getSentSampleSpotIds()).toEqual([]);
  });
});

describe('a project the server doesn\'t have', () => {
  // Dataset 13 was synced before unless the test says otherwise; 12 never was
  const syncWithoutProjectOnServer = async ({isUserStarted = false, wasSynced = true} = {}) => {
    serverCheckFinds({isProjectOnServer: false});
    const getApi = renderHook();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(addedDataset({id: 13, modified_timestamp: 3, name: 'Unchanged'}));
      if (wasSynced) mockStore.dispatch(setLastSyncedDatasets([{id: '13', modified_timestamp: 3}]));
    });
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getApi().syncProject({isUserStarted: isUserStarted});
    });
    return {...result, getApi};
  };

  // Not up yet, so the sync is what puts it there
  it('goes up whole when it was never synced', async () => {
    const result = await syncWithoutProjectOnServer({wasSynced: false});
    expect(getSentDatasetIds()).toEqual(['12', '13']);
    expect(result.status).toBe(SYNC_STATUS.DONE);
    expect(getMissingProjectStatus()).toBeNull();
  });

  // Deleted there, maybe on purpose, so neither putting it back nor sending part of it happens without the user
  it.each([['auto sync', false], ['a sync the user asked for', true]])(
    'waits for the user\'s choice when it was synced before, from %s', async (name, isUserStarted) => {
      const result = await syncWithoutProjectOnServer({isUserStarted: isUserStarted});
      expect(result.status).toBe(SYNC_STATUS.MISSING_ON_SERVER);
      expect(mockUpload.uploadProject).not.toHaveBeenCalled();
      expect(mockUpload.uploadDatasetsByIds).not.toHaveBeenCalled();
      expect(mockApplyServerDownloads).not.toHaveBeenCalled();
      expect(getMissingProjectStatus()).toBe(MISSING_PROJECT_STATUS.MISSING);
      expect(selectConflictCount(mockStore.getState())).toBe(1);
    });

  // Every dataset counts as never uploaded, so the sync puts it all back
  it('goes up whole once the user chooses to upload it again', async () => {
    const {getApi} = await syncWithoutProjectOnServer();
    ReactTestRenderer.act(() => mockStore.dispatch(choseUploadProjectAgain()));
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject();
    });
    expect(getSentDatasetIds()).toEqual(['12', '13']);
    expect(getMissingProjectStatus()).toBeNull();
  });

  // Restored there before the choice: what it was synced with still tells which side changed, so a dataset changed on
  // both is merged rather than kept whole
  it('keeps what it was synced with when the server has it after all', async () => {
    const {getApi} = await syncWithoutProjectOnServer();
    ReactTestRenderer.act(() => mockStore.dispatch(choseUploadProjectAgain()));
    serverCheckFinds();
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject();
    });
    expect(mockStore.getState().connections.lastSyncedDatasetTimestamps).toEqual({13: 3});
    expect(getMissingProjectStatus()).toBeNull();
  });

  it('isn\'t synced at all once the user keeps it on this device', async () => {
    const {getApi} = await syncWithoutProjectOnServer();
    ReactTestRenderer.act(() => mockStore.dispatch(keptMissingProjectOnDevice()));
    mockUpload.classifyServerDatasets.mockClear();
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getApi().syncProject({isUserStarted: true});
    });
    expect(result.status).toBe(SYNC_STATUS.KEPT_ON_DEVICE);
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
  });

  // Opened from the device, its datasets are recorded as opened, so unchanged ones wouldn't count as changes to send
  it('goes up whole when a copy opened from the device was never on the server', async () => {
    serverCheckFinds({isProjectOnServer: false});
    const getApi = renderHook();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(addedDataset({id: 13, modified_timestamp: 3, name: 'Unchanged'}));
      mockStore.dispatch(openedProjectFromDevice({12: 1, 13: 3}));
    });
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject({isUserStarted: true});
    });
    expect(getSentDatasetIds()).toEqual(['12', '13']);
  });

  // With no server copy left to compare with, keeping a dataset's copy would put part of the project back
  it('drops the conflicts it had once found missing', async () => {
    serverCheckFinds({isProjectOnServer: false});
    const getApi = renderHook();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(setLastSyncedDatasets([{id: '12', modified_timestamp: 1}]));
      mockStore.dispatch(setConflictedDatasetIds(['12']));
    });
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject();
    });
    expect(mockStore.getState().connections.conflictedDatasetIds).toEqual([]);
    expect(selectConflictCount(mockStore.getState())).toBe(1);  // Only the missing project
  });

  // As after a restore on the server
  it('syncs as before once the server has it again', async () => {
    const getApi = renderHook();
    ReactTestRenderer.act(() => mockStore.dispatch(setProjectMissingOnServer(true)));
    let result;
    await ReactTestRenderer.act(async () => {
      result = await getApi().syncProject();
    });
    expect(getMissingProjectStatus()).toBeNull();
    expect(result.status).toBe(SYNC_STATUS.DONE);
    expect(mockUpload.uploadProject).toHaveBeenCalled();
  });
});

it('moves images on any connection when the user asked', async () => {
  const getApi = renderHook();
  await ReactTestRenderer.act(async () => {
    await getApi().syncProject({isUserStarted: true});
  });
  expect(mockInitializeImageUpload).toHaveBeenCalled();
  expect(mockApplyServerDownloads).toHaveBeenCalledWith([], expect.objectContaining({isWifiOnlyIgnored: true}));
});

it('keeps images to Wi-Fi when no one asked', async () => {
  const getApi = renderHook();
  await ReactTestRenderer.act(async () => {
    await getApi().syncProject();
  });
  expect(mockInitializeImageUpload).not.toHaveBeenCalled();
  expect(mockApplyServerDownloads).toHaveBeenCalledWith([], expect.objectContaining({isWifiOnlyIgnored: false}));
});

// Images go wrong on their own: what was sent stays sent, and the next sync tries the images again
it('reports a failed image upload and finishes the sync', async () => {
  mockInitializeImageUpload.mockRejectedValue(Error('No space'));
  const getApi = renderHook();
  let result;
  await ReactTestRenderer.act(async () => {
    result = await getApi().syncProject({isUserStarted: true});
  });
  expect(result.imageError.message).toBe('No space');
  expect(result.status).toBe(SYNC_STATUS.DONE);
  expect(mockStore.getState().connections.isPendingImagesChanges).toBe(true);
});

describe('the check for changes on the server to bring in', () => {
  // Dataset 12 last synced at 1, and the server's copy at 2, unless a test says otherwise
  const renderSynced = () => {
    const getApi = renderHook();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(setLastSyncedDatasets([{id: '12', modified_timestamp: 1}]));
    });
    mockUpload.getServerDatasets.mockResolvedValue([{id: 12, modified_timestamp: 2, name: 'Default'}]);
    mockServer.getMyProjects.mockResolvedValue({projects: [{id: 9, modified_timestamp: 9}, {id: 1, modified_timestamp: 2}]});
    return getApi;
  };

  const check = async (getApi) => {
    await ReactTestRenderer.act(async () => {
      await getApi().checkForIncomingChanges();
    });
  };

  const getIncoming = () => mockStore.getState().connections.incomingChanges;

  it('records what changed there, and changes nothing else', async () => {
    const getApi = renderSynced();
    await check(getApi);
    expect(getIncoming()).toEqual({datasetNames: ['Default']});
    expect(mockUpload.classifyServerDatasets).not.toHaveBeenCalled();
    expect(mockMergeServerProject).not.toHaveBeenCalled();
    expect(mockApplyServerDownloads).not.toHaveBeenCalled();
  });

  it('records nothing for a project not uploaded yet', async () => {
    const getApi = renderSynced();
    mockUpload.getServerDatasets.mockResolvedValue(null);
    await check(getApi);
    expect(getIncoming()).toBeNull();
  });

  it('doesn\'t ask while a sync runs', async () => {
    const getApi = renderSynced();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(setAutoSyncing(true));
    });
    await check(getApi);
    expect(mockUpload.getServerDatasets).not.toHaveBeenCalled();
  });

  // What it found would be out of date, as the sync brought it in
  it('drops what it found when a sync ran while it asked', async () => {
    const getApi = renderSynced();
    mockServer.getMyProjects.mockImplementation(async () => {
      await getApi().syncProject();
      return {projects: [{id: 1, modified_timestamp: 2}]};
    });
    await check(getApi);
    expect(getIncoming()).toBeNull();
  });

  // The list holds every project of the user's, and only this one's timestamp counts
  it('goes by this project\'s row in the list of projects', async () => {
    const getApi = renderSynced();
    mockUpload.getServerDatasets.mockResolvedValue([{id: 12, modified_timestamp: 1, name: 'Default'}]);
    mockServer.getMyProjects.mockResolvedValue({projects: [{id: 9, modified_timestamp: 9}, {id: 1, modified_timestamp: 1}]});
    await check(getApi);
    expect(getIncoming()).toBeNull();
    mockServer.getMyProjects.mockResolvedValue({projects: [{id: 1, modified_timestamp: 2}]});
    await check(getApi);
    expect(getIncoming()).toEqual({datasetNames: []});
  });

  it('is cleared by a sync that runs to its end', async () => {
    const getApi = renderSynced();
    await check(getApi);
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject();
    });
    expect(getIncoming()).toBeNull();
  });

  it('leaves what it found for a sync the user started that stopped at a conflict', async () => {
    const getApi = renderSynced();
    await check(getApi);
    serverCheckFinds({conflictIds: ['12']});
    await ReactTestRenderer.act(async () => {
      await getApi().syncProject({isUserStarted: true});
    });
    expect(getIncoming()).not.toBeNull();
  });
});
