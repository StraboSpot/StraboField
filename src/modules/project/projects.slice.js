import {createSlice, isDraft, original} from '@reduxjs/toolkit';

import {DEFAULT_GEOLOGIC_TYPES, DEFAULT_RELATIONSHIP_TYPES} from './project.constants';
import {getNewId, isEmpty, isEqual, isSameId} from '../../shared/helpers';
import {preparedWholeProjectUpload} from '../connections/connections.slice';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';
import {
  canMoveSpotIdsToDataset,
  getDatasetWithSpotId,
  isReadOnlyDatasetId,
  isSpotIdInDataset,
  putBackItems,
} from '../spots/spots.helpers';
import {deletedSpot, deletedSpots, restoredIntervalDragSnapshot} from '../spots/spots.slice';
import {
  deleteTemplateKey,
  getActiveTemplateList,
  getIsTemplateInUse,
  getTemplateKeys,
  getTemplateList,
  setActiveTemplateList,
  setIsTemplateInUse,
  setTemplateList,
} from '../templates/templates.helpers';

// What the server records a delete of (POST /projectDeletions). A tag_spot is a Spot taken out of a tag, with the id
// "<tag id>/<spot id>".
export const DELETION_TYPE = {
  DATASET: 'dataset',
  MEMO: 'report',
  SPOT: 'spot',
  TAG: 'tag',
  TAG_SPOT: 'tag_spot',
  TEMPLATE: 'template',
};

// The id the server records a Spot taken out of a tag by, and the tag's id back from it
export const getTagSpotDeletionId = (tagId, spotId) => `${tagId}/${spotId}`;
export const getTagIdOfTagSpotDeletionId = tagSpotId => String(tagSpotId).split('/')[0];

// One item's delete and restore share it. An id can be held as a number or a string, as isSameId allows.
const getDeletionKey = ({id, type}) => `${type}|${id}`;

// Everything in the list not among the items given, matched by getKey: one Set, as a dataset delete records thousands
const withoutItems = (list, items, getKey = getDeletionKey) => {
  const keys = new Set(items.map(getKey));
  return list.filter(item => !keys.has(getKey(item)));
};

// Deletes to record, replacing any earlier one of the same items and any undo of one waiting to go up
const recordDeletions = (state, deletions) => {
  if (isEmpty(deletions)) return;
  state.restoredDeletionsToUpload = withoutItems(state.restoredDeletionsToUpload, deletions);
  state.deletionsToUpload = [...withoutItems(state.deletionsToUpload, deletions), ...deletions];
};

// Items back after a delete, made here or on another device, which the server is to forget. A delete of one still
// waiting to go up goes instead.
const recordRestores = (state, restores) => {
  if (isEmpty(restores)) return;
  state.deletionsToUpload = withoutItems(state.deletionsToUpload, restores);
  state.restoredDeletionsToUpload = [...withoutItems(state.restoredDeletionsToUpload, restores), ...restores];
};

// The server has this copy of a Spot, or none of it (null), so what changes here from now on is a change since then
const recordServerSpot = (state, spotId, serverSpot) => {
  state.expectedServerCopies.spots[spotId] = serverSpot
    ? {modified_timestamp: serverSpot.properties.modified_timestamp, spot: serverSpot} : {modified_timestamp: null};
};

// Nothing changed here in these Spots is left to go up, so what the server had of them is no longer needed
const removeSpotRecords = (state, spotIds) => spotIds.forEach((spotId) => {
  delete state.expectedServerCopies.spots[spotId];
});

// Spots back here whose deletes the server has made: the server forgets the deletes, and the Spots go up again as ones
// the server doesn't have
const recordSpotsDeletedOnServerBack = (state, spotIds) => {
  recordRestores(state, spotIds.map(spotId => ({id: spotId, type: DELETION_TYPE.SPOT})));
  spotIds.forEach(spotId => recordServerSpot(state, spotId, null));
};

// The items of a list gone from it are recorded as deleted, and those new to it as restored, as one could be a deleted
// item put back, like a tag loaded from a file. An item made here gets an id no delete ever had, so its restore is only
// one more line in the next upload.
const recordListChanges = (state, type, itemsBefore = [], itemsAfter = [], timestamp) => {
  const getIds = items => new Set(items.filter(item => item?.id != null).map(item => String(item.id)));
  const idsBefore = getIds(itemsBefore);
  const idsAfter = getIds(itemsAfter);
  recordDeletions(state, [...idsBefore].filter(id => !idsAfter.has(id))
    .map(id => ({deleted_at: timestamp, id: id, type: type})));
  recordRestores(state, [...idsAfter].filter(id => !idsBefore.has(id)).map(id => ({id: id, type: type})));
};

// The server keeps every Spot a tag ever held, so each Spot a tag here loses is recorded as taken out, and each it gains
// as put back, which a delete made on another device would otherwise keep out. A project can have hundreds of tags and
// a save changes few, so a tag whose Spots are the very list they were is skipped. They are compared as stored, not
// through the reducer's draft, whose every list is a new proxy.
const recordTagSpotChanges = (state, tagsBefore = [], tagsAfter = [], timestamp) => {
  const storedTagsBefore = isDraft(tagsBefore) ? original(tagsBefore) : tagsBefore;
  const tagsBeforeById = new Map(storedTagsBefore.filter(Boolean).map(tag => [String(tag.id), tag]));
  tagsAfter.filter(Boolean).forEach((tag) => {
    const tagBefore = tagsBeforeById.get(String(tag.id));
    if (!tagBefore || tagBefore.spots === tag.spots) return;
    const items = spotIds => (spotIds || []).map(spotId => ({id: getTagSpotDeletionId(tag.id, spotId)}));
    recordListChanges(state, DELETION_TYPE.TAG_SPOT, items(tagBefore.spots), items(tag.spots), timestamp);
  });
};

