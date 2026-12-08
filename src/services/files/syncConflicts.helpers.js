// Pure sync-conflict detection rules, extracted from useDownload so the timestamp comparison logic can
// be reasoned about and tested in isolation. These functions take raw values (no store / network / RNFS
// access) and return a classification; the hooks own the I/O and dispatching.

import {isEmpty} from '../../shared/helpers';

export const DATASET_STATUS = {IN_SYNC: 'in-sync', CONFLICT: 'conflict', PULL: 'pull'};

// Each dataset's modified_timestamp by its id, as the sync keeps them. Takes the datasets object of the project slice.
export const getDatasetTimestamps = datasets => Object.fromEntries(
  Object.values(datasets).filter(dataset => !isEmpty(dataset)).map(dataset => [dataset.id, dataset.modified_timestamp]));

// A server copy has "moved off base" when its timestamp differs from the base (the server timestamp our
// local copy last synced from). Comparing to the base—rather than a plain > check—catches both edit
// orderings and tolerates clock skew. Falls back to the old > check when no base is recorded yet
// (e.g. right after upgrade), treating a missing local copy as moved.
export const hasServerMovedFromBase = (serverTimestamp, base, localTimestamp) => {
  if (base != null) return serverTimestamp !== base;
  return localTimestamp == null || serverTimestamp > localTimestamp;
};

// Route one server dataset: a moved server copy with a pending local edit is a conflict; a moved server
// copy with no pending edit is a safe pull; otherwise it's in sync.
export const classifyDatasetChange = ({serverTimestamp, base, localTimestamp, isPendingLocalEdit}) => {
  const serverMovedFromBase = hasServerMovedFromBase(serverTimestamp, base, localTimestamp);
  if (!serverMovedFromBase) return {serverMovedFromBase, status: DATASET_STATUS.IN_SYNC};
  return {serverMovedFromBase, status: isPendingLocalEdit ? DATASET_STATUS.CONFLICT : DATASET_STATUS.PULL};
};
