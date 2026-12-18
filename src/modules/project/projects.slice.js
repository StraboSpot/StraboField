import {createSlice} from '@reduxjs/toolkit';

import {DEFAULT_GEOLOGIC_TYPES, DEFAULT_RELATIONSHIP_TYPES} from './project.constants';
import {getNewId, isEmpty, isEqual, isSameId} from '../../shared/helpers';
import {preparedWholeProjectUpload} from '../connections/connections.slice';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';
import {canMoveSpotIdsToDataset, isReadOnlyDatasetId, isSpotIdInDataset} from '../spots/spots.helpers';
import {deletedSpot, deletedSpots, restoredIntervalDragSnapshot} from '../spots/spots.slice';
import {
  deleteTemplateKey,
  getActiveTemplateList,
  getIsTemplateInUse,
  getTemplateList,
  setActiveTemplateList,
  setIsTemplateInUse,
  setTemplateList,
} from '../templates/templates.helpers';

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

// A Spot deleted, however that came about, takes its id out of the datasets, tags and memos holding it in the same
// dispatch, so none of them is left pointing at a Spot that is gone. Matched as strings, as isSameId does, through a
// Set, since a dataset delete takes all its Spots at once and there can be thousands. The tags and memos changed take
// the delete's own time, which is what the datasets and project are given too.
const removeDeletedSpotIds = (state, spotIds, timestamp) => {
  const deletedSpotIds = new Set(spotIds.map(String));
  const isDeletedId = id => deletedSpotIds.has(String(id));
  // Only the datasets holding a Spot are written, so the rest are not marked modified
  Object.values(state.datasets).forEach((dataset) => {
    const spotIdsDeletedHere = dataset.spotIds?.filter(isDeletedId) || [];
    if (isEmpty(spotIdsDeletedHere)) return;
    dataset.spotIds = dataset.spotIds.filter(id => !isDeletedId(id));
    spotIdsDeletedHere.forEach(spotId => state.deletedSpotsToUpload.push({datasetId: dataset.id, spotId: spotId}));
  });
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
  // when asked to, and an upload sends only the datasets there are. The time goes up with the delete, as one made
  // offline can be sent days later. [{datasetId, deletedTimestamp}]
  deletedDatasetsToUpload: [],
  // Spots deleted since the last upload, each with the dataset it was in, and Spots moved to another dataset, each with
  // the dataset moved to. An upload sends only the Spots there are, so it would leave a deleted Spot on the server and a
  // moved one in both datasets.
  deletedSpotsToUpload: [],
  deviceBackUpDirectoryExists: false,
  downloadsDirectory: false, //Android Only
  // Each record changed here since the server last had it, by kind and id, with the modified_timestamp it had before:
  // the copy the server is expected to still have, or null for one made here. A sync tells a record changed only on the
  // server, to take, from one changed on both sides, to ask about. So far only Spots, filled by
  // propagateModifiedTimestamps.
  expectedServerTimestamps: {spots: {}},
  isImageTransferring: false,
  isMultipleFeaturesTaggingEnabled: false,
  isTestingMode: false,
  movedSpotsToUpload: [],
  project: {},
  projectTransferProgress: 0,
  readOnlyDatasetsIds: [],
  // Sample Spots saved since the last upload, so strabospot.org does not have them as they are on the device yet. The
  // web sends a change within seconds, but one can still be waiting, retrying a failed save or held by a conflict.
  sampleSpotIdsToUpload: [],
  selectedTag: {},
  targetDatasetId: undefined,
};

// Opening a save from the device restores these. projects.slice.test.js lists the fields it leaves out, and why.
export const PROJECT_STATE_RESTORED_ON_OPEN = [
  'deletedDatasetsToUpload', 'deletedSpotsToUpload', 'expectedServerTimestamps', 'movedSpotsToUpload',
  'readOnlyDatasetsIds', 'sampleSpotIdsToUpload'];