// Every template of every kind, as items with ids
const getAllTemplates = templates => getTemplateKeys(templates).flatMap(key => getTemplateList(templates, key) || []);

// A project field set whole, as tags, memos and templates are, recorded item by item
const recordProjectFieldChanges = (state, field, valueBefore, valueAfter) => {
  const timestamp = Date.now();
  if (field === 'reports') recordListChanges(state, DELETION_TYPE.MEMO, valueBefore, valueAfter, timestamp);
  else if (field === 'tags') {
    recordListChanges(state, DELETION_TYPE.TAG, valueBefore, valueAfter, timestamp);
    recordTagSpotChanges(state, valueBefore, valueAfter, timestamp);
  }
  else if (field === 'templates') {
    recordListChanges(state, DELETION_TYPE.TEMPLATE, getAllTemplates(valueBefore), getAllTemplates(valueAfter),
      timestamp);
  }
};

// A memo used to stamp its edit time as updated_timestamp, while the rest of the project calls that
// modified_timestamp. Renamed on the way in - server, import or device - and the old key dropped, so no
// read site has to know both names.
export const migrateMemoTimestamps = memos => memos?.map((memoToMigrate) => {
  if (!memoToMigrate) return memoToMigrate;
  const {updated_timestamp: updatedTimestamp, ...memo} = memoToMigrate;
  return updatedTimestamp && !memo.modified_timestamp ? {...memo, modified_timestamp: updatedTimestamp} : memo;
});

// Fills in what a project from anywhere may lack, changing the object it is given
export const normalizeProject = (project) => {
  if (!project.id) project.id = getNewId();
  if (!project.description) project.description = {};
  if (!project.description.project_name) project.description.project_name = 'Unnamed';
  if (!project.other_features) project.other_features = DEFAULT_GEOLOGIC_TYPES;
  if (!project.relationship_types) project.relationship_types = DEFAULT_RELATIONSHIP_TYPES;
  if (!project.templates) project.templates = {};
  if (!project.useContinuousTagging) project.useContinuousTagging = false;
  if (project.reports) project.reports = migrateMemoTimestamps(project.reports);
  return project;
};

// Puts Spots back in the tags and memos that held them, given as they were, where those are still here
const putBackInTagsAndMemos = (state, {memos = [], tags = []}, isRestoredId) => {
  const timestamp = Date.now();
  const putBackIn = (record, recordBefore) => {
    const spotIdsHeld = recordBefore.spots?.filter(isRestoredId) || [];
    const featureSpotIds = Object.keys(recordBefore.features || {}).filter(isRestoredId);
    if (!record || (isEmpty(spotIdsHeld) && isEmpty(featureSpotIds))) return;
    if (!isEmpty(spotIdsHeld)) record.spots = putBackItems(record.spots, recordBefore.spots, isRestoredId);
    featureSpotIds.forEach((spotId) => {
      record.features = {...record.features, [spotId]: recordBefore.features[spotId]};
    });
    record.modified_timestamp = timestamp;
  };
  memos.filter(Boolean).forEach((memoBefore) => {
    putBackIn(state.project.reports?.find(memo => memo?.id === memoBefore.id), memoBefore);
  });
  tags.filter(Boolean).forEach((tagBefore) => {
    const tag = state.project.tags?.find(tagNow => tagNow?.id === tagBefore.id);
    putBackIn(tag, tagBefore);
    // The tag pages save from this copy
    if (state.selectedTag?.id === tagBefore.id) putBackIn(state.selectedTag, tagBefore);
    if (tag) {
      recordRestores(state, (tagBefore.spots || []).filter(isRestoredId).map(
        spotId => ({id: getTagSpotDeletionId(tagBefore.id, spotId), type: DELETION_TYPE.TAG_SPOT})));
    }
  });
};

// A Spot deleted, however that came about, takes its id out of the datasets, tags and memos holding it in the same
// dispatch, so none of them is left pointing at a Spot that is gone. Matched as strings, as isSameId does, through a
// Set, since a dataset delete takes all its Spots at once and there can be thousands. The tags and memos changed take
// the delete's own time, which is what the datasets and project are given too.
const removeDeletedSpotIds = (state, spotIds, timestamp) => {
  const deletedSpotIds = new Set(spotIds.map(String));
  const isDeletedId = id => deletedSpotIds.has(String(id));
  // One whose move hasn't gone up is still in the dataset it left on the server, so it is deleted from that one there
  const datasetIdsLeft = new Map(state.movedSpotsToUpload.filter(move => state.datasets[move.fromDatasetId])
    .map(({fromDatasetId, spotId}) => [String(spotId), fromDatasetId]));
  const datasetIdsToSend = new Set();
  // Only the datasets holding a Spot are written, so the rest are not marked modified
  Object.values(state.datasets).forEach((dataset) => {
    const spotIdsDeletedHere = dataset.spotIds?.filter(isDeletedId) || [];
    if (isEmpty(spotIdsDeletedHere)) return;
    dataset.spotIds = dataset.spotIds.filter(id => !isDeletedId(id));
    spotIdsDeletedHere.forEach((spotId) => {
      const datasetIdLeft = datasetIdsLeft.get(String(spotId));
      if (datasetIdLeft !== undefined) datasetIdsToSend.add(datasetIdLeft);
      state.deletedSpotsToUpload.push(
        {datasetId: datasetIdLeft ?? dataset.id, deletedTimestamp: timestamp, spotId: spotId});
    });
  });
  // As new objects, which count as changed, so the deletes go up with them
  datasetIdsToSend.forEach((datasetId) => {
    state.datasets[datasetId] = {...state.datasets[datasetId]};
  });
  // The tags' copies on the server keep them otherwise
  recordDeletions(state, (state.project.tags || []).flatMap(tag => (tag?.spots || []).filter(isDeletedId).map(
    spotId => ({deleted_at: timestamp, id: getTagSpotDeletionId(tag.id, spotId), type: DELETION_TYPE.TAG_SPOT}))));
  // A Spot deleted after it was moved has nothing left to move
  state.movedSpotsToUpload = state.movedSpotsToUpload.filter(({spotId}) => !isDeletedId(spotId));
  // Only a memo or tag holding a Spot is written, so the rest, and whatever shows them, are left as they were. A tag
  // holds Spots in its features too, keyed by Spot id.
  const removeFrom = (record) => {
    if (!record) return;
    const isSpotHeld = record.spots?.some(isDeletedId);
    const deletedFeatureSpotIds = Object.keys(record.features || {}).filter(isDeletedId);
    if (!isSpotHeld && isEmpty(deletedFeatureSpotIds)) return;
    if (isSpotHeld) {
      record.spots = record.spots.filter(id => !isDeletedId(id));
      if (isEmpty(record.spots)) delete record.spots;
    }
    if (!isEmpty(deletedFeatureSpotIds)) {
      deletedFeatureSpotIds.forEach(spotId => delete record.features[spotId]);
      if (isEmpty(record.features)) delete record.features;
    }
    record.modified_timestamp = timestamp;
  };
  state.project.reports?.forEach(removeFrom);
  state.project.tags?.forEach(removeFrom);
  // The tag pages save from this copy, so it is cleaned as a record of its own, whatever the project's copy holds. A
  // new tag being added has no id yet and holds no Spots, so it is left be.
  removeFrom(state.selectedTag);
};

