import {
  compareDatasetsWithServer,
  getDatasetTimestamps,
  getIncomingChanges,
  mergeDatasetSpots,
  selectPendingUploadDatasetIds,
} from './syncConflicts.helpers';
import {makeServerCopies} from '../../../jest/serverCopies';

// Project 1 synced at 5 with dataset 12 at 4, holding Spot 1, unless a test says otherwise
const makeState = ({
  conflictedDatasetIds = [],
  conflictedSpots = [],
  datasets = {12: {id: 12, modified_timestamp: 4, name: 'Default', spotIds: [1]}},
  deletedDatasetsToUpload = [],
  lastSyncedDatasetTimestamps = {12: 4},
  lastSyncedProjectTimestamp = 5,
  readOnlyDatasetsIds = [],
  uncheckedDatasetTimestamps = {},
} = {}) => ({
  connections: {conflictedDatasetDeletes: [], conflictedDatasetNames: [], conflictedDatasetIds, conflictedSpots, lastSyncedDatasetTimestamps, lastSyncedProjectTimestamp,
    uncheckedDatasetTimestamps},
  project: {datasets, deletedDatasetsToUpload, deletedSpotsToUpload: [], expectedServerCopies: makeServerCopies({}),
    movedSpotsToUpload: [], project: {id: 1, modified_timestamp: 9}, readOnlyDatasetsIds},
  spot: {spots: {1: {properties: {id: 1}}}},
});

describe('comparing the datasets with the server\'s', () => {
  const compare = (state, serverDatasets, isDatasetListReceived = true) => compareDatasetsWithServer(
    makeState(state), serverDatasets, {isDatasetListReceived, projectId: 1});
  const getIds = serverDatasets => serverDatasets.map(serverDataset => serverDataset.id);

  it('leaves alone a dataset unchanged on both sides', () => {
    const {changedThere, toMerge, toPull} = compare({}, [{id: 12, modified_timestamp: 4}]);
    expect([changedThere, toMerge, toPull]).toEqual([[], [], []]);
  });

  it('pulls a dataset changed only there, and one new there', () => {
    const {changedThere, toMerge, toPull} = compare({}, [{id: 12, modified_timestamp: 6}, {id: 13, modified_timestamp: 6}]);
    expect(getIds(toPull)).toEqual([12, 13]);
    expect(getIds(changedThere)).toEqual([12, 13]);
    expect(toMerge).toEqual([]);
  });

  it('merges a dataset changed on both sides', () => {
    const {changedThere, toMerge, toPull} = compare({datasets: {12: {id: 12, modified_timestamp: 8, spotIds: [1]}}},
      [{id: 12, modified_timestamp: 6}]);
    expect(getIds(toMerge)).toEqual([12]);
    expect(getIds(changedThere)).toEqual([12]);
    expect(toPull).toEqual([]);
  });

  // Opened from the device, the copy opened stands in for the base, and is now known to be the server's
  it('records the base of a dataset opened from the device that is still the server\'s copy', () => {
    const {checkedDatasets, toMerge, toPull} = compare(
      {lastSyncedDatasetTimestamps: {}, uncheckedDatasetTimestamps: {12: 4}}, [{id: 12, modified_timestamp: 4}]);
    expect(checkedDatasets).toEqual([{id: 12, modified_timestamp: 4}]);
    expect([toMerge, toPull]).toEqual([[], []]);
  });

  it('settles the delete of a dataset deleted here that the server doesn\'t have', () => {
    const deletedDatasetsToUpload = [{datasetId: 13, deletedTimestamp: 7}, {datasetId: 14, deletedTimestamp: 7}];
    const {changedThere, settledDeleteIds} = compare({deletedDatasetsToUpload},
      [{id: 12, modified_timestamp: 4}, {id: 14, modified_timestamp: 6}]);
    expect(settledDeleteIds).toEqual([13]);
    expect(changedThere).toEqual([]);  // 14 was deleted here, so nothing of it comes down
  });

  // Deleting it there would take a change made on another device with it. With no base, nothing says it didn't change.
  it('sends the delete of a dataset only while the server has it as this device last did', () => {
    const {deleteConflicts, deleteIdsToSend} = compare({
      datasets: {},
      deletedDatasetsToUpload: [12, 13, 14].map(id => ({datasetId: id, deletedTimestamp: 7})),
      lastSyncedDatasetTimestamps: {12: 4, 13: 4},
    }, [{id: 12, modified_timestamp: 4}, {id: 13, modified_timestamp: 6}, {id: 14, modified_timestamp: 4}]);
    expect(deleteIdsToSend).toEqual([12]);
    expect(getIds(deleteConflicts)).toEqual([13, 14]);
  });

  it('deletes here a dataset gone from the server and unchanged here', () => {
    expect(compare({}, [])).toEqual(expect.objectContaining({goneConflictIds: [], goneDeleteIds: ['12']}));
  });

  it('leaves to the user a dataset gone from the server and edited here', () => {
    const {goneConflictIds, goneDeleteIds} = compare({datasets: {12: {id: 12, modified_timestamp: 8, spotIds: [1]}}}, []);
    expect([goneConflictIds, goneDeleteIds]).toEqual([['12'], []]);
  });

  it('leaves to the user a dataset gone from the server while a dataset is read only', () => {
    expect(compare({readOnlyDatasetsIds: [12]}, []).goneConflictIds).toEqual(['12']);
  });

  // An empty reply says nothing of which datasets the server has
  it('finds no dataset gone from an empty reply', () => {
    expect(compare({}, [], false)).toEqual(expect.objectContaining({goneConflictIds: [], goneDeleteIds: []}));
  });
});

