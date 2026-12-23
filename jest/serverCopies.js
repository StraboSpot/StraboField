// For tests of what the project slice records the server is expected to have of each Spot changed here
// (expectedServerCopies), given and read as its two halves: the timestamps, and the copies, each by Spot id

export const makeServerCopies = (timestamps, copies = {}) => ({
  spots: Object.fromEntries(Object.entries(timestamps).map(([id, timestamp]) => (
    [id, {modified_timestamp: timestamp, ...(copies[id] && {spot: copies[id]})}]))),
});

export const getRecordedTimestamps = ({expectedServerCopies: {spots}}) => Object.fromEntries(
  Object.entries(spots).map(([id, record]) => [id, record.modified_timestamp]));

export const getRecordedCopies = ({expectedServerCopies: {spots}}) => Object.fromEntries(
  Object.entries(spots).filter(([, {spot}]) => spot).map(([id, {spot}]) => [id, spot]));