const initialProjectState = {
  activeDatasetsIds: [],
  addTagToSelectedSpot: false,
  backupFileName: '',
  datasets: {},
  // The datasets deleted since the last upload, each with when it was deleted here. The server deletes a dataset only
  // when asked to, and an upload sends only the datasets there are. The time is recorded there after (deletionsToUpload),
  // as a delete made offline can be sent days later. [{datasetId, deletedTimestamp}]
  deletedDatasetsToUpload: [],
  // Spots deleted since the last upload, each with the dataset the server has it in and when it was deleted here, and
  // Spots moved to another dataset, each with the dataset moved to and the one the server still has it in
  // (fromDatasetId, which a move from an older version of the app lacks). An upload sends only the Spots there are, so
  // it would leave a deleted Spot on the server and a moved one in both datasets.
  deletedSpotsToUpload: [],
  // The deletes for the server to record (POST /projectDeletions), each a DELETION_TYPE, an id and when it was deleted
  // here. The server keeps every tag, memo, template and Spot of a tag an upload leaves out, so leaving one out deletes
  // nothing, and a Spot or dataset it deleted came back with an older copy sent later. The delete of either is recorded
  // once it has been deleted there. [{deleted_at, id, type}]
  deletionsToUpload: [],
  deviceBackUpDirectoryExists: false,
  downloadsDirectory: false, //Android Only
  // Each record changed here since the server last had it, by kind and id, as the server is expected to still have it:
  // the modified_timestamp it had before the change, null for one made here, and its copy from then. A sync tells by the
  // timestamp a record changed only on the server, to take, from one changed on both sides, which it merges feature by
  // feature against the copy (mergeSpot). A copy that may not have been the server's isn't kept, and that record can only
  // be kept whole. So far only Spots, filled by propagateModifiedTimestamps. {spots: {id: {modified_timestamp, spot}}}
  expectedServerCopies: {spots: {}},
  isImageTransferring: false,
  isMultipleFeaturesTaggingEnabled: false,
  isTestingMode: false,
  // The tags and memos holding a deleted dataset's Spots, as they were, for its Spots to go back in if the user brings
  // it back. Kept until the server has deleted it, or it is back. [{datasetId, memos, tags}]
  linksOfDeletedDatasets: [],
  movedSpotsToUpload: [],
  project: {},
  projectTransferProgress: 0,
  readOnlyDatasetsIds: [],
  // Items back after a delete, for the server to forget the delete, or it keeps them out. [{id, type}]
  restoredDeletionsToUpload: [],
  // Sample Spots saved since the last upload, so strabospot.org does not have them as they are on the device yet. The
  // web sends a change within seconds, but one can still be waiting, retrying a failed save or held by a conflict.
  sampleSpotIdsToUpload: [],
  selectedTag: {},
  targetDatasetId: undefined,
};

// Opening a save from the device restores these. projects.slice.test.js lists the fields it leaves out, and why.
export const PROJECT_STATE_RESTORED_ON_OPEN = [
  'deletedDatasetsToUpload', 'deletedSpotsToUpload', 'deletionsToUpload', 'expectedServerCopies',
  'linksOfDeletedDatasets', 'movedSpotsToUpload', 'readOnlyDatasetsIds', 'restoredDeletionsToUpload',
  'sampleSpotIdsToUpload'];

// The changes waiting to upload, with the ones for the dataset given left out: its deletes and moves, and the Spots it
// holds or held, given as they were before the action
const removeSpotChangesForDataset = (state, datasetId, previousSpotIds = []) => {
  const deletedSpotIds = state.deletedSpotsToUpload.filter(change => isSameId(change.datasetId, datasetId))
    .map(change => change.spotId);
  const spotIds = [...previousSpotIds, ...deletedSpotIds, ...(state.datasets[datasetId]?.spotIds || [])];
  removeSpotRecords(state, spotIds);
  state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(change => !isSameId(change.datasetId, datasetId));
  state.movedSpotsToUpload = state.movedSpotsToUpload.filter(change => !isSameId(change.datasetId, datasetId));
};

// Every action type of the slice starts with it
export const PROJECT_SLICE_NAME = 'project';

