import {createSlice} from '@reduxjs/toolkit';

import {DEFAULT_GEOLOGIC_TYPES, DEFAULT_RELATIONSHIP_TYPES} from './project.constants';
import {getNewId, isEmpty, isEqual, isSameId} from '../../shared/helpers';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';
import {
  canMoveSpotIdsToDataset,
  getDatasetWithSpotId,
  isReadOnlyDatasetId,
  isSpotIdInDataset,
  putBackItems,
} from '../spots/spots.helpers';
import {deletedSpot, deletedSpots} from '../spots/spots.slice';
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

const normalizeProject = (project) => {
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
    if (dataset.spotIds?.some(isDeletedId)) dataset.spotIds = dataset.spotIds.filter(id => !isDeletedId(id));
  });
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
  deviceBackUpDirectoryExists: false,
  downloadsDirectory: false, //Android Only
  isImageTransferring: false,
  isMultipleFeaturesTaggingEnabled: false,
  isTestingMode: false,
  project: {},
  projectTransferProgress: 0,
  readOnlyDatasetsIds: [],
  // Sample Spots saved since the last upload, so strabospot.org does not have them as they are on the device yet.
  // Native only: a web save is an upload.
  sampleSpotIdsToUpload: [],
  selectedTag: {},
  targetDatasetId: undefined,
};

// Opening a save from the device restores these. projects.slice.test.js lists the fields it leaves out, and why.
export const PROJECT_STATE_RESTORED_ON_OPEN = ['readOnlyDatasetsIds', 'sampleSpotIdsToUpload'];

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
    addedDatasetFromServer(state, action) {
      state.datasets = {...state.datasets, [action.payload.id]: action.payload};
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
    movedSpotIdBetweenDatasets(state, action) {
      const {spotIds, toDatasetId} = action.payload;
      // Nothing is moved into or out of a read only dataset, whatever the caller asked for. The web listener asks the
      // same question before sending the move to the server.
      if (!canMoveSpotIdsToDataset(spotIds, toDatasetId, state.datasets, state.readOnlyDatasetsIds)) return;
      // Only the datasets whose Spots change are written, so the rest are not marked modified. A Spot already in the
      // dataset it is moved to keeps its place there, rather than going to the end and marking the dataset modified.
      Object.entries(state.datasets).forEach(([datasetId, dataset]) => {
        const currentSpotIds = dataset.spotIds || [];
        const updatedSpotIds = datasetId === toDatasetId.toString()
          ? [...currentSpotIds, ...spotIds.filter(spotId => !isSpotIdInDataset(dataset, spotId))]
          : currentSpotIds.filter(id => !spotIds.some(spotId => isSameId(id, spotId)));
        if (!isEqual(currentSpotIds, updatedSpotIds)) dataset.spotIds = updatedSpotIds;
      });
    },
    // What propagateModifiedTimestamps found an action changed, which it applies here rather than to the state itself:
    // redux-persist saves a slice only when the slice's own reducer changes it, so a change made around it is lost on a
    // reload or restart. Sets the time given on the datasets given that still exist and on the project.
    // {datasetIds, timestamp}
    propagatedChanges(state, action) {
      const {datasetIds, timestamp} = action.payload;
      datasetIds.forEach((datasetId) => {
        if (state.datasets[datasetId]) state.datasets[datasetId].modified_timestamp = timestamp;
      });
      state.project.modified_timestamp = timestamp;
    },
    removedSampleSpotIdsToUpload(state, action) {
      state.sampleSpotIdsToUpload = state.sampleSpotIdsToUpload.filter(id => !action.payload.includes(id));
    },
    resetProjectState() {
      return initialProjectState;
    },
    // Undoes the delete of the Spots given: each goes back in the dataset, tags and memos that held it, given as they
    // were before the delete. Everything else stays as it is now, as it can have changed since. A Spot whose dataset has
    // been deleted since stays deleted.
    restoredSpotReferences(state, action) {
      const {datasets, memos = [], spotIds, tags = []} = action.payload;
      const isInDataset = spotId => !!getDatasetWithSpotId(state.datasets, spotId);
      const deletedSpotIds = spotIds.filter(spotId => !isInDataset(spotId));
      const isDeletedId = id => deletedSpotIds.some(spotId => isSameId(spotId, id));
      Object.values(datasets).filter(datasetBefore => datasetBefore.spotIds?.some(isDeletedId)).forEach((datasetBefore) => {
        const dataset = state.datasets[datasetBefore.id];
        if (dataset) dataset.spotIds = putBackItems(dataset.spotIds, datasetBefore.spotIds, isDeletedId);
      });
      const restoredSpotIds = deletedSpotIds.filter(isInDataset);
      const isRestoredId = id => restoredSpotIds.some(spotId => isSameId(spotId, id));

      const timestamp = Date.now();
      // Puts the Spots back in the tag or memo, if it is still there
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
        putBackIn(state.project.tags?.find(tag => tag?.id === tagBefore.id), tagBefore);
        // The tag pages save from this copy
        if (state.selectedTag?.id === tagBefore.id) putBackIn(state.selectedTag, tagBefore);
      });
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
    builder.addCase(deletedSpots, (state, action) => removeDeletedSpotIds(state, action.payload, action.meta.timestamp));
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
  movedSpotIdBetweenDatasets,
  propagatedChanges,
  removedSampleSpotIdsToUpload,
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
