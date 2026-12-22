import {isEmpty, isEqual, joinNamesWithMore, pluralize} from '../../../shared/helpers';
import {TRANSFER_DIRECTION} from '../../connections/connections.constants';
import {getFileVersion, getImageVersion} from '../../images/imageFileVersions.helpers';

// Spot properties the app keeps for itself rather than what the user entered, so they say nothing about which copy
// to keep. notesTimestamp changes with every notes edit, and self is the server's own address for the Spot. The same
// go for the records inside a Spot, such as its measurements.
const SPOT_KEYS_NOT_COMPARED = ['id', 'modified_timestamp', 'notesTimestamp', 'self'];

// The fields a record in a list is named by, the first it has going
const RECORD_NAME_KEYS = ['label', 'name'];

// More than this many datasets in a row of a sync's summary are named up to one fewer, and the rest counted
const MAX_NAMED_DATASETS = 3;

/* Internal Functions */

// The datasets of a row of a sync's summary by name, as a list: "Bedding", "Bedding and Faults", "Bedding, Faults and
// Folds", or past MAX_NAMED_DATASETS "Bedding, Faults and 4 other datasets"
const getDatasetList = (datasetIds, datasets) => {
  const names = datasetIds.map(id => datasets[id]?.name || 'an unnamed dataset');
  if (names.length > MAX_NAMED_DATASETS) {
    const namedCount = MAX_NAMED_DATASETS - 1;
    return `${names.slice(0, namedCount).join(', ')} and ${pluralize(names.length - namedCount, 'other dataset')}`;
  }
  return joinWithAnd(names);
};

// What a record in a list is called: its label or name, else its place in the list
const getRecordName = (record, index) => record[getRecordNameKey(record)] || String(index + 1);

// Which field a record is named by, if any
const getRecordNameKey = record => RECORD_NAME_KEYS.find(key => record[key]);

// A record in a list as a step of a path (getNestedDifferences), from its place in each side's list (undefined where
// that side has none). Its name on each side comes from nameKey, which the field holding the name is to be left out of
// what differs by, as the name is shown with the record.
const getRecordStep = (device, deviceIndex, server, serverIndex) => {
  const deviceRecord = device[deviceIndex];
  const serverRecord = server[serverIndex];
  return {
    deviceCount: device.length,
    deviceName: deviceRecord ? getRecordName(deviceRecord, deviceIndex) : null,
    devicePosition: deviceRecord ? deviceIndex + 1 : null,
    id: (deviceRecord ?? serverRecord).id,
    nameKey: getRecordNameKey(deviceRecord ?? {}) ?? getRecordNameKey(serverRecord ?? {}),
    serverCount: server.length,
    serverName: serverRecord ? getRecordName(serverRecord, serverIndex) : null,
    serverPosition: serverRecord ? serverIndex + 1 : null,
    type: deviceRecord?.type ?? serverRecord?.type,
  };
};

// The records of two lists paired by id, matched as strings as the server can give ids either way: each record of this
// device's list with the server's of the same id, then the server's no record here has, each with its place in its list
// (undefined on a side without it)
const pairById = (deviceList, serverList) => {
  const serverIndexesById = new Map(serverList.map((record, index) => [String(record.id), index]));
  const deviceIds = new Set(deviceList.map(record => String(record.id)));
  return [
    ...deviceList.map((record, deviceIndex) => ({deviceIndex, serverIndex: serverIndexesById.get(String(record.id))})),
    ...serverList.flatMap((record, serverIndex) => (deviceIds.has(String(record.id)) ? [] : [{serverIndex}])),
  ];
};

/* Exported Functions */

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

// The images that differ between two copies of a Spot, paired by id ({deviceImage, serverImage}, either null where the
// image is only on the other side): those on one side only, those whose file is not the same version on both, and those
// whose details differ, compared as any record is (getNestedDifferences), which leaves out the id the server gives as a
// string and the version, which is compared on its own as the server gives that of the file it has rather than the one
// its Spot was sent with. fileVersions (imageFileVersions) gives this device's file's version where its Spot does not.
export const getImagesThatDiffer = (deviceImages, serverImages, fileVersions = {}) => {
  const deviceList = deviceImages ?? [];
  const serverList = serverImages ?? [];
  return pairById(deviceList, serverList)
    .map(({deviceIndex, serverIndex}) => ({deviceImage: deviceList[deviceIndex] ?? null,
      serverImage: serverList[serverIndex] ?? null}))
    .filter(({deviceImage, serverImage}) => !deviceImage || !serverImage
      || getFileVersion(deviceImage, fileVersions) !== getImageVersion(serverImage)
      || !isEmpty(getNestedDifferences(deviceImage, serverImage)));
};