// The reducers here leave the dataset and project timestamps to propagateModifiedTimestamps, which updates them for
// whatever an action changed
const projectSlice = createSlice({
  name: PROJECT_SLICE_NAME,
  initialState: initialProjectState,
  reducers: {
    addedCustomFeatureTypes(state, action) {
      state.project.other_features = action.payload;
    },
    addedDataset(state, action) {
      state.datasets = {...state.datasets, [action.payload.id]: action.payload};
    },
    // The server's copy replaces the device's, so the changes made to the device's copy go with it
    addedDatasetFromServer(state, action) {
      const previousSpotIds = state.datasets[action.payload.id]?.spotIds;
      state.datasets = {...state.datasets, [action.payload.id]: action.payload};
      removeSpotChangesForDataset(state, action.payload.id, previousSpotIds);
      state.deletedDatasetsToUpload = state.deletedDatasetsToUpload.filter(
        ({datasetId}) => !isSameId(datasetId, action.payload.id));
    },
    addedDatasets(state, action) {
      state.datasets = action.payload;
    },
    addedNewSpotIdsToDataset(state, action) {
      const {datasetId, spotIds} = action.payload;
      const spotIdsInDataset = [...new Set([...state.datasets[action.payload.datasetId].spotIds || [], ...spotIds])];
      state.datasets = {...state.datasets, [datasetId]: {...state.datasets[datasetId], spotIds: spotIdsInDataset}};
    },
    addedNewSpotIdToDataset(state, action) {
      const {datasetId, spotId} = action.payload;
      const spotIdsInDataset = [...state.datasets[action.payload.datasetId].spotIds || [], spotId];
      state.datasets = {...state.datasets, [datasetId]: {...state.datasets[datasetId], spotIds: spotIdsInDataset}};
    },
    addedProject(state, action) {
      state.project = normalizeProject(action.payload);
    },
    addedProjectDescription(state, action) {
      state.project = action.payload;
    },
    // The selected tag is a copy the tag pages save from, so it is swapped for the server's merged copy too, or
    // the next save writes it back over the merge
    addedProjectFromServer(state, action) {
      state.project = normalizeProject(action.payload);
      if (!isEmpty(state.selectedTag)) {
        state.selectedTag = state.project.tags?.find(tag => tag.id === state.selectedTag.id) || {};
      }
    },
    // An older save without a field leaves it empty
    addedProjectStateFromDevice(state, action) {
      PROJECT_STATE_RESTORED_ON_OPEN.forEach((field) => {
        state[field] = action.payload[field] ?? initialProjectState[field];
      });
    },
    // A memo holds its own tag ids, so tagging one from the tag's own page writes to the memo. Mapped in place,
    // since an edited memo has to stay where it is in the list
    addedRemovedTagIdOnMemo(state, action) {
      const {memoId, tagId} = action.payload;
      const tagIdText = tagId?.toString();
      state.project.reports = (state.project.reports || []).map((memo) => {
        if (memo.id !== memoId) return memo;
        const updatedMemo = JSON.parse(JSON.stringify(memo));
        const tagIds = updatedMemo.tags || [];
        updatedMemo.tags = tagIds.some(id => id.toString() === tagIdText)
          ? tagIds.filter(id => id.toString() !== tagIdText) : [...tagIds, tagId];
        if (isEmpty(updatedMemo.tags)) delete updatedMemo.tags;
        updatedMemo.modified_timestamp = Date.now();
        return updatedMemo;
      });
    },
    addedSampleSpotIdToUpload(state, action) {
      if (!state.sampleSpotIdsToUpload.includes(action.payload)) state.sampleSpotIdsToUpload.push(action.payload);
    },
    // Only the tags given are written, so the rest, and whatever shows them, are left as they were. Run for each Spot
    // made while continuous tagging is on. Each tag's Spot is recorded as put back, as a delete of it made on another
    // device would keep it out.
    addedSpotToTags(state, action) {
      const {spotId, tagIds} = action.payload;
      const timestamp = Date.now();
      const tagsToAddTo = (state.project.tags || []).filter(tag => tag && tagIds.includes(tag.id));
      tagsToAddTo.forEach((tag) => {
        tag.spots = [...(tag.spots || []), spotId];
        tag.modified_timestamp = timestamp;
      });
      recordRestores(state, tagsToAddTo.map(
        tag => ({id: getTagSpotDeletionId(tag.id, spotId), type: DELETION_TYPE.TAG_SPOT})));
    },
    addedTagToSelectedSpot(state, action) {
      state.addTagToSelectedSpot = action.payload;
    },
    addedTemplates(state, action) {
      const {key, templates} = action.payload;
      setTemplateList(state.project.templates, key, templates);
    },
    // The user chose to delete a dataset all the same after it changed on the server, so it is deleted as of now, or the
    // server would take a copy with that change back
    confirmedDatasetDelete(state, action) {
      const deleted = state.deletedDatasetsToUpload.find(({datasetId}) => isSameId(datasetId, action.payload));
      if (deleted) deleted.deletedTimestamp = Date.now();
    },
    deletedDataset(state, action) {
      const {[action.payload]: deletedDataset, ...datasetsList} = state.datasets;  // Delete key with action.id from object
      state.datasets = datasetsList;
      // Compared with isSameId, as a dataset id can be held as a string
      state.activeDatasetsIds = state.activeDatasetsIds.filter(
        activeDatasetId => !isSameId(activeDatasetId, action.payload));
      removeSpotChangesForDataset(state, action.payload, deletedDataset?.spotIds);
      if (deletedDataset && !state.deletedDatasetsToUpload.some(({datasetId}) => isSameId(datasetId, action.payload))) {
        state.deletedDatasetsToUpload.push({datasetId: deletedDataset.id, deletedTimestamp: Date.now()});
      }
    },
    deletedSpotIdFromDataset(state, action) {
      const {datasetId, spotId} = action.payload;
      const dataset = state.datasets[datasetId];
      const updatedSpotIds = dataset.spotIds.filter(id => !isSameId(id, spotId));
      state.datasets = {...state.datasets, [datasetId]: {...dataset, spotIds: updatedSpotIds}};
    },
    deletedTagIdFromMemos(state, action) {
      const tagId = action.payload;
      if (!isEmpty(state.project.reports)) {
        const updatedMemos = state.project.reports.map((memo) => {
          let updatedMemo = JSON.parse(JSON.stringify(memo));
          if (updatedMemo.tags?.includes(tagId)) {
            updatedMemo.tags = updatedMemo.tags.filter(id => id !== tagId);
            if (isEmpty(updatedMemo.tags)) delete updatedMemo.tags;
            updatedMemo.modified_timestamp = Date.now();
          }
          return updatedMemo;
        });
        state.project.reports = updatedMemos;
      }
    },
    deletedTemplate(state, action) {
      const {key, template} = action.payload;
      const templates = state.project.templates;
      // An older template can have no id, which the server can't record and would refuse the whole request over
      if (template.id != null) {
        recordDeletions(state, [{deleted_at: Date.now(), id: template.id, type: DELETION_TYPE.TEMPLATE}]);
      }
      const remainingTemplates = (getTemplateList(templates, key) || []).filter(t => t.id !== template.id);
      // The last template of a key takes its active list and in-use flag with it: both name templates that
      // no longer exist.
      if (isEmpty(remainingTemplates)) deleteTemplateKey(templates, key);
      else {
        setTemplateList(templates, key, remainingTemplates);
        const remainingActive = (getActiveTemplateList(templates, key) || []).filter(t => t.id !== template.id);
        setActiveTemplateList(templates, key, remainingActive);
        // Templates stay switched on only while there is an active one left to apply
        if (getIsTemplateInUse(templates, key) && isEmpty(remainingActive)) setIsTemplateInUse(templates, key, false);
      }
    },
    doesBackupDirectoryExist(state, action) {
      state.deviceBackUpDirectoryExists = action.payload;
    },
    doesDownloadsDirectoryExist(state, action) {
      state.downloadsDirectory = action.payload;
    },
    // This device's copies of Spots in conflict kept over the server's: each is recorded as changed since the server's
    // copy so it goes up over it, or, when the server no longer has it, as back after a delete. [{serverSpot, spotId}]
    keptDeviceSpots(state, action) {
      action.payload.forEach(({serverSpot, spotId}) => {
        if (serverSpot) recordServerSpot(state, spotId, serverSpot);
        else recordSpotsDeletedOnServerBack(state, [spotId]);
      });
    },
    // The server's copies of Spots in conflict kept over this device's, which the spot slice takes: each Spot goes back
    // to the dataset the server has it in, or out of every dataset when the server no longer has it, and what was
    // changed, deleted or moved here is no longer to go up. [{datasetId, isOnServer, spotId}]
    keptServerSpots(state, action) {
      action.payload.forEach(({datasetId, isOnServer, spotId}) => {
        // A Spot already where it belongs keeps its place
        Object.values(state.datasets).forEach((dataset) => {
          const isWhereItBelongs = isOnServer && isSameId(dataset.id, datasetId);
          if (!isWhereItBelongs && isSpotIdInDataset(dataset, spotId)) {
            dataset.spotIds = dataset.spotIds.filter(id => !isSameId(id, spotId));
          }
        });
        const dataset = state.datasets[datasetId];
        if (isOnServer && dataset && !isSpotIdInDataset(dataset, spotId)) {
          dataset.spotIds = [...(dataset.spotIds || []), spotId];
        }
        removeSpotRecords(state, [spotId]);
        state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(change => !isSameId(change.spotId, spotId));
        state.movedSpotsToUpload = state.movedSpotsToUpload.filter(change => !isSameId(change.spotId, spotId));
      });
    },
    // The server's copy of a dataset merged into this one Spot by Spot (mergeDatasetSpots): its Spots and name after
    // the merge, and a timestamp later than the server's, so the changes made here still go up. Unlike addedDatasetFromServer,
    // those changes and their records stay, joined by records for the Spots changed here that had none, or that took
    // the server's changes too (changedSpots, [{serverSpot, spotId}]). A load, so the timestamp given is kept. A Spot it
    // gains was moved into it on the server, which this device has yet to bring down for the dataset it left, so it
    // leaves that one here and now, as a Spot is in only one dataset.
    mergedDatasetFromServer(state, action) {
      const {changedSpots = [], id, modified_timestamp, name, spotIds} = action.payload;
      const previousSpotIds = new Set((state.datasets[id]?.spotIds || []).map(String));
      const gainedSpotIds = new Set(spotIds.map(String).filter(spotId => !previousSpotIds.has(spotId)));
      const isGained = spotId => gainedSpotIds.has(String(spotId));
      Object.values(state.datasets).forEach((dataset) => {
        if (!isSameId(dataset.id, id) && dataset.spotIds?.some(isGained)) {
          dataset.spotIds = dataset.spotIds.filter(spotId => !isGained(spotId));
        }
      });
      state.datasets[id] = {
        ...state.datasets[id],
        modified_timestamp: modified_timestamp,
        ...(name !== undefined && {name: name}),
        spotIds: spotIds,
      };
      changedSpots.forEach(({serverSpot, spotId}) => recordServerSpot(state, spotId, serverSpot));
    },
    movedSpotIdBetweenDatasets(state, action) {
      const {spotIds, toDatasetId} = action.payload;
      // Nothing is moved into or out of a read only dataset, whatever the caller asked for. The web listener asks the
      // same question before sending the move to the server.
      if (!canMoveSpotIdsToDataset(spotIds, toDatasetId, state.datasets, state.readOnlyDatasetsIds)) return;
      // Only the datasets whose Spots change are written, so the rest are not marked modified. A Spot already in the
      // dataset it is moved to keeps its place there, rather than going to the end and marking the dataset modified.
      const movedSpotIds = spotIds.filter(spotId => !isSpotIdInDataset(state.datasets[toDatasetId], spotId));
      // Moved again before the first move went up, it is still where it was before that one on the server
      const moves = movedSpotIds.map((spotId) => {
        const moveBefore = state.movedSpotsToUpload.find(move => isSameId(move.spotId, spotId));
        const {fromDatasetId} = moveBefore ?? {fromDatasetId: getDatasetWithSpotId(state.datasets, spotId)?.id};
        return {datasetId: toDatasetId, fromDatasetId: fromDatasetId, spotId: spotId};
      });
      Object.entries(state.datasets).forEach(([datasetId, dataset]) => {
        const currentSpotIds = dataset.spotIds || [];
        const updatedSpotIds = datasetId === toDatasetId.toString()
          ? [...currentSpotIds, ...movedSpotIds]
          : currentSpotIds.filter(id => !spotIds.some(spotId => isSameId(id, spotId)));
        if (!isEqual(currentSpotIds, updatedSpotIds)) dataset.spotIds = updatedSpotIds;
      });
      // Only the last move of a Spot needs to go up
      state.movedSpotsToUpload = [
        ...state.movedSpotsToUpload.filter(({spotId}) => !movedSpotIds.some(movedId => isSameId(movedId, spotId))),
        ...moves,
      ];
    },
    // What propagateModifiedTimestamps found an action changed, which it applies here rather than to the state itself:
    // redux-persist saves a slice only when the slice's own reducer changes it, so a change made around it is lost on a
    // reload or restart. Records the Spots changed for the first time since the server had them, with their copies from
    // before, and sets the time given on the datasets given that still exist and on the project.
    // A dataset's only moves forward, as the server takes only a later one: with this device's clock behind, the time
    // given can be earlier than one a sync brought. {datasetIds, records, timestamp}
    propagatedChanges(state, action) {
      const {datasetIds = [], records = {}, timestamp} = action.payload;
      Object.assign(state.expectedServerCopies.spots, records);
      if (!timestamp) return;
      datasetIds.forEach((datasetId) => {
        const dataset = state.datasets[datasetId];
        if (!dataset) return;
        dataset.modified_timestamp = dataset.modified_timestamp > timestamp ? dataset.modified_timestamp + 1 : timestamp;
      });
      state.project.modified_timestamp = timestamp;
    },
    // Spots new to this project that weren't made here, such as a prepared package's, whose timestamps say when they
    // were made, not when they arrived. Each is recorded as one the server doesn't have, so a sync sends it however old
    // it is. A Spot already recorded keeps its record. One deleted before has the server forget the delete, or it would
    // refuse a copy older than that. [spotId]
    recordedNewSpots(state, action) {
      recordRestores(state, action.payload.map(spotId => ({id: spotId, type: DELETION_TYPE.SPOT})));
      action.payload.forEach((spotId) => {
        if (!(spotId in state.expectedServerCopies.spots)) recordServerSpot(state, spotId, null);
      });
    },
    // A change to a project field measured from a value other than the one here, as a choice in a conflict is from the
    // server's: keeping this device's copy of what the server deleted changes nothing here, but the server is to forget
    // the delete. {field, valueAfter, valueBefore}
    recordedProjectFieldChange(state, action) {
      const {field, valueAfter, valueBefore} = action.payload;
      recordProjectFieldChanges(state, field, valueBefore, valueAfter);
    },
    // Called before the Spots of a dataset being deleted go, as they leave the tags and memos holding them
    recordedDatasetLinks(state, action) {
      const datasetId = action.payload;
      const spotIds = new Set((state.datasets[datasetId]?.spotIds || []).map(String));
      const isLinked = record => record?.spots?.some(id => spotIds.has(String(id)))
        || Object.keys(record?.features || {}).some(id => spotIds.has(id));
      const getLinks = records => (records || []).filter(isLinked).map(
        ({features, id, spots}) => ({features: features, id: id, spots: spots}));
      const links = {datasetId: datasetId, memos: getLinks(state.project.reports), tags: getLinks(state.project.tags)};
      state.linksOfDeletedDatasets = state.linksOfDeletedDatasets.filter(other => !isSameId(other.datasetId, datasetId));
      if (!isEmpty(links.memos) || !isEmpty(links.tags)) state.linksOfDeletedDatasets.push(links);
    },
    // A dataset deleted on the server is to go up again, so the server is to forget its delete
    recordedDatasetBack(state, action) {
      recordRestores(state, [{id: action.payload, type: DELETION_TYPE.DATASET}]);
    },
    // The server doesn't have the dataset any more. A delete made here goes on to be recorded, with when it was made.
    // One the server made first (isDeletedByServer) isn't the user's to record: timed now, it would have the server
    // refuse a change made on another device before this sync. {datasetId, isDeletedByServer}
    removedDatasetDeleteUploaded(state, action) {
      const {datasetId, isDeletedByServer} = action.payload;
      const isUploaded = deleted => isSameId(deleted.datasetId, datasetId);
      if (!isDeletedByServer) {
        recordDeletions(state, state.deletedDatasetsToUpload.filter(isUploaded).map(
          ({deletedTimestamp}) => ({deleted_at: deletedTimestamp, id: datasetId, type: DELETION_TYPE.DATASET})));
      }
      state.deletedDatasetsToUpload = state.deletedDatasetsToUpload.filter(deleted => !isUploaded(deleted));
      state.linksOfDeletedDatasets = state.linksOfDeletedDatasets.filter(links => !isUploaded(links));
    },
    // The server has these Spots as they are here now
    removedExpectedServerSpots(state, action) {
      removeSpotRecords(state, action.payload);
    },
    removedSampleSpotIdsToUpload(state, action) {
      state.sampleSpotIdsToUpload = state.sampleSpotIdsToUpload.filter(id => !action.payload.includes(id));
    },
    // The deletes and restores the server has recorded, as sent: a delete made again meanwhile has a later time and
    // stays to go up. {deletions, restored}
    removedDeletionsUploaded(state, action) {
      const {deletions = [], restored = []} = action.payload;
      state.deletionsToUpload = withoutItems(state.deletionsToUpload, deletions,
        deletion => `${getDeletionKey(deletion)}|${deletion.deleted_at}`);
      state.restoredDeletionsToUpload = withoutItems(state.restoredDeletionsToUpload, restored);
    },
    // Once sent, a delete or move is left out of the next upload. Matched on the dataset too, so a Spot moved again
    // while the first move was going up still has its second move to send. A delete sent goes on to be recorded, unless
    // it was undone while it went up: the server has deleted the Spot, so it goes up again instead, as one the server
    // doesn't have.
    removedSpotChangeUploaded(state, action) {
      const {datasetId, deletedTimestamp, isDelete, spotId} = action.payload;
      const isSent = change => isSameId(change.spotId, spotId) && isSameId(change.datasetId, datasetId);
      if (isDelete) {
        state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(change => !isSent(change));
        if (getDatasetWithSpotId(state.datasets, spotId)) recordSpotsDeletedOnServerBack(state, [spotId]);
        else {
          removeSpotRecords(state, [spotId]);
          // One from before deletes were timed is recorded as deleted now
          recordDeletions(state, [{deleted_at: deletedTimestamp ?? Date.now(), id: spotId, type: DELETION_TYPE.SPOT}]);
        }
      }
      else state.movedSpotsToUpload = state.movedSpotsToUpload.filter(change => !isSent(change));
    },
    resetProjectState() {
      return initialProjectState;
    },
    // A dataset the user brought back is here again, so those of its Spots the server still had go back in the tags and
    // memos they were in
    restoredDatasetLinks(state, action) {
      const isOfDataset = links => isSameId(links.datasetId, action.payload);
      const spotIds = new Set((state.datasets[action.payload]?.spotIds || []).map(String));
      const links = state.linksOfDeletedDatasets.find(isOfDataset);
      if (links) putBackInTagsAndMemos(state, links, id => spotIds.has(String(id)));
      state.linksOfDeletedDatasets = state.linksOfDeletedDatasets.filter(other => !isOfDataset(other));
    },
    // Undoes the delete of the Spots given: each goes back in the dataset, tags and memos that held it, given as they
    // were before the delete, as is any move of it still to go up. Everything else stays as it is now, as it can have
    // changed since, here or by a sync. A Spot whose dataset has been deleted since stays deleted.
    restoredSpotReferences(state, action) {
      const {datasets, memos = [], movedSpots = [], spotIds, tags = []} = action.payload;
      const isInDataset = spotId => !!getDatasetWithSpotId(state.datasets, spotId);
      const deletedSpotIds = spotIds.filter(spotId => !isInDataset(spotId));
      const isDeletedId = id => deletedSpotIds.some(spotId => isSameId(spotId, id));
      Object.values(datasets).filter(datasetBefore => datasetBefore.spotIds?.some(isDeletedId)).forEach((datasetBefore) => {
        const dataset = state.datasets[datasetBefore.id];
        if (dataset) dataset.spotIds = putBackItems(dataset.spotIds, datasetBefore.spotIds, isDeletedId);
      });
      const restoredSpotIds = deletedSpotIds.filter(isInDataset);
      const isRestoredId = id => restoredSpotIds.some(spotId => isSameId(spotId, id));

      // One whose delete is still waiting is on the server as it was. One without was deleted there.
      const isDeleteWaiting = spotId => state.deletedSpotsToUpload.some(change => isSameId(change.spotId, spotId));
      const [spotIdsOnServer, spotIdsDeletedOnServer] = [true, false].map(
        isWaiting => restoredSpotIds.filter(spotId => isDeleteWaiting(spotId) === isWaiting));
      recordSpotsDeletedOnServerBack(state, spotIdsDeletedOnServer.map(String));
      state.movedSpotsToUpload.push(
        ...movedSpots.filter(({spotId}) => spotIdsOnServer.some(id => isSameId(id, spotId))));
      state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(({spotId}) => !isRestoredId(spotId));

      putBackInTagsAndMemos(state, {memos, tags}, isRestoredId);
    },
    // Compared with isSameId, as a dataset id can be held as a string
    setActiveDatasets(state, action) {
      const {bool, dataset} = action.payload;
      const isActive = state.activeDatasetsIds.some(id => isSameId(id, dataset));
      if (bool && !isActive) state.activeDatasetsIds = [...state.activeDatasetsIds, dataset];
      else if (!bool) state.activeDatasetsIds = state.activeDatasetsIds.filter(id => !isSameId(id, dataset));
    },
    setActiveDatasetsMultiple(state, action) {
      const datasetIds = action.payload;
      state.activeDatasetsIds = datasetIds;
      // Which datasets are shown says nothing about where new Spots belong, and the first of them could well
      // be read only. Drop a target that is no longer among them rather than substituting one - having no
      // target at all is a state the app handles
      if (!datasetIds.some(id => isSameId(id, state.targetDatasetId))) state.targetDatasetId = undefined;
    },
    setActiveTemplates(state, action) {
      const {key, templates} = action.payload;
      setActiveTemplateList(state.project.templates, key, templates);
    },
    setBackupFileName(state, action) {
      state.backupFileName = action.payload;
    },
    setIsImageTransferring(state, action) {
      state.isImageTransferring = action.payload;
    },
    setMultipleFeaturesTaggingEnabled(state, action) {
      state.isMultipleFeaturesTaggingEnabled = action.payload;
    },
    // A read only dataset is never the target, so the target can't be made read only - the target has to be moved off
    // it first, as the dataset pages' disabled switch says
    setReadOnlyDatasetsIds(state, action) {
      if (isReadOnlyDatasetId(state.readOnlyDatasetsIds, action.payload)) {
        state.readOnlyDatasetsIds = state.readOnlyDatasetsIds.filter(id => !isSameId(id, action.payload));
      }
      else if (!isSameId(state.targetDatasetId, action.payload)) {
        state.readOnlyDatasetsIds = [...state.readOnlyDatasetsIds || [], action.payload];
      }
    },
    setSelectedTag(state, action) {
      state.selectedTag = action.payload;
    },
    // New Spots go into the target, so a read only dataset can't be it. Asking for one leaves no target - a download
    // picks one without knowing what is read only, and which dataset takes new Spots is then the user's choice.
    setTargetDataset(state, action) {
      state.targetDatasetId = isReadOnlyDatasetId(state.readOnlyDatasetsIds, action.payload) ? undefined
        : action.payload;
    },
    setTestingMode(state, action) {
      state.isTestingMode = action.payload;
    },
    setUseContinuousTagging(state, action) {
      state.project.useContinuousTagging = action.payload;
    },
    setUseTemplate(state, action) {
      const {key, bool} = action.payload;
      setIsTemplateInUse(state.project.templates, key, bool);
    },
    // The user chose to bring back a dataset deleted here that changed on the server, so the next sync brings it down
    undidDatasetDelete(state, action) {
      state.deletedDatasetsToUpload = state.deletedDatasetsToUpload.filter(
        ({datasetId}) => !isSameId(datasetId, action.payload));
    },
    updatedDatasetProperties(state, action) {
      console.log('UpdatedDataset', action.payload);
      state.datasets[action.payload.id].name = action.payload.name;
    },
    // Every change to tags, memos and templates made here comes through it or the reducers above, each recording what
    // it deletes or puts back. A copy from the server comes through addedProjectFromServer, recording nothing.
    updatedProject(state, action) {
      const {field, value} = action.payload;
      recordProjectFieldChanges(state, field, state.project[field], value);
      if (field === 'tags' && !isEmpty(state.selectedTag)) {
        state.selectedTag = value.find(tag => tag.id === state.selectedTag.id) || {};
      }
      state.project[field] = value;
    },
    // Sets one preference, leaving the rest as they are now. updatedProject replaces the whole preferences object,
    // so a caller holding an older copy of it would quietly undo every other setting changed since.
    updatedProjectPreference(state, action) {
      const {key, value} = action.payload;
      state.project.preferences = {...state.project.preferences, [key]: value};
    },
  },
  extraReducers: (builder) => {
    // Tagging several features is something done on one page, so leaving the page ends it - here rather than in an
    // effect, which would run only after the next page had already read it and skipped the feature it was opened to
    builder.addCase(setNotebookPageVisible, (state) => {
      state.isMultipleFeaturesTaggingEnabled = false;
    });
    builder.addCase(deletedSpot, (state, action) => (
      removeDeletedSpotIds(state, [action.payload], action.meta.timestamp)));
    builder.addCase(deletedSpots, (state, action) => (
      removeDeletedSpotIds(state, action.payload, action.meta.timestamp)));
    // Sent whole to a server without the project, every Spot goes up as it is here, so there is nothing to delete or
    // move there and nothing to compare with what the server had
    builder.addCase(preparedWholeProjectUpload, (state) => {
      state.deletedSpotsToUpload = [];
      state.deletionsToUpload = [];
      state.restoredDeletionsToUpload = [];
      state.expectedServerCopies.spots = {};
      state.movedSpotsToUpload = [];
    });
    // A canceled interval drag puts its Spots back as they were, so the records the drag made go too: those holding the
    // very timestamp a Spot is put back with. A record from before the drag holds an older one, as the change it records
    // gave the Spot a newer timestamp, so it stays.
    builder.addCase(restoredIntervalDragSnapshot, (state, action) => {
      const records = state.expectedServerCopies.spots;
      action.payload.forEach(({properties: {id, modified_timestamp}}) => {
        if (records[id]?.modified_timestamp === modified_timestamp) removeSpotRecords(state, [id]);
      });
    });
  },
});