describe('the changes on the server to bring in', () => {
  // Synced at 5 with dataset 12 at 4, unless a test says otherwise
  const getIncoming = ({
    serverDatasets = [{id: 12, modified_timestamp: 4, name: 'Default'}],
    serverProjectTimestamp = 5,
    ...state
  } = {}) => getIncomingChanges(makeState(state), {serverDatasets, serverProjectTimestamp});

  it('are none when nothing changed there since the last sync', () => {
    expect(getIncoming()).toBeNull();
  });

  // Changes made here move the timestamps here, not the server's
  it('are none when only this device changed things', () => {
    expect(getIncoming({datasets: {12: {id: 12, modified_timestamp: 8, name: 'Default'}}})).toBeNull();
  });

  it('include a dataset changed there', () => {
    expect(getIncoming({serverDatasets: [{id: 12, modified_timestamp: 6, name: 'Default'}], serverProjectTimestamp: 6}))
      .toEqual({datasetNames: ['Default']});
  });

  it('include a dataset added there', () => {
    const serverDatasets = [{id: 12, modified_timestamp: 4, name: 'Default'}, {id: 13, modified_timestamp: 6, name: 'B'}];
    expect(getIncoming({serverDatasets, serverProjectTimestamp: 6}).datasetNames).toEqual(['B']);
  });

  it('include a dataset synced before and deleted there', () => {
    expect(getIncoming({serverDatasets: [], serverProjectTimestamp: 6}).datasetNames).toEqual(['Default']);
  });

  it('leave out a dataset never synced, which the server never had', () => {
    expect(getIncoming({lastSyncedDatasetTimestamps: {}, serverDatasets: []})).toBeNull();
  });

  it('name no dataset when only the project\'s own record changed there', () => {
    expect(getIncoming({serverProjectTimestamp: 6})).toEqual({datasetNames: []});
  });

  // It shows as a conflict already
  it('leave out a dataset in conflict whole', () => {
    expect(getIncoming({conflictedDatasetIds: ['12'], serverDatasets: [{id: 12, modified_timestamp: 6}]})).toBeNull();
  });

  // Its delete goes up with the next sync
  it('leave out a dataset deleted here', () => {
    expect(getIncoming({
      datasets: {},
      deletedDatasetsToUpload: [{datasetId: 12, deletedTimestamp: 7}],
      serverDatasets: [{id: 12, modified_timestamp: 6}],
    })).toBeNull();
  });

  it('go by the timestamp a dataset was opened with, when not yet checked', () => {
    const opened = {lastSyncedDatasetTimestamps: {}, uncheckedDatasetTimestamps: {12: 4}};
    expect(getIncoming(opened)).toBeNull();
    expect(getIncoming({...opened, serverDatasets: [{id: 12, modified_timestamp: 6, name: 'Default'}]}).datasetNames)
      .toEqual(['Default']);
  });

  // Opened from the device, so the copy here stands in for the last sync
  it('go by the project here when there is no sync to go by', () => {
    expect(getIncoming({lastSyncedProjectTimestamp: null, serverProjectTimestamp: 9})).toBeNull();
    expect(getIncoming({lastSyncedProjectTimestamp: null, serverProjectTimestamp: 5})).toEqual({datasetNames: []});
  });
});

