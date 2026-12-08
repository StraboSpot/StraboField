import {getDatasetTimestamps, selectPendingUploadDatasetIds} from './syncConflicts.helpers';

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
