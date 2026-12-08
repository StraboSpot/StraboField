// Pure sync-conflict detection rules, extracted from useDownload so the timestamp comparison logic can
// be reasoned about and tested in isolation. These functions take raw values (no store / network / RNFS
// access) and return a classification; the hooks own the I/O and dispatching.

import {isEmpty, isEqual} from '../../shared/helpers';

export const DATASET_STATUS = {IN_SYNC: 'in-sync', CONFLICT: 'conflict', PULL: 'pull'};

// A server copy has "moved off base" when its timestamp differs from the base (the server timestamp our
// local copy last synced from). Comparing to the base—rather than a plain > check—catches both edit
// orderings and tolerates clock skew. Falls back to the old > check when no base is recorded yet
// (e.g. right after upgrade), treating a missing local copy as moved.
export const hasServerMovedFromBase = (serverTimestamp, base, localTimestamp) => {
  if (base != null) return serverTimestamp !== base;
  return localTimestamp == null || serverTimestamp > localTimestamp;
};

// What differs between a dataset's Spots on this device and on the server, for the user choosing which copy to keep:
// the Spots only on this device, only on the server, and on both but changed since (their timestamps differ), given
// as both copies. Ids are matched as strings, as the server can return them either way.
export const compareDatasetSpots = (deviceSpots, serverSpots) => {
  const serverSpotsById = new Map(serverSpots.map(spot => [String(spot.properties.id), spot]));
  const deviceSpotIds = new Set(deviceSpots.map(spot => String(spot.properties.id)));
  return {
    different: deviceSpots
      .map(deviceSpot => ({deviceSpot, serverSpot: serverSpotsById.get(String(deviceSpot.properties.id))}))
      .filter(({deviceSpot, serverSpot}) => (
        serverSpot && serverSpot.properties.modified_timestamp !== deviceSpot.properties.modified_timestamp)),
    onlyDevice: deviceSpots.filter(spot => !serverSpotsById.has(String(spot.properties.id))),
    onlyServer: serverSpots.filter(spot => !deviceSpotIds.has(String(spot.properties.id))),
  };
};

// Spot properties the app keeps for itself rather than what the user entered, so they say nothing about which copy
// to keep. notesTimestamp changes with every notes edit, and self is the server's own address for the Spot.
const SPOT_KEYS_NOT_COMPARED = ['id', 'modified_timestamp', 'notesTimestamp', 'self'];

// The fields that differ between two copies of a Spot, each with its value in either copy, in key order. The location
// is given as geometry.
export const getSpotDifferences = (deviceSpot, serverSpot) => {
  const differences = [];
  if (!isEqual(deviceSpot.geometry, serverSpot.geometry)) {
    differences.push({device: deviceSpot.geometry, key: 'geometry', server: serverSpot.geometry});
  }
  const keys = [...new Set([...Object.keys(deviceSpot.properties), ...Object.keys(serverSpot.properties)])]
    .filter(key => !SPOT_KEYS_NOT_COMPARED.includes(key))
    .sort();
  keys.forEach((key) => {
    const device = deviceSpot.properties[key];
    const server = serverSpot.properties[key];
    // A field left out on one side and emptied on the other holds nothing on either
    if (!isEqual(device, server) && !(isEmpty(device) && isEmpty(server))) differences.push({device, key, server});
  });
  return differences;
};

// Route one server dataset: a moved server copy with a pending local edit is a conflict; a moved server
// copy with no pending edit is a safe pull; otherwise it's in sync.
export const classifyDatasetChange = ({serverTimestamp, base, localTimestamp, isPendingLocalEdit}) => {
  const serverMovedFromBase = hasServerMovedFromBase(serverTimestamp, base, localTimestamp);
  if (!serverMovedFromBase) return {serverMovedFromBase, status: DATASET_STATUS.IN_SYNC};
  return {serverMovedFromBase, status: isPendingLocalEdit ? DATASET_STATUS.CONFLICT : DATASET_STATUS.PULL};
};