describe('the datasets with changes to upload', () => {
  const getPending = (datasets, lastSyncedDatasetTimestamps, uncheckedDatasetTimestamps = {}) => (
    selectPendingUploadDatasetIds({
      connections: {lastSyncedDatasetTimestamps, uncheckedDatasetTimestamps},
      project: {datasets},
    }));

  it('are those changed since they were last synced', () => {
    const datasets = {12: {id: 12, modified_timestamp: 5}, 13: {id: 13, modified_timestamp: 7}};
    expect(getPending(datasets, {12: 4, 13: 7})).toEqual(['12']);
  });

  it('include one never uploaded', () => {
    expect(getPending({12: {id: 12, modified_timestamp: 5}}, {})).toEqual(['12']);
  });

  // An opened copy may be what the server has, which the first sync checks before anything goes up
  it('are those changed since they were opened, when not yet checked', () => {
    const datasets = {12: {id: 12, modified_timestamp: 5}, 13: {id: 13, modified_timestamp: 7}};
    expect(getPending(datasets, {}, {12: 5, 13: 6})).toEqual(['13']);
  });

  it('skip an empty dataset', () => {
    expect(getPending({12: {}}, {})).toEqual([]);
  });
});

it('gives each dataset\'s timestamp by its id', () => {
  expect(getDatasetTimestamps({12: {id: 12, modified_timestamp: 5}, 13: {id: 13, modified_timestamp: 7}}))
    .toEqual({12: 5, 13: 7});
});

// A saved project can hold an empty entry for a dataset, which has no id to give
it('skips an empty dataset', () => {
  expect(getDatasetTimestamps({12: {id: 12, modified_timestamp: 5}, 13: {}})).toEqual({12: 5});
});

