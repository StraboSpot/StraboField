// Pure sync-conflict detection rules, extracted from useDownload so the timestamp comparison logic can
// be reasoned about and tested in isolation. These functions take raw values (no store / network / RNFS
// access) and return a classification; the hooks own the I/O and dispatching.

import {createSelector} from '@reduxjs/toolkit';

import {isEmpty} from '../../shared/helpers';

export const DATASET_STATUS = {IN_SYNC: 'in-sync', CONFLICT: 'conflict', PULL: 'pull'};

// Each dataset's modified_timestamp by its id, as the sync keeps them. Takes the datasets object of the project slice.
export const getDatasetTimestamps = datasets => Object.fromEntries(
  Object.values(datasets).filter(dataset => !isEmpty(dataset)).map(dataset => [dataset.id, dataset.modified_timestamp]));

// The server's timestamp for a dataset as this device last had it: recorded at its last sync, or, opened from the
// device and not yet checked, the one it was opened with
export const getDatasetBase = (connections, datasetId) => (
  connections.lastSyncedDatasetTimestamps[datasetId] ?? connections.uncheckedDatasetTimestamps[datasetId]);

// The ids, as strings, of the datasets with changes the server doesn't have. The server keeps the timestamp it is sent,
// so one has them while its modified_timestamp is other than its base, and one with no base has never been uploaded.
export const selectPendingUploadDatasetIds = createSelector(
  [state => state.project.datasets, state => state.connections],
  (datasets, connections) => Object.entries(getDatasetTimestamps(datasets))
    .filter(([id, timestamp]) => timestamp !== getDatasetBase(connections, id))
    .map(([id]) => id),
);

// Route one server dataset: one whose server copy has moved off its base (none, when not on this device) is a conflict
// with a pending local edit and a safe pull without one; otherwise it's in sync. Comparing to the base, rather than a
// plain > check, catches both edit orderings and tolerates clock skew.
export const classifyDatasetChange = ({serverTimestamp, base, isPendingLocalEdit}) => {
  if (base != null && serverTimestamp === base) return DATASET_STATUS.IN_SYNC;
  return isPendingLocalEdit ? DATASET_STATUS.CONFLICT : DATASET_STATUS.PULL;
};