export const {
  addedCustomFeatureTypes,
  addedDataset,
  addedDatasetFromServer,
  addedDatasets,
  addedNewSpotIdsToDataset,
  addedNewSpotIdToDataset,
  addedProject,
  addedProjectDescription,
  addedProjectFromServer,
  addedProjectStateFromDevice,
  addedRemovedTagIdOnMemo,
  addedSampleSpotIdToUpload,
  addedSpotToTags,
  addedTagToSelectedSpot,
  addedTemplates,
  confirmedDatasetDelete,
  deletedDataset,
  deletedSpotIdFromDataset,
  deletedTagIdFromMemos,
  deletedTemplate,
  doesBackupDirectoryExist,
  doesDownloadsDirectoryExist,
  keptDeviceSpots,
  keptServerSpots,
  mergedDatasetFromServer,
  movedSpotIdBetweenDatasets,
  propagatedChanges,
  recordedDatasetBack,
  recordedDatasetLinks,
  recordedNewSpots,
  recordedProjectFieldChange,
  removedDatasetDeleteUploaded,
  removedDeletionsUploaded,
  removedExpectedServerSpots,
  removedSampleSpotIdsToUpload,
  removedSpotChangeUploaded,
  resetProjectState,
  restoredDatasetLinks,
  restoredSpotReferences,
  setActiveDatasets,
  setActiveDatasetsMultiple,
  setActiveTemplates,
  setBackupFileName,
  setIsImageTransferring,
  setMultipleFeaturesTaggingEnabled,
  setReadOnlyDatasetsIds,
  setSelectedTag,
  setTargetDataset,
  setTestingMode,
  setUseContinuousTagging,
  setUseTemplate,
  undidDatasetDelete,
  updatedDatasetProperties,
  updatedProject,
  updatedProjectPreference,
} = projectSlice.actions;

export default projectSlice.reducer;
