import {getDatasetTimestamps} from './syncConflicts.helpers';

it('gives each dataset\'s timestamp by its id', () => {
  expect(getDatasetTimestamps({12: {id: 12, modified_timestamp: 5}, 13: {id: 13, modified_timestamp: 7}}))
    .toEqual({12: 5, 13: 7});
});

// A saved project can hold an empty entry for a dataset, which has no id to give
it('skips an empty dataset', () => {
  expect(getDatasetTimestamps({12: {id: 12, modified_timestamp: 5}, 13: {}})).toEqual({12: 5});
});