// A dataset changed on both sides is merged Spot by Spot; only a Spot changed on both is left for the user
describe('merging a dataset changed on both sides', () => {
  const BASE = 100;  // The dataset's timestamp when this device last synced it
  const makeSpot = (id, timestamp) => ({properties: {id: id, modified_timestamp: timestamp}, type: 'Feature'});

  // Each Spot here is given as [id, timestamp here or none, timestamp there or none, record or none]. A base of null
  // is a dataset with no sync to go by.
  const merge = (spotsGiven, {base = BASE, deletedSpotIds = [], movedSpots = []} = {}) => {
    const local = spotsGiven.filter(([, here]) => here !== undefined);
    return mergeDatasetSpots({
      base: base,
      deletedSpotIds: deletedSpotIds,
      expectedCopies: makeServerCopies(Object.fromEntries(spotsGiven.filter(given => given.length > 3)
        .map(([id, , , record]) => [id, record]))).spots,
      localSpotIds: local.filter(([id]) => !movedSpots.some(move => move.spotId === id && move.datasetId !== 12))
        .map(([id]) => id),
      movedSpots: movedSpots,
      serverSpots: spotsGiven.filter(([, , there]) => there !== undefined).map(([id, , there]) => makeSpot(id, there)),
      spots: Object.fromEntries(local.map(([id, here]) => [id, makeSpot(id, here)])),
    });
  };

  it('takes a Spot changed or added only on the server, and drops one deleted there', () => {
    const {conflictSpotIds, isServerChangeTaken, spotIds, spotsToTake} = merge(
      [[1, 50, 150], [2, undefined, 180], [3, 40, undefined]]);
    expect(conflictSpotIds).toEqual([]);
    expect(isServerChangeTaken).toBe(true);
    expect(spotIds).toEqual([1, 2]);
    expect(spotsToTake.map(spot => spot.properties.id)).toEqual([1, 2]);
  });

  it('keeps a Spot changed only here, for the upload to send', () => {
    const {conflictSpotIds, spotIds, spotsToTake} = merge([[1, 200, 50, 50], [2, 210, undefined, null]]);
    expect(conflictSpotIds).toEqual([]);
    expect(spotIds).toEqual([1, 2]);
    expect(spotsToTake).toEqual([]);
  });

  it('leaves a Spot changed on both sides to the user', () => {
    expect(merge([[1, 200, 160, 50]]).conflictSpotIds).toEqual(['1']);
  });

  it('leaves a Spot edited here and deleted there, or made here with an id the server has, to the user', () => {
    expect(merge([[1, 200, undefined, 50], [2, 210, 220, null]]).conflictSpotIds).toEqual(['1', '2']);
  });

  it('keeps a Spot deleted here, unless the server changed it meanwhile', () => {
    const deleted = merge([[1, undefined, 50, 50], [2, undefined, 170, 50], [3, undefined, undefined, 50]],
      {deletedSpotIds: [1, 2, 3]});
    expect(deleted.conflictSpotIds).toEqual(['2']);
    expect(deleted.spotIds).toEqual([]);
  });

  it('keeps a Spot moved out of the dataset, or into it, unless the server changed it meanwhile', () => {
    const moves = [{datasetId: 13, spotId: 1}, {datasetId: 13, spotId: 2}, {datasetId: 12, spotId: 3}];
    const moved = merge([[1, 50, 50, 50], [2, 50, 170, 50], [3, 60, undefined, 60]], {movedSpots: moves});
    expect(moved.conflictSpotIds).toEqual(['2']);
    expect(moved.spotIds).toEqual([3]);
  });

  // Once the rest of its dataset uploaded, its timestamp no longer shows it changed here, but the user hasn't chosen
  it('leaves a Spot found in conflict before still in conflict, with the server\'s copy as it is now', () => {
    const {conflictSpotIds, spotIds, spotsToTake} = mergeDatasetSpots({
      base: 300, deletedSpotIds: [], expectedCopies: {}, localSpotIds: [1], movedSpots: [],
      serverSpots: [makeSpot(1, 320)], spots: {1: makeSpot(1, 200)}, unresolvedSpotIds: [1],
    });
    expect(conflictSpotIds).toEqual(['1']);
    expect(spotIds).toEqual([1]);
    expect(spotsToTake).toEqual([]);
  });

  it('keeps the Spots both sides have the same', () => {
    expect(merge([[1, 200, 200, 50]])).toEqual(
      {conflictSpotIds: [], isServerChangeTaken: false, newRecords: {}, spotIds: [1], spotsToTake: []});
  });

  // Changed before the app kept a record, so judged by when the dataset was last synced
  describe('with no record of a Spot', () => {
    // Recorded as kept, since once the server's copy is the dataset's base its timestamp no longer shows the change
    it('keeps one edited here since, unless the server changed it since too', () => {
      const {conflictSpotIds, newRecords} = merge([[1, 130, 40], [2, 130, 140]]);
      expect(conflictSpotIds).toEqual(['2']);
      expect(newRecords).toEqual({1: 40});
    });

    it('keeps one made here since, but asks about one older that the server no longer has', () => {
      const {conflictSpotIds, newRecords, spotIds} = merge([[2000, 200, undefined], [500, 130, undefined]]);
      expect(conflictSpotIds).toEqual(['500']);
      expect(spotIds).toEqual([2000, 500]);  // One in conflict stays as it is here until the user chooses
      expect(newRecords).toEqual({2000: null});
    });
  });

  // Opened from the device, so nothing tells which side changed a Spot the record doesn't hold, and the server's copy
  // must not replace the one opened without asking
  describe('with no base for the dataset', () => {
    it('leaves to the user each Spot with no record that differs or is on one side only', () => {
      const {conflictSpotIds, spotIds, spotsToTake} = merge(
        [[1, 50, 160], [2, undefined, 180], [3, 70, undefined], [4, 90, 90]], {base: null});
      expect(conflictSpotIds).toEqual(['1', '3', '2']);
      expect(spotIds).toEqual([1, 3, 4]);  // As it is here until the user chooses
      expect(spotsToTake).toEqual([]);
    });

    it('still goes by the record for a Spot it holds', () => {
      const {conflictSpotIds, spotsToTake} = merge([[1, 200, 50, 50], [2, 200, 160, 50]], {base: null});
      expect(conflictSpotIds).toEqual(['2']);
      expect(spotsToTake).toEqual([]);
    });
  });
});