// Each value that differs between two copies of a field, however deep, with the path to it: {key} for an object's
// field, and for a record in a list its id, its name and place on each side (null where it is not there) of how many
// (deviceCount, serverCount), and its type, which names the form it was entered with where it has one (a measurement's
// planar_orientation). Records are matched by id, and one on only one side is given whole (isRecord), with null on the
// other. Their order is not compared, as no data is lost whichever copy's order is kept. A field left out on one side
// and emptied on the other holds nothing on either, and a list of records left out is one with none, so each record on
// the other side is still told apart.
export const getNestedDifferences = (device, server, path = []) => {
  const deviceList = device ?? [];
  const serverList = server ?? [];
  if (isRecordList(deviceList, serverList)) {
    return pairById(deviceList, serverList).flatMap(({deviceIndex, serverIndex}) => {
      const recordPath = [...path, getRecordStep(deviceList, deviceIndex, serverList, serverIndex)];
      const deviceRecord = deviceList[deviceIndex] ?? null;
      const serverRecord = serverList[serverIndex] ?? null;
      return deviceRecord && serverRecord ? getNestedDifferences(deviceRecord, serverRecord, recordPath)
        : [{device: deviceRecord, isRecord: true, path: recordPath, server: serverRecord}];
    });
  }
  if (isPlainObject(device) && isPlainObject(server)) {
    return [...new Set([...Object.keys(device), ...Object.keys(server)])]
      .filter(key => !SPOT_KEYS_NOT_COMPARED.includes(key))
      .sort()
      .flatMap(key => getNestedDifferences(device[key], server[key], [...path, {key}]));
  }
  return isEqual(device, server) || (isEmpty(device) && isEmpty(server)) ? [] : [{device, path, server}];
};

// The fields that differ between two copies of a Spot, each with its value in either copy and what differs inside it,
// in key order, so it is worked out once: the location as geometry, the images as getImagesThatDiffer finds them, given
// fileVersions (imageFileVersions), and any other field as getNestedDifferences finds (differences).
export const getSpotDifferences = (deviceSpot, serverSpot, fileVersions = {}) => {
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
    if (key === 'images') {
      const imagesThatDiffer = getImagesThatDiffer(device, server, fileVersions);
      if (!isEmpty(imagesThatDiffer)) differences.push({device, imagesThatDiffer, key, server});
    }
    else {
      const nestedDifferences = getNestedDifferences(device, server, [{key}]);
      if (!isEmpty(nestedDifferences)) differences.push({device, differences: nestedDifferences, key, server});
    }
  });
  return differences;
};

// What a sync did, from what syncProject returns, a row each, marked with the way it went, in the order the sync runs
// its steps (send, images, bring in). The datasets are named as the project has them (datasets) once it's over, so one
// brought in has the server's name. A step that did nothing has no row, and a sync that did nothing says so, though
// not that all is up to date while the Spots and parts of the project it left in conflict wait for the user.
export const getSyncSummaryItems = ({
  conflictCount = 0, imageStatus = {}, isProjectSent, mergedSpotNames = [], receivedDatasetIds = [], sentDatasetIds = [],
}, datasets = {}) => {
  const items = [];
  if (sentDatasetIds.length > 0) {
    items.push({direction: TRANSFER_DIRECTION.SENT,
      text: `Sent changes in ${getDatasetList(sentDatasetIds, datasets)}.`});
  }
  else if (isProjectSent) items.push({direction: TRANSFER_DIRECTION.SENT, text: 'Sent changes to the project.'});
  if (imageStatus.success > 0) {
    items.push({direction: TRANSFER_DIRECTION.SENT, text: `Uploaded ${pluralize(imageStatus.success, 'image')}.`});
  }
  if (receivedDatasetIds.length > 0) {
    items.push({direction: TRANSFER_DIRECTION.RECEIVED,
      text: `Brought in changes to ${getDatasetList(receivedDatasetIds, datasets)}.`});
  }
  // Named, so the user can look over what was put together without asking
  if (mergedSpotNames.length > 0) {
    items.push({direction: null,
      text: `Combined changes from this device and the server in ${joinNamesWithMore(mergedSpotNames)}.`});
  }
  if (items.length) return items;
  return [{direction: null,
    text: conflictCount > 0 ? 'Nothing new to send or bring in.' : 'Everything was already up to date.'}];
};

export const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

// Lists of records, such as measurements or features, each with an id to match it on the other side by
export const isRecordList = (...lists) => lists.every(Array.isArray)
  && lists.flat().every(item => isPlainObject(item) && item.id !== undefined && item.id !== null);

// Texts as a list: "Bedding", "Bedding and Faults", "Bedding, Faults and Folds"
export const joinWithAnd = texts => (texts.length > 1 ? `${texts.slice(0, -1).join(', ')} and ${texts.at(-1)}`
  : texts.join(''));
