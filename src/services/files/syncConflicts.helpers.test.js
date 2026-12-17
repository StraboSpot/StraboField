import {getDatasetTimestamps, mergeDatasetSpots, selectPendingUploadDatasetIds} from './syncConflicts.helpers';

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

  // Each Spot here is given as [id, timestamp here or none, timestamp there or none, record or none]
  const merge = (spotsGiven, {deletedSpotIds = [], movedSpots = []} = {}) => {
    const local = spotsGiven.filter(([, here]) => here !== undefined);
    return mergeDatasetSpots({
      base: BASE,
      deletedSpotIds: deletedSpotIds,
      expectedTimestamps: Object.fromEntries(spotsGiven.filter(given => given.length > 3)
        .map(([id, , , record]) => [id, record])),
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
      base: 300, deletedSpotIds: [], expectedTimestamps: {}, localSpotIds: [1], movedSpots: [],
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

    // Kept over a conflict with no base at all, as when opened from the device: this device's copy is the one kept
    it('counts every Spot here as changed with no base for the dataset', () => {
      const {conflictSpotIds, spotIds, spotsToTake} = mergeDatasetSpots({
        base: -Infinity, deletedSpotIds: [], expectedTimestamps: {}, localSpotIds: [1], movedSpots: [],
        serverSpots: [makeSpot(1, 160), makeSpot(2, 180)], spots: {1: makeSpot(1, 50)},
      });
      expect(conflictSpotIds).toEqual(['1']);
      expect(spotIds).toEqual([1, 2]);
      expect(spotsToTake.map(spot => spot.properties.id)).toEqual([2]);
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
    const mergeWithNoBase = spotsGiven => mergeDatasetSpots({
      base: undefined,
      deletedSpotIds: [],
      expectedTimestamps: Object.fromEntries(spotsGiven.filter(given => given.length > 3)
        .map(([id, , , record]) => [id, record])),
      localSpotIds: spotsGiven.filter(([, here]) => here !== undefined).map(([id]) => id),
      movedSpots: [],
      serverSpots: spotsGiven.filter(([, , there]) => there !== undefined).map(([id, , there]) => makeSpot(id, there)),
      spots: Object.fromEntries(spotsGiven.filter(([, here]) => here !== undefined)
        .map(([id, here]) => [id, makeSpot(id, here)])),
    });

    it('leaves to the user each Spot with no record that differs or is on one side only', () => {
      const {conflictSpotIds, spotIds, spotsToTake} = mergeWithNoBase(
        [[1, 50, 160], [2, undefined, 180], [3, 70, undefined], [4, 90, 90]]);
      expect(conflictSpotIds).toEqual(['1', '3', '2']);
      expect(spotIds).toEqual([1, 3, 4]);  // As it is here until the user chooses
      expect(spotsToTake).toEqual([]);
    });

    it('still goes by the record for a Spot it holds', () => {
      const {conflictSpotIds, spotsToTake} = mergeWithNoBase([[1, 200, 50, 50], [2, 200, 160, 50]]);
      expect(conflictSpotIds).toEqual(['2']);
      expect(spotsToTake).toEqual([]);
    });
  });
});