// The changes waiting to upload, with the ones for the dataset given left out: its deletes and moves, and the Spots it
// holds or held, given as they were before the action
const removeSpotChangesForDataset = (state, datasetId, previousSpotIds = []) => {
  const deletedSpotIds = state.deletedSpotsToUpload.filter(change => isSameId(change.datasetId, datasetId))
    .map(change => change.spotId);
  const spotIds = [...previousSpotIds, ...deletedSpotIds, ...(state.datasets[datasetId]?.spotIds || [])];
  spotIds.forEach(spotId => delete state.expectedServerTimestamps.spots[spotId]);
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
    addedSpotToTags(state, action) {
      const {spotId, tagIds} = action.payload;
      if (!isEmpty(state.project.tags)) {
        const timestamp = Date.now();
        const updatedTags = state.project.tags.map((tag) => {
          let updatedTag = JSON.parse(JSON.stringify(tag));
          if (tagIds.includes(tag.id)) {
            if (!updatedTag.spots) updatedTag.spots = [];
            updatedTag.spots.push(spotId);
            updatedTag.modified_timestamp = timestamp;
          }
          return updatedTag;
        });
        state.project.tags = updatedTags;
      }
    },
    addedTagToSelectedSpot(state, action) {
      state.addTagToSelectedSpot = action.payload;
    },
    addedTemplates(state, action) {
      const {key, templates} = action.payload;
      setTemplateList(state.project.templates, key, templates);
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
    // copy, given by its timestamp, or null when the server no longer has it, so it goes up over it.
    // {spotId: timestamp}
    keptDeviceSpots(state, action) {
      Object.assign(state.expectedServerTimestamps.spots, action.payload);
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
        delete state.expectedServerTimestamps.spots[spotId];
        state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(change => !isSameId(change.spotId, spotId));
        state.movedSpotsToUpload = state.movedSpotsToUpload.filter(change => !isSameId(change.spotId, spotId));
      });
    },
    // The server's copy of a dataset merged into this one Spot by Spot (mergeDatasetSpots): its Spots after the merge,
    // and a timestamp later than the server's, so the changes made here still go up. Unlike addedDatasetFromServer,
    // those changes and their records stay, joined by records for the Spots changed here that had none (newRecords). A
    // load, so the timestamp given is kept. A Spot it gains was moved into it on the server, which this device has yet
    // to bring down for the dataset it left, so it leaves that one here and now, as a Spot is in only one dataset.
    mergedDatasetFromServer(state, action) {
      const {id, modified_timestamp, newRecords = {}, spotIds} = action.payload;
      const previousSpotIds = new Set((state.datasets[id]?.spotIds || []).map(String));
      const gainedSpotIds = new Set(spotIds.map(String).filter(spotId => !previousSpotIds.has(spotId)));
      const isGained = spotId => gainedSpotIds.has(String(spotId));
      Object.values(state.datasets).forEach((dataset) => {
        if (!isSameId(dataset.id, id) && dataset.spotIds?.some(isGained)) {
          dataset.spotIds = dataset.spotIds.filter(spotId => !isGained(spotId));
        }
      });
      state.datasets[id] = {...state.datasets[id], modified_timestamp: modified_timestamp, spotIds: spotIds};
      Object.assign(state.expectedServerTimestamps.spots, newRecords);
    },
    movedSpotIdBetweenDatasets(state, action) {
      const {spotIds, toDatasetId} = action.payload;
      // Nothing is moved into or out of a read only dataset, whatever the caller asked for. The web listener asks the
      // same question before sending the move to the server.
      if (!canMoveSpotIdsToDataset(spotIds, toDatasetId, state.datasets, state.readOnlyDatasetsIds)) return;
      // Only the datasets whose Spots change are written, so the rest are not marked modified. A Spot already in the
      // dataset it is moved to keeps its place there, rather than going to the end and marking the dataset modified.
      const movedSpotIds = spotIds.filter(spotId => !isSpotIdInDataset(state.datasets[toDatasetId], spotId));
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
        ...movedSpotIds.map(spotId => ({datasetId: toDatasetId, spotId: spotId})),
      ];
    },
    // What propagateModifiedTimestamps found an action changed, which it applies here rather than to the state itself:
    // redux-persist saves a slice only when the slice's own reducer changes it, so a change made around it is lost on a
    // reload or restart. Records the Spots changed for the first time since the server had them, and sets the time
    // given on the datasets given that still exist and on the project. {datasetIds, records, timestamp}
    propagatedChanges(state, action) {
      const {datasetIds = [], records = {}, timestamp} = action.payload;
      Object.assign(state.expectedServerTimestamps.spots, records);
      if (!timestamp) return;
      datasetIds.forEach((datasetId) => {
        if (state.datasets[datasetId]) state.datasets[datasetId].modified_timestamp = timestamp;
      });
      state.project.modified_timestamp = timestamp;
    },
    // Spots new to this project that weren't made here, such as a prepared package's, whose timestamps say when they
    // were made, not when they arrived. Each is recorded as one the server doesn't have, so a sync sends it however old
    // it is. A Spot already recorded keeps its record. [spotId]
    recordedNewSpots(state, action) {
      action.payload.forEach((spotId) => {
        if (!(spotId in state.expectedServerTimestamps.spots)) state.expectedServerTimestamps.spots[spotId] = null;
      });
    },
    // The server has deleted the dataset too
    removedDatasetDeleteUploaded(state, action) {
      state.deletedDatasetsToUpload = state.deletedDatasetsToUpload.filter(
        ({datasetId}) => !isSameId(datasetId, action.payload));
    },
    // The server has these Spots as they are here now
    removedExpectedServerSpotTimestamps(state, action) {
      action.payload.forEach(spotId => delete state.expectedServerTimestamps.spots[spotId]);
    },
    removedSampleSpotIdsToUpload(state, action) {
      state.sampleSpotIdsToUpload = state.sampleSpotIdsToUpload.filter(id => !action.payload.includes(id));
    },
    // Once sent, a delete or move is left out of the next upload. Matched on the dataset too, so a Spot moved again
    // while the first move was going up still has its second move to send.
    removedSpotChangeUploaded(state, action) {
      const {datasetId, isDelete, spotId} = action.payload;
      const isSent = change => isSameId(change.spotId, spotId) && isSameId(change.datasetId, datasetId);
      if (isDelete) {
        state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(change => !isSent(change));
        delete state.expectedServerTimestamps.spots[spotId];
      }
      else state.movedSpotsToUpload = state.movedSpotsToUpload.filter(change => !isSent(change));
    },
    resetProjectState() {
      return initialProjectState;
    },
    restoredSpotReferences(state, action) {
      // Undo delete: put the datasets/memos/tags back exactly as they were before the Spot was deleted.
      const {datasets, memos, tags} = action.payload;
      state.datasets = datasets;
      if (memos) state.project.reports = memos;
      if (tags) state.project.tags = tags;
      // A Spot back in a dataset has no delete left to send
      const restoredSpotIds = new Set(Object.values(datasets).flatMap(dataset => (dataset.spotIds || []).map(String)));
      state.deletedSpotsToUpload = state.deletedSpotsToUpload.filter(({spotId}) => !restoredSpotIds.has(String(spotId)));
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
    updatedDatasetProperties(state, action) {
      console.log('UpdatedDataset', action.payload);
      state.datasets[action.payload.id].name = action.payload.name;
    },
    updatedProject(state, action) {
      const {field, value} = action.payload;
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
      state.expectedServerTimestamps.spots = {};
      state.movedSpotsToUpload = [];
    });
    // A canceled interval drag puts its Spots back as they were, so the records the drag made go too: those holding the
    // very timestamp a Spot is put back with. A record from before the drag holds an older one, as the change it records
    // gave the Spot a newer timestamp, so it stays.
    builder.addCase(restoredIntervalDragSnapshot, (state, action) => {
      const records = state.expectedServerTimestamps.spots;
      action.payload.forEach(({properties: {id, modified_timestamp}}) => {
        if (records[id] === modified_timestamp) delete records[id];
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
  recordedNewSpots,
  removedDatasetDeleteUploaded,
  removedExpectedServerSpotTimestamps,
  removedSampleSpotIdsToUpload,
  removedSpotChangeUploaded,
  resetProjectState,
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
  updatedDatasetProperties,
  updatedProject,
  updatedProjectPreference,
} = projectSlice.actions;

export default projectSlice.reducer;
