import {combineReducers} from '@reduxjs/toolkit';

import projectSliceReducer, {
  addedDatasetFromServer,
  addedProjectFromServer,
  addedSpotToTags,
  mergedDatasetFromServer,
  addedTagToSelectedSpot,
  addedTemplates,
  deletedDataset,
  deletedSpotIdFromDataset,
  deletedTemplate,
  keptDeviceSpots,
  migrateMemoTimestamps,
  movedSpotIdBetweenDatasets,
  PROJECT_STATE_RESTORED_ON_OPEN,
  recordedDatasetLinks,
  recordedNewSpots,
  removedDatasetDeleteUploaded,
  removedDeletionsUploaded,
  removedExpectedServerSpots,
  removedSpotChangeUploaded,
  restoredDatasetLinks,
  restoredSpotReferences,
  setActiveDatasets,
  setActiveDatasetsMultiple,
  setActiveTemplates,
  setReadOnlyDatasetsIds,
  setTargetDataset,
  setUseContinuousTagging,
  setUseTemplate,
  undidDatasetDelete,
  updatedProject,
  updatedProjectPreference,
} from './projects.slice';
import {getRecordedTimestamps, makeServerCopies} from '../../../jest/serverCopies';
import propagateModifiedTimestamps from '../../store/propagateModifiedTimestamps';
import {preparedWholeProjectUpload} from '../connections/connections.slice';
import spotSliceReducer, {deletedSpot, deletedSpots} from '../spots/spots.slice';
import {MEASUREMENT_TEMPLATE_KEY} from '../templates/templates.constants';

// Through the root reducer wrapper, as in the store, since it is what updates the dataset and project timestamps. Each
// test gives only the fields it is about, over the slice's initial state, as the store always starts from.
const rootReducer = propagateModifiedTimestamps(combineReducers({project: projectSliceReducer}));
const initialState = projectSliceReducer(undefined, {type: 'init'});
const projectReducer = (state, action) => rootReducer({project: {...initialState, ...state}}, action).project;

// Spot ids are stored as numbers, but a Spot deleted by a caller holding a string id has to come out just the same
const spotId = 1756000000001;
const otherSpotId = 1756000000002;

const getDatasetsState = () => ({
  datasets: {
    12: {id: 12, modified_timestamp: 1, name: 'Dataset 1', spotIds: [spotId, otherSpotId]},
    13: {id: 13, modified_timestamp: 1, name: 'Dataset 2', spotIds: [1756000000003]},
  },
  project: {modified_timestamp: 1},
});

// A dataset id can be held as a string, as after a download, and must still be known for the same dataset
describe('active datasets', () => {
  it('turns off a dataset held by its id as a string', () => {
    const state = {activeDatasetsIds: ['12', 13]};
    const {activeDatasetsIds} = projectReducer(state, setActiveDatasets({bool: false, dataset: 12}));
    expect(activeDatasetsIds).toEqual([13]);
  });

  it('turns on a dataset already held by its id as a string without adding it twice', () => {
    const state = {activeDatasetsIds: ['12']};
    const {activeDatasetsIds} = projectReducer(state, setActiveDatasets({bool: true, dataset: 12}));
    expect(activeDatasetsIds).toEqual(['12']);
  });

  it('keeps the target when it is still shown, known by its id as a string', () => {
    const state = {activeDatasetsIds: [12], targetDatasetId: '12'};
    expect(projectReducer(state, setActiveDatasetsMultiple([12, 13])).targetDatasetId).toBe('12');
  });

  it('stops showing a deleted dataset held by its id as a string', () => {
    const state = {...getDatasetsState(), activeDatasetsIds: ['12', 13]};
    const {activeDatasetsIds, datasets} = projectReducer(state, deletedDataset(12));
    expect(datasets[12]).toBeUndefined();
    expect(activeDatasetsIds).toEqual([13]);
  });

  it('drops the target when it is no longer shown', () => {
    const state = {activeDatasetsIds: [12], targetDatasetId: 12};
    expect(projectReducer(state, setActiveDatasetsMultiple([13])).targetDatasetId).toBeUndefined();
  });
});

describe('addedProjectFromServer', () => {
  // The whole point of the rename living in normalizeProject: memos arriving from the server are upgraded
  // before anything reads them, so the memo list sorts on one field name
  it('renames memo timestamps on a project coming from the server', () => {
    const incoming = {
      id: 1, modified_timestamp: 1,
      reports: [{id: 'r1', name: 'Old Memo', updated_timestamp: 1756000000000}],
    };
    const {project} = projectReducer({project: {}}, addedProjectFromServer(incoming));
    expect(project.reports[0].modified_timestamp).toBe(1756000000000);
    expect(project.reports[0]).not.toHaveProperty('updated_timestamp');
  });

  // The selected tag is a copy, and the tag pages save from it. Left as it was, it would write the tag back over
  // whatever the server merged into it.
  it('replaces the selected tag with the server\'s copy of it', () => {
    const state = {project: {tags: [{id: 't1', spots: [spotId]}]}, selectedTag: {id: 't1', spots: [spotId]}};
    const incoming = {id: 1, tags: [{id: 't1', spots: [spotId, otherSpotId]}]};
    const {selectedTag} = projectReducer(state, addedProjectFromServer(incoming));
    expect(selectedTag).toEqual({id: 't1', spots: [spotId, otherSpotId]});
  });

  it('clears the selected tag when the server no longer has it', () => {
    const state = {project: {tags: [{id: 't1'}]}, selectedTag: {id: 't1'}};
    const {selectedTag} = projectReducer(state, addedProjectFromServer({id: 1, tags: [{id: 't2'}]}));
    expect(selectedTag).toEqual({});
  });

  it('leaves no tag selected when none was', () => {
    const state = {project: {}, selectedTag: {}};
    const {selectedTag} = projectReducer(state, addedProjectFromServer({id: 1, tags: [{id: 't1'}]}));
    expect(selectedTag).toEqual({});
  });
});

// Run for every Spot made while continuous tagging is on, among what can be hundreds of tags
describe('addedSpotToTags', () => {
  it('adds a Spot to the tags given, leaving the other tags as they were', () => {
    const tag = {id: 't1', spots: [spotId]};
    const otherTag = {id: 't2', spots: [spotId]};
    const {project: {tags}} = projectReducer({project: {tags: [tag, otherTag]}},
      addedSpotToTags({spotId: otherSpotId, tagIds: ['t1']}));
    expect(tags[0]).toEqual({id: 't1', modified_timestamp: expect.any(Number), spots: [spotId, otherSpotId]});
    expect(tags[1]).toBe(otherTag);
  });

  it('gives a tag holding no Spots yet its first', () => {
    const {project: {tags}} = projectReducer({project: {tags: [{id: 't1'}]}},
      addedSpotToTags({spotId: spotId, tagIds: ['t1']}));
    expect(tags[0].spots).toEqual([spotId]);
  });
});

// Left out: the project and datasets load on their own, the opening code picks the shown and target datasets, testing
// mode outlasts any project, and the rest is on-screen or in-progress state
it('decides for every field whether opening a save restores it', () => {
  const notRestored = [
    'activeDatasetsIds', 'addTagToSelectedSpot', 'backupFileName', 'datasets', 'deviceBackUpDirectoryExists',
    'downloadsDirectory', 'isImageTransferring', 'isMultipleFeaturesTaggingEnabled', 'isTestingMode', 'project',
    'projectTransferProgress', 'selectedTag', 'targetDatasetId',
  ];
  const fields = Object.keys(projectSliceReducer(undefined, {type: 'init'})).sort();
  expect([...PROJECT_STATE_RESTORED_ON_OPEN, ...notRestored].sort()).toEqual(fields);
});

// An upload sends only the Spots there are, so what was deleted or moved has to be kept until it goes up on its own
describe('Spot deletes and moves waiting to upload', () => {
  const withSpotsReducer = propagateModifiedTimestamps(
    combineReducers({project: projectSliceReducer, spot: spotSliceReducer}));
  const spots = [spotId, otherSpotId, 1756000000003].reduce(
    (acc, id) => ({...acc, [id]: {properties: {id: id}, type: 'Feature'}}), {});
  const reduce = (state, action) => withSpotsReducer(
    {project: {...initialState, ...state}, spot: {recentViews: [], selectedSpot: {}, spots: spots}}, action).project;

  it('keeps a deleted Spot with the dataset it was in', () => {
    const {deletedSpotsToUpload} = reduce(getDatasetsState(), deletedSpot(spotId));
    expect(deletedSpotsToUpload).toEqual([{datasetId: 12, deletedTimestamp: expect.any(Number), spotId: spotId}]);
  });

  it('drops the delete when the delete is undone', () => {
    const deleted = reduce(getDatasetsState(), deletedSpot(spotId));
    const {deletedSpotsToUpload} = reduce(deleted, restoredSpotReferences(
      {datasets: getDatasetsState().datasets, spotIds: [spotId]}));
    expect(deletedSpotsToUpload).toEqual([]);
  });

  it('keeps only a Spot\'s last move, and none for a Spot already in the dataset', () => {
    const moved = reduce(getDatasetsState(), movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 13}));
    expect(moved.movedSpotsToUpload).toEqual([{datasetId: 13, fromDatasetId: 12, spotId: spotId}]);
    const movedBack = reduce(moved, movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 12}));
    expect(movedBack.movedSpotsToUpload).toEqual([{datasetId: 12, fromDatasetId: 12, spotId: spotId}]);
    const notMoved = reduce(movedBack, movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 12}));
    expect(notMoved.movedSpotsToUpload).toEqual([{datasetId: 12, fromDatasetId: 12, spotId: spotId}]);
  });

  // The server still has it in the dataset it left, which deleting the other one there leaves alone
  it('keeps the delete of a Spot moved into a dataset that is then deleted, under the dataset it left', () => {
    const moved = reduce(getDatasetsState(), movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 13}));
    const spotsDeleted = reduce(moved, deletedSpots([spotId, 1756000000003]));
    expect(spotsDeleted.datasets[12]).not.toBe(moved.datasets[12]);  // So it goes up, with the delete
    expect(reduce(spotsDeleted, deletedDataset(13)).deletedSpotsToUpload).toEqual(
      [{datasetId: 12, deletedTimestamp: expect.any(Number), spotId: spotId}]);
  });

  it('drops the move of a Spot deleted afterwards', () => {
    const moved = reduce(getDatasetsState(), movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 13}));
    expect(reduce(moved, deletedSpot(spotId)).movedSpotsToUpload).toEqual([]);
  });

  // A deleted dataset has nothing left to upload, and the server's copy replaces the device's along with its changes
  it.each([['deleted', deletedDataset(13)], ['replaced by the server\'s copy',
    addedDatasetFromServer({id: 13, modified_timestamp: 2, name: 'Dataset 2', spotIds: []})]])(
    'drops the deletes and moves of a dataset %s', (_, action) => {
      const state = {
        ...getDatasetsState(),
        deletedSpotsToUpload: [{datasetId: 13, spotId: 1}, {datasetId: 12, spotId: 2}],
        // Deleted from 13, moved into it, in it, and in 12
        expectedServerCopies: makeServerCopies({1: 5, 2: 5, 3: 5, 1756000000003: 5, [spotId]: 5}),
        movedSpotsToUpload: [{datasetId: 13, spotId: 3}],
      };
      const reduced = reduce(state, action);
      const {deletedSpotsToUpload, movedSpotsToUpload} = reduced;
      expect(deletedSpotsToUpload).toEqual([{datasetId: 12, spotId: 2}]);
      expect(movedSpotsToUpload).toEqual([]);
      expect(getRecordedTimestamps(reduced)).toEqual({2: 5, 3: 5, [spotId]: 5});
    });

  // Sent whole to a server without the project, there is nothing on it to delete, move or compare with
  it('drops every delete, move and record when the project goes up whole', () => {
    const state = {
      ...getDatasetsState(),
      deletedSpotsToUpload: [{datasetId: 12, spotId: 2}],
      expectedServerCopies: makeServerCopies({[spotId]: 5}),
      movedSpotsToUpload: [{datasetId: 13, spotId: 3}],
    };
    const {deletedSpotsToUpload, expectedServerCopies, movedSpotsToUpload} = reduce(state,
      preparedWholeProjectUpload());
    expect(deletedSpotsToUpload).toEqual([]);
    expect(movedSpotsToUpload).toEqual([]);
    expect(expectedServerCopies.spots).toEqual({});
  });

  // Moved again while the first move was going up, the Spot still has its second move to send
  it('drops only the change sent', () => {
    const state = {movedSpotsToUpload: [{datasetId: 12, spotId: spotId}]};
    const sentEarlier = reduce(state, removedSpotChangeUploaded({datasetId: 13, spotId: spotId}));
    expect(sentEarlier.movedSpotsToUpload).toEqual([{datasetId: 12, spotId: spotId}]);
    const sent = reduce(state, removedSpotChangeUploaded({datasetId: 12, spotId: spotId}));
    expect(sent.movedSpotsToUpload).toEqual([]);
  });

  // The server then has the Spot as it is here, gone or not
  it('drops the record of a Spot once its delete or the Spot itself is sent', () => {
    const state = {expectedServerCopies: makeServerCopies({[spotId]: 5, [otherSpotId]: 5})};
    const deleteSent = reduce(state, removedSpotChangeUploaded({datasetId: 12, isDelete: true, spotId: spotId}));
    expect(getRecordedTimestamps(deleteSent)).toEqual({[otherSpotId]: 5});
    const spotSent = reduce(state, removedExpectedServerSpots([otherSpotId]));
    expect(getRecordedTimestamps(spotSent)).toEqual({[spotId]: 5});
  });
});

// The server keeps what an upload leaves out, so each delete made here is recorded for it, and each undone, forgotten
describe('deletes for the server to record', () => {
  const withSpotsReducer = propagateModifiedTimestamps(
    combineReducers({project: projectSliceReducer, spot: spotSliceReducer}));
  const spots = [spotId, otherSpotId].reduce(
    (acc, id) => ({...acc, [id]: {properties: {id: id}, type: 'Feature'}}), {});
  const reduce = (state, action) => withSpotsReducer(
    {project: {...initialState, ...state}, spot: {recentViews: [], selectedSpot: {}, spots: spots}}, action).project;
  const tag = {id: 't1', spots: [spotId, otherSpotId]};
  const withTag = () => ({...getDatasetsState(), project: {modified_timestamp: 1, tags: [tag]}});

  it.each([
    ['memo', 'reports', [{id: 'm1'}], 'report'],
    ['tag', 'tags', [{id: 't1'}], 'tag'],
    ['template', 'templates', {planar: {templates: [{id: 'p1'}]}}, 'template'],
  ])('records a %s deleted here', (_, field, value, type) => {
    const state = {project: {[field]: value}};
    const {deletionsToUpload} = projectReducer(state,
      updatedProject({field: field, value: field === 'templates' ? {} : []}));
    expect(deletionsToUpload).toEqual([{deleted_at: expect.any(Number), id: type === 'template' ? 'p1' : value[0].id,
      type: type}]);
  });

  it('records a template deleted from its page', () => {
    const state = {project: {templates: {planar: {templates: [{id: 'p1'}, {id: 'p2'}]}}}};
    const {deletionsToUpload} = projectReducer(state, deletedTemplate({key: 'planar', template: {id: 'p1'}}));
    expect(deletionsToUpload).toEqual([{deleted_at: expect.any(Number), id: 'p1', type: 'template'}]);
  });

  it('records a Spot taken out of a tag, and forgets it when the Spot is put back', () => {
    const removed = projectReducer(withTag(), updatedProject({field: 'tags', value: [{...tag, spots: [spotId]}]}));
    expect(removed.deletionsToUpload).toEqual(
      [{deleted_at: expect.any(Number), id: `t1/${otherSpotId}`, type: 'tag_spot'}]);
    const putBack = projectReducer(removed, addedSpotToTags({spotId: otherSpotId, tagIds: ['t1']}));
    expect(putBack.deletionsToUpload).toEqual([]);
    expect(putBack.restoredDeletionsToUpload).toEqual([{id: `t1/${otherSpotId}`, type: 'tag_spot'}]);
  });

  // Recorded for the server only once it has deleted the Spot, at the time it was deleted here
  it('records a Spot deleted here once its delete is sent, and takes it out of its tags', () => {
    const deleted = reduce(withTag(), deletedSpot(spotId));
    const [deletedSpotChange] = deleted.deletedSpotsToUpload;
    expect(deleted.deletionsToUpload).toEqual(
      [{deleted_at: deletedSpotChange.deletedTimestamp, id: `t1/${spotId}`, type: 'tag_spot'}]);
    const sent = reduce(deleted, removedSpotChangeUploaded({...deletedSpotChange, isDelete: true}));
    expect(sent.deletionsToUpload).toEqual([...deleted.deletionsToUpload,
      {deleted_at: deletedSpotChange.deletedTimestamp, id: spotId, type: 'spot'}]);
  });

  it('records nothing for the server when a Spot delete is undone before it is sent', () => {
    const deleted = reduce(withTag(), deletedSpot(spotId));
    const undone = reduce(deleted, restoredSpotReferences(
      {datasets: withTag().datasets, spotIds: [spotId], tags: [tag]}));
    expect(undone.deletionsToUpload).toEqual([]);
    expect(undone.restoredDeletionsToUpload).toEqual([{id: `t1/${spotId}`, type: 'tag_spot'}]);
  });

  // The server deleted it, so it goes up again as a Spot the server doesn't have
  it('has the server forget a Spot delete already sent when it is undone', () => {
    const deleted = reduce(withTag(), deletedSpot(spotId));
    const sent = reduce(deleted, removedSpotChangeUploaded({...deleted.deletedSpotsToUpload[0], isDelete: true}));
    const undone = reduce(sent, restoredSpotReferences({datasets: withTag().datasets, spotIds: [spotId]}));
    expect(undone.deletionsToUpload).toEqual([{deleted_at: expect.any(Number), id: `t1/${spotId}`, type: 'tag_spot'}]);
    expect(undone.restoredDeletionsToUpload).toEqual([{id: String(spotId), type: 'spot'}]);
    expect(undone.expectedServerCopies.spots[spotId].modified_timestamp).toBeNull();
  });

  // Undone while its delete was going up, the server has deleted it, and recording that would keep it out for good
  it('sends a Spot again whose delete was undone while it went up, rather than recording the delete', () => {
    const deleted = reduce(withTag(), deletedSpot(spotId));
    const [deletedSpotChange] = deleted.deletedSpotsToUpload;
    const undone = reduce(deleted, restoredSpotReferences({datasets: withTag().datasets, spotIds: [spotId]}));
    const sent = reduce(undone, removedSpotChangeUploaded({...deletedSpotChange, isDelete: true}));
    expect(sent.deletionsToUpload.filter(deletion => deletion.type === 'spot')).toEqual([]);
    expect(sent.restoredDeletionsToUpload).toContainEqual({id: spotId, type: 'spot'});
    expect(sent.expectedServerCopies.spots[spotId].modified_timestamp).toBeNull();
  });

  // The user's changes since, and what a sync brought in, stay. Only the Spot comes back.
  describe('undoing a Spot delete after something else changed', () => {
    const memo = {id: 'm1', spots: [spotId]};
    const before = {...withTag(), project: {...withTag().project, reports: [memo]}};
    const deleted = reduce(before, deletedSpot(spotId));
    const undo = (state, snapshot = {}) => reduce(state, restoredSpotReferences({datasets: before.datasets,
      memos: [memo], movedSpots: [], spotIds: [spotId], tags: [tag], ...snapshot}));

    it('puts the Spot back where it was in its dataset, tags and memos', () => {
      const undone = undo(deleted);
      expect(undone.datasets[12].spotIds).toEqual([spotId, otherSpotId]);
      expect(undone.project.tags[0].spots).toEqual([spotId, otherSpotId]);
      expect(undone.project.reports[0].spots).toEqual([spotId]);
    });

    it('leaves another Spot deleted since deleted, its delete still to go up', () => {
      const undone = undo(reduce(deleted, deletedSpot(otherSpotId)));
      expect(undone.datasets[12].spotIds).toEqual([spotId]);
      expect(undone.project.tags[0].spots).toEqual([spotId]);
      expect(undone.deletedSpotsToUpload.map(change => change.spotId)).toEqual([otherSpotId]);
    });

    it('keeps the dataset, tag and memo a sync brought in, and records no delete of them', () => {
      const synced = [
        addedDatasetFromServer({id: 14, modified_timestamp: 5, name: 'Dataset 3', spotIds: []}),
        addedProjectFromServer(
          {...deleted.project, reports: [...deleted.project.reports, {id: 'm2'}], tags: [...deleted.project.tags, {id: 't2'}]}),
      ].reduce(reduce, deleted);
      const undone = undo(synced);
      expect(Object.keys(undone.datasets)).toEqual(['12', '13', '14']);
      expect(undone.project.tags.map(({id}) => id)).toEqual(['t1', 't2']);
      expect(undone.project.reports.map(({id}) => id)).toEqual(['m1', 'm2']);
      expect(undone.deletionsToUpload).toEqual([]);
    });

    it('passes over an empty entry among the tags and memos', () => {
      const withEmpty = reduce({...before, project: {...before.project, reports: [null, memo], tags: [null, tag]}},
        deletedSpot(spotId));
      const undone = undo(withEmpty, {memos: [null, memo], tags: [null, tag]});
      expect(undone.project.tags).toEqual([null, expect.objectContaining({spots: [spotId, otherSpotId]})]);
      expect(undone.project.reports).toEqual([null, expect.objectContaining({spots: [spotId]})]);
    });

    it('leaves a tag deleted since deleted', () => {
      const undone = undo(reduce(deleted, updatedProject({field: 'tags', value: []})));
      expect(undone.project.tags).toEqual([]);
      expect(undone.deletionsToUpload).toContainEqual({deleted_at: expect.any(Number), id: 't1', type: 'tag'});
    });

    it('puts nothing back when the dataset has been deleted since', () => {
      const undone = undo(reduce(deleted, deletedDataset(12)));
      expect(Object.keys(undone.datasets)).toEqual(['13']);
      expect(undone.project.tags[0].spots).toEqual([otherSpotId]);
    });

    // The tag pages save from the selected tag, so a Spot missing from it would be taken out of the tag again
    it('puts the Spot\'s tagged features back, in the selected tag too', () => {
      const featureTag = {features: {[spotId]: ['f1']}, id: 't1'};
      const deletedFeatures = reduce({...before, project: {...before.project, tags: [featureTag]}, selectedTag: featureTag},
        deletedSpot(spotId));
      const undone = undo(deletedFeatures, {tags: [featureTag]});
      expect(undone.project.tags[0].features).toEqual({[spotId]: ['f1']});
      expect(undone.selectedTag.features).toEqual({[spotId]: ['f1']});
    });

    // Without its move, it would go up in its new dataset with the server still holding it in the old one
    it('still sends the move of a Spot moved before its delete', () => {
      const movedSpots = [{datasetId: 12, spotId: spotId}];
      const deletedAfterMove = reduce({...before, movedSpotsToUpload: movedSpots}, deletedSpot(spotId));
      expect(deletedAfterMove.movedSpotsToUpload).toEqual([]);
      expect(undo(deletedAfterMove, {movedSpots: movedSpots}).movedSpotsToUpload).toEqual(movedSpots);
    });
  });

  // The server can't record a delete with no id, and refuses the whole request over one
  it('records nothing for an older template with no id', () => {
    const state = {project: {templates: {planar: {templates: [{name: 'Old'}, {id: 'p2'}]}}}};
    const {deletionsToUpload} = projectReducer(state, deletedTemplate({key: 'planar', template: {name: 'Old'}}));
    expect(deletionsToUpload).toEqual([]);
  });

  // A delete made again while the first went up has a later time, and still has to go up
  it('drops only the deletes and restores sent', () => {
    const deletion = {deleted_at: 5, id: 't1', type: 'tag'};
    const state = {deletionsToUpload: [deletion, {deleted_at: 5, id: 'm1', type: 'report'}],
      restoredDeletionsToUpload: [{id: 't2/1', type: 'tag_spot'}]};
    const sent = projectReducer(state, removedDeletionsUploaded({deletions: [{...deletion, deleted_at: 4}],
      restored: [{id: 't2/1', type: 'tag_spot'}]}));
    expect(sent.deletionsToUpload).toEqual(state.deletionsToUpload);
    expect(sent.restoredDeletionsToUpload).toEqual([]);
    expect(projectReducer(state, removedDeletionsUploaded({deletions: [deletion]})).deletionsToUpload).toEqual(
      [{deleted_at: 5, id: 'm1', type: 'report'}]);
  });

  // The server has nothing of the project to delete from
  it('drops every delete and restore when the project goes up whole', () => {
    const state = {deletionsToUpload: [{deleted_at: 5, id: 't1', type: 'tag'}],
      restoredDeletionsToUpload: [{id: 't2/1', type: 'tag_spot'}]};
    const {deletionsToUpload, restoredDeletionsToUpload} = projectReducer(state, preparedWholeProjectUpload());
    expect(deletionsToUpload).toEqual([]);
    expect(restoredDeletionsToUpload).toEqual([]);
  });

  // A copy from the server is no change made here
  it('records nothing for a project from the server', () => {
    const {deletionsToUpload} = projectReducer(withTag(), addedProjectFromServer({id: 1, tags: []}));
    expect(deletionsToUpload).toEqual([]);
  });
});

// The server deletes a dataset only when asked to
describe('datasets deleted waiting to upload', () => {
  // With the time of the delete, which the server can compare a copy sent later with
  it('keeps a deleted dataset, and when it was deleted, until its delete is sent', () => {
    jest.spyOn(Date, 'now').mockReturnValue(1000);
    const deleted = projectReducer(getDatasetsState(), deletedDataset(13));
    jest.spyOn(Date, 'now').mockReturnValue(2000);
    const deletedAgain = projectReducer(deleted, deletedDataset(13));
    jest.restoreAllMocks();
    expect(deletedAgain.deletedDatasetsToUpload).toEqual([{datasetId: 13, deletedTimestamp: 1000}]);
    expect(projectReducer(deleted, removedDatasetDeleteUploaded({datasetId: 13})).deletedDatasetsToUpload).toEqual([]);
  });

  // Recorded with this device's time, a delete the server made first would have it refuse a change made on another
  // device in between
  it('records only a delete made here once it is sent', () => {
    const deleted = projectReducer(getDatasetsState(), deletedDataset(13));
    const [{deletedTimestamp}] = deleted.deletedDatasetsToUpload;
    const getRecorded = payload => projectReducer(deleted, removedDatasetDeleteUploaded(payload)).deletionsToUpload;
    expect(getRecorded({datasetId: 13})).toEqual([{deleted_at: deletedTimestamp, id: 13, type: 'dataset'}]);
    expect(getRecorded({datasetId: 13, isDeletedByServer: true})).toEqual([]);
  });

  // Or the server would refuse it for as long as this device's clock is behind the delete
  it('has the server forget the delete of a Spot kept here', () => {
    const kept = projectReducer(getDatasetsState(), keptDeviceSpots([{serverSpot: null, spotId: spotId}]));
    expect(kept.restoredDeletionsToUpload).toEqual([{id: spotId, type: 'spot'}]);
    expect(getRecordedTimestamps(kept)).toEqual({[spotId]: null});
  });

  // The server's copy kept in its place has nothing left to delete
  it('drops the delete of a dataset brought back from the server', () => {
    const deleted = projectReducer(getDatasetsState(), deletedDataset(13));
    const broughtBack = projectReducer(deleted, addedDatasetFromServer({id: 13, modified_timestamp: 2, spotIds: []}));
    expect(broughtBack.deletedDatasetsToUpload).toEqual([]);
  });
});

// The server's copy merged Spot by Spot: what changed here stays to go up
describe('mergedDatasetFromServer', () => {
  const merge = (state, payload) => projectReducer({...getDatasetsState(), ...state}, mergedDatasetFromServer(payload));

  it('takes the merged Spots and the timestamp given, keeping the record and adding to it', () => {
    const state = merge({expectedServerCopies: makeServerCopies({[spotId]: 1})},
      {changedSpots: [{serverSpot: {properties: {id: otherSpotId, modified_timestamp: 3}}, spotId: otherSpotId}],
        id: 12, modified_timestamp: 10, spotIds: [spotId, otherSpotId, 7]});
    expect(state.datasets[12]).toEqual({id: 12, modified_timestamp: 10, name: 'Dataset 1',
      spotIds: [spotId, otherSpotId, 7]});
    expect(getRecordedTimestamps(state)).toEqual({[spotId]: 1, [otherSpotId]: 3});
    expect(state.project.modified_timestamp).toBe(1);
  });

  // Moved into it on the server, and still in the dataset it left here until that one is brought down
  it('takes a Spot it gains out of the dataset it was in here, as a Spot is in only one dataset', () => {
    const state = merge({}, {id: 12, modified_timestamp: 10, spotIds: [spotId, otherSpotId, 1756000000003]});
    expect(state.datasets[13].spotIds).toEqual([]);
    expect(state.datasets[13].modified_timestamp).toBe(1);
  });
});

// A prepared package's Spots, which the server doesn't have yet however old they are
// Deleting a dataset takes its Spots out of their tags and memos, on the server too before a conflict is found
describe('a dataset deleted here and brought back', () => {
  const withSpotsReducer = propagateModifiedTimestamps(
    combineReducers({project: projectSliceReducer, spot: spotSliceReducer}));
  const spots = Object.fromEntries([spotId, otherSpotId].map(id => [id, {properties: {id: id}, type: 'Feature'}]));
  const tag = {features: {[spotId]: ['f1']}, id: 't1', spots: [spotId, otherSpotId]};
  const memo = {id: 'm1', spots: [spotId]};
  const deleteDataset12 = () => [recordedDatasetLinks(12), deletedSpot(spotId), deletedSpot(otherSpotId),
    deletedDataset(12)].reduce((state, action) => withSpotsReducer(state, action), {
    project: {...initialState, ...getDatasetsState(),
      project: {modified_timestamp: 1, reports: [memo, {id: 'm2'}], tags: [tag, {id: 't2'}]}},
    spot: {recentViews: [], selectedSpot: {}, spots: spots},
  }).project;
  const bringBack = (state, spotIds) => [undidDatasetDelete(12),
    addedDatasetFromServer({id: 12, modified_timestamp: 9, name: 'Dataset 1', spotIds: spotIds}),
    restoredDatasetLinks(12)].reduce(projectReducer, state);

  it('has its Spots back in their tags and memos, for the server too', () => {
    const deleted = deleteDataset12();
    expect(deleted.project.tags[0].spots).toBeUndefined();
    const {linksOfDeletedDatasets, project, restoredDeletionsToUpload} = bringBack(deleted, [spotId, otherSpotId]);
    expect(project.tags[0]).toMatchObject(tag);
    expect(project.reports[0]).toMatchObject(memo);
    expect(restoredDeletionsToUpload.map(({id}) => id)).toEqual([`t1/${spotId}`, `t1/${otherSpotId}`]);
    expect(linksOfDeletedDatasets).toEqual([]);
  });

  it('leaves out a Spot the server no longer has', () => {
    const {project} = bringBack(deleteDataset12(), [otherSpotId]);
    expect(project.tags[0].spots).toEqual([otherSpotId]);
    expect(project.reports[0].spots).toBeUndefined();
  });

  it('keeps nothing of them once the server has deleted it', () => {
    const deleted = deleteDataset12();
    expect(deleted.linksOfDeletedDatasets).toHaveLength(1);
    expect(projectReducer(deleted, removedDatasetDeleteUploaded({datasetId: 12})).linksOfDeletedDatasets).toEqual([]);
  });
});

describe('recordedNewSpots', () => {
  // Deleted here before, one has an older timestamp than its delete, so the server would refuse it for good
  it('has the server forget any delete of the Spots', () => {
    const {restoredDeletionsToUpload} = projectReducer(getDatasetsState(), recordedNewSpots([spotId]));
    expect(restoredDeletionsToUpload).toEqual([{id: spotId, type: 'spot'}]);
  });

  it('records each Spot as one the server doesn\'t have, changing no timestamp', () => {
    const state = projectReducer(getDatasetsState(), recordedNewSpots([String(spotId)]));
    expect(getRecordedTimestamps(state)).toEqual({[spotId]: null});
    expect(state.datasets[12].modified_timestamp).toBe(1);
    expect(state.project.modified_timestamp).toBe(1);
  });

  // Deleted here and added back by the package, it still has the server's copy to go by
  it('keeps the record a Spot already has', () => {
    const state = projectReducer({...getDatasetsState(), expectedServerCopies: makeServerCopies({[spotId]: 5})},
      recordedNewSpots([String(spotId)]));
    expect(getRecordedTimestamps(state)).toEqual({[spotId]: 5});
  });
});

describe('deletedSpotIdFromDataset', () => {
  it('takes the Spot out of the dataset it is given', () => {
    const {datasets} = projectReducer(getDatasetsState(), deletedSpotIdFromDataset({datasetId: 12, spotId: spotId}));
    expect(datasets[12].spotIds).toEqual([otherSpotId]);
  });

  it('takes the Spot out when its id is given as a string', () => {
    const action = deletedSpotIdFromDataset({datasetId: 12, spotId: spotId.toString()});
    const {datasets} = projectReducer(getDatasetsState(), action);
    expect(datasets[12].spotIds).toEqual([otherSpotId]);
  });
});

// A Spot deleted takes its id out of whatever in the project holds it, in the same dispatch
describe('deleting Spots', () => {
  // Through the Spot slice too, since a Spot delete is its action, and with the Spots there to delete
  const spotsRootReducer = propagateModifiedTimestamps(
    combineReducers({project: projectSliceReducer, spot: spotSliceReducer}));
  const spotsToDelete = [spotId, otherSpotId, 1756000000003].reduce(
    (acc, id) => ({...acc, [id]: {properties: {id: id}, type: 'Feature'}}), {});
  const deleteSpots = (state, action) => spotsRootReducer(
    {project: {...initialState, ...state}, spot: {recentViews: [], selectedSpot: {}, spots: spotsToDelete}}, action).project;

  describe('from datasets', () => {
    it('takes the Spot out of the dataset holding it', () => {
      const {datasets} = deleteSpots(getDatasetsState(), deletedSpot(spotId));
      expect(datasets[12].spotIds).toEqual([otherSpotId]);
      expect(datasets[12].modified_timestamp).toBeGreaterThan(1);
    });

    it('takes the Spot out when its id is given as a string', () => {
      const {datasets} = deleteSpots(getDatasetsState(), deletedSpot(spotId.toString()));
      expect(datasets[12].spotIds).toEqual([otherSpotId]);
      expect(datasets[12].modified_timestamp).toBeGreaterThan(1);
    });

    // A dataset the Spot was never in must not be marked modified, or it gets uploaded for nothing
    it('leaves a dataset without the Spot untouched', () => {
      const {datasets} = deleteSpots(getDatasetsState(), deletedSpot(spotId.toString()));
      expect(datasets[13]).toEqual(getDatasetsState().datasets[13]);
    });

    it('leaves a dataset with no Spots yet unmarked', () => {
      const state = getDatasetsState();
      state.datasets[14] = {id: 14, modified_timestamp: 1, name: 'Empty'};
      const {datasets} = deleteSpots(state, deletedSpot(spotId));
      expect(datasets[14].modified_timestamp).toBe(1);
    });

    // An id left behind in a dataset after its Spot went, which the dataset delete allows for
    it('marks the dataset modified when the id deleted has no Spot left', () => {
      const state = getDatasetsState();
      state.datasets[14] = {id: 14, modified_timestamp: 1, name: 'Dangling', spotIds: [1756000000009]};
      const {datasets, project} = deleteSpots(state, deletedSpots([1756000000009]));
      expect(datasets[14].spotIds).toEqual([]);
      expect(datasets[14].modified_timestamp).toBeGreaterThan(1);
      expect(project.modified_timestamp).toBe(datasets[14].modified_timestamp);
    });

    it('takes several Spots out of their datasets at once', () => {
      const {datasets} = deleteSpots(getDatasetsState(), deletedSpots([spotId, '1756000000003']));
      expect(datasets[12].spotIds).toEqual([otherSpotId]);
      expect(datasets[13].spotIds).toEqual([]);
    });
  });

  describe('from memos', () => {
    const getState = () => ({
      datasets: {},
      project: {
        modified_timestamp: 1,
        reports: [
          {id: 'r1', name: 'Memo 1', spots: [spotId, otherSpotId]},
          {id: 'r2', name: 'Memo 2', spots: [otherSpotId]},
        ],
      },
    });

    it('takes the Spot out of the memo holding it, leaving the others alone', () => {
      const {project} = deleteSpots(getState(), deletedSpot(spotId));
      expect(project.reports[0].spots).toEqual([otherSpotId]);
      expect(project.reports[1].spots).toEqual([otherSpotId]);
    });

    it('takes the Spot out when its id is given as a string', () => {
      const {project} = deleteSpots(getState(), deletedSpot(spotId.toString()));
      expect(project.reports[0].spots).toEqual([otherSpotId]);
    });

    it('drops spots entirely when the Spot was the only one, string id or not', () => {
      const state = {
        datasets: {},
        project: {modified_timestamp: 1, reports: [{id: 'r1', name: 'Memo 1', spots: [spotId]}]},
      };
      const {project} = deleteSpots(state, deletedSpot(spotId.toString()));
      expect(project.reports[0].spots).toBeUndefined();
      expect(project.reports[0].modified_timestamp).toBeGreaterThan(1);
    });

    // As a dataset delete does, with all its Spots in the one action
    it('takes several Spots out at once', () => {
      const {project} = deleteSpots(getState(), deletedSpots([spotId, otherSpotId.toString()]));
      expect(project.reports[0].spots).toBeUndefined();
      expect(project.reports[1].spots).toBeUndefined();
    });
  });

  describe('from tags', () => {
    const getState = () => ({
      datasets: {},
      project: {
        modified_timestamp: 1,
        tags: [
          {features: {[spotId]: ['f1'], [otherSpotId]: ['f2']}, id: 't1', name: 'Tag 1', spots: [spotId, otherSpotId]},
          {id: 't2', name: 'Tag 2', spots: [otherSpotId]},
        ],
      },
      selectedTag: {},
    });

    it('takes the Spot out of the tag holding it, leaving the others alone', () => {
      const {project} = deleteSpots(getState(), deletedSpot(spotId));
      expect(project.tags[0].spots).toEqual([otherSpotId]);
      expect(project.tags[1].spots).toEqual([otherSpotId]);
    });

    it('takes the Spot out when its id is given as a string', () => {
      const {project} = deleteSpots(getState(), deletedSpot(spotId.toString()));
      expect(project.tags[0].spots).toEqual([otherSpotId]);
    });

    // One change carries one time, so a tag or memo is never newer than the project holding it
    it('gives the tags and memos changed the delete\'s own time, as the project is given', () => {
      const state = {...getState(), project: {...getState().project, reports: [{id: 'r1', spots: [spotId]}]}};
      const action = deletedSpot(spotId);
      const {project} = deleteSpots(state, action);
      expect(project.tags[0].modified_timestamp).toBe(action.meta.timestamp);
      expect(project.reports[0].modified_timestamp).toBe(action.meta.timestamp);
      expect(project.modified_timestamp).toBe(action.meta.timestamp);
    });

    // Rewritten, they would re-render whatever shows them for nothing
    it('leaves the tags and memos not holding the Spot as they were', () => {
      const state = {...getState(), project: {...getState().project, reports: [{id: 'r1', spots: [otherSpotId]}]}};
      const {project} = deleteSpots(state, deletedSpot(spotId));
      expect(project.tags[1]).toBe(state.project.tags[1]);
      expect(project.reports).toBe(state.project.reports);
    });

    it('takes the Spot out of the selected tag too, which the tag pages save from', () => {
      const state = {...getState(), selectedTag: getState().project.tags[0]};
      const {selectedTag} = deleteSpots(state, deletedSpot(spotId));
      expect(selectedTag.spots).toEqual([otherSpotId]);
      expect(selectedTag.features).toEqual({[otherSpotId]: ['f2']});
    });

    // Its copy can hold a Spot the project's no longer does, and the next save from it would write the Spot back
    it('takes the Spot out of the selected tag even when the project\'s copy does not hold it', () => {
      const state = {...getState(), selectedTag: {id: 't2', name: 'Tag 2', spots: [spotId, otherSpotId]}};
      const {selectedTag} = deleteSpots(state, deletedSpot(spotId));
      expect(selectedTag.spots).toEqual([otherSpotId]);
    });

    // Adding a tag selects it, with no id, before it is saved, and it must not be lost to a Spot deleted meanwhile
    it('leaves a new tag being added alone', () => {
      const newTag = {type: 'concept'};
      expect(deleteSpots({...getState(), selectedTag: newTag}, deletedSpot(spotId)).selectedTag).toBe(newTag);
    });

    it('takes the Spot out of the tag features either way', () => {
      const {project} = deleteSpots(getState(), deletedSpot(spotId.toString()));
      expect(project.tags[0].features).toEqual({[otherSpotId]: ['f2']});
    });

    it('drops spots entirely when the Spot was the only one, string id or not', () => {
      const state = {
        datasets: {},
        project: {modified_timestamp: 1, tags: [{id: 't1', name: 'Tag 1', spots: [spotId]}]},
        selectedTag: {},
      };
      const {project} = deleteSpots(state, deletedSpot(spotId.toString()));
      expect(project.tags[0].spots).toBeUndefined();
    });

    // As a dataset delete does, with all its Spots in the one action
    it('takes several Spots out of the tags and their features at once', () => {
      const {project} = deleteSpots(getState(), deletedSpots([spotId, otherSpotId.toString()]));
      expect(project.tags[0].spots).toBeUndefined();
      expect(project.tags[0].features).toBeUndefined();
      expect(project.tags[1].spots).toBeUndefined();
    });
  });
});

// Memos used to stamp their edit time as updated_timestamp while the rest of the project called it
// modified_timestamp. Both ways in - the server and a file import through normalizeProject, and the device
// through the store's persist migration - rename it, so no read site has to know the old name.
describe('migrateMemoTimestamps', () => {
  const stamp = 1756000000000;

  it('renames an old memo timestamp and drops the old key', () => {
    const [memo] = migrateMemoTimestamps([{id: 'r1', name: 'Memo', updated_timestamp: stamp}]);
    expect(memo.modified_timestamp).toBe(stamp);
    expect(memo).not.toHaveProperty('updated_timestamp');
  });

  it('leaves a memo that already has the new name alone', () => {
    const [memo] = migrateMemoTimestamps([{id: 'r1', modified_timestamp: stamp, name: 'Memo'}]);
    expect(memo.modified_timestamp).toBe(stamp);
  });

  // Whichever wrote last, the new name wins and the stale one goes rather than both surviving
  it('keeps the new name when a memo somehow carries both', () => {
    const [memo] = migrateMemoTimestamps([{id: 'r1', modified_timestamp: stamp, name: 'Memo', updated_timestamp: 1}]);
    expect(memo.modified_timestamp).toBe(stamp);
    expect(memo).not.toHaveProperty('updated_timestamp');
  });

  it('leaves a memo with no timestamp at all untouched', () => {
    const [memo] = migrateMemoTimestamps([{id: 'r1', name: 'Memo'}]);
    expect(memo).toEqual({id: 'r1', name: 'Memo'});
  });

  it('takes a project with no memos without complaining', () => {
    expect(migrateMemoTimestamps(undefined)).toBeUndefined();
  });
});

// The store's persist migration hands whatever is on the device to this, and a throw there makes redux-persist
// rehydrate the project slice as undefined - so it has to survive every shape, not just the expected one
describe('migrateMemoTimestamps on malformed data', () => {
  it('survives an empty slot in the list', () => {
    expect(() => migrateMemoTimestamps([null, undefined, {id: 'r1'}])).not.toThrow();
  });

  it('leaves an empty slot as it found it', () => {
    expect(migrateMemoTimestamps([null, {id: 'r1', updated_timestamp: 1}])).toEqual(
      [null, {id: 'r1', modified_timestamp: 1}]);
  });

  it('survives a memo whose timestamp is not a number', () => {
    expect(() => migrateMemoTimestamps([{id: 'r1', updated_timestamp: 'not a date'}])).not.toThrow();
  });

  it('takes an empty list', () => {
    expect(migrateMemoTimestamps([])).toEqual([]);
  });
});

describe('movedSpotIdBetweenDatasets', () => {
  it('moves the Spot to the dataset it is given', () => {
    const action = movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 13});
    const {datasets} = projectReducer(getDatasetsState(), action);
    expect(datasets[12].spotIds).toEqual([otherSpotId]);
    expect(datasets[13].spotIds).toEqual([1756000000003, spotId]);
  });

  it('marks both datasets and the project as modified', () => {
    const state = getDatasetsState();
    state.datasets[14] = {id: 14, modified_timestamp: 1, name: 'Dataset 3', spotIds: [otherSpotId]};
    const action = movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 13});
    const {datasets, project} = projectReducer(state, action);
    expect(datasets[12].modified_timestamp).toBeGreaterThan(1);
    expect(datasets[13].modified_timestamp).toBeGreaterThan(1);
    expect(datasets[14].modified_timestamp).toBe(1);
    expect(project.modified_timestamp).toBeGreaterThan(1);
  });

  // Without the id coercion the Spot lands in the new dataset while staying in the old one
  it('moves the Spot when its id is given as a string', () => {
    const action = movedSpotIdBetweenDatasets({spotIds: [spotId.toString()], toDatasetId: 13});
    const {datasets} = projectReducer(getDatasetsState(), action);
    expect(datasets[12].spotIds).toEqual([otherSpotId]);
    expect(datasets[13].spotIds).toEqual([1756000000003, spotId.toString()]);
  });

  // A map edit used to add the Spot to the target dataset too, so picking one of the datasets holding it must leave
  // it in that one alone
  it('leaves a Spot that is in two datasets in only the one it is moved to', () => {
    const state = getDatasetsState();
    state.datasets[13].spotIds.push(spotId);
    const {datasets} = projectReducer(state, movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 12}));
    expect(datasets[12]).toEqual(getDatasetsState().datasets[12]);
    expect(datasets[13].spotIds).toEqual([1756000000003]);
  });

  // A Spot's samples are Spots of their own, so they go along with it, wherever each one was
  it('moves every Spot it is given, from whichever datasets hold them', () => {
    const sampleSpotId = 1756000000004;
    const state = getDatasetsState();
    state.datasets[14] = {id: 14, modified_timestamp: 1, name: 'Dataset 3', spotIds: [sampleSpotId]};
    const action = movedSpotIdBetweenDatasets({spotIds: [spotId, otherSpotId, sampleSpotId], toDatasetId: 13});
    const {datasets} = projectReducer(state, action);
    expect(datasets[12].spotIds).toEqual([]);
    expect(datasets[13].spotIds).toEqual([1756000000003, spotId, otherSpotId, sampleSpotId]);
    expect(datasets[14].spotIds).toEqual([]);
  });

  // Given in an order other than the dataset's, which must not reorder it
  it('leaves a dataset alone when the Spots are already in it', () => {
    const action = movedSpotIdBetweenDatasets({spotIds: [otherSpotId, spotId.toString()], toDatasetId: 12});
    const {datasets} = projectReducer(getDatasetsState(), action);
    expect(datasets[12]).toEqual(getDatasetsState().datasets[12]);
  });

  // A sample can already be in the dataset its parent is moved to
  it('adds only the Spots not already in the dataset, keeping its order', () => {
    const state = getDatasetsState();
    state.datasets[13].spotIds.push(otherSpotId);
    const action = movedSpotIdBetweenDatasets({spotIds: [spotId, otherSpotId], toDatasetId: 13});
    const {datasets} = projectReducer(state, action);
    expect(datasets[12].spotIds).toEqual([]);
    expect(datasets[13].spotIds).toEqual([1756000000003, otherSpotId, spotId]);
  });

  // Whatever the caller asks for, nothing in a read only dataset changes - not even its timestamp
  it('moves nothing into a read only dataset', () => {
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [13]};
    const {datasets} = projectReducer(state, movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 13}));
    expect(datasets).toEqual(getDatasetsState().datasets);
  });

  // A sample already split off into a read only dataset can't move, and moving its parent alone would split them
  // further, so the parent stays too
  it('moves nothing when one of the Spots is in a read only dataset', () => {
    const sampleSpotId = 1756000000004;
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [14]};
    state.datasets[14] = {id: 14, modified_timestamp: 1, name: 'Dataset 3', spotIds: [sampleSpotId]};
    const action = movedSpotIdBetweenDatasets({spotIds: [spotId, sampleSpotId], toDatasetId: 13});
    const {datasets} = projectReducer(state, action);
    expect(datasets).toEqual(state.datasets);
  });

  // A Spot left in two datasets by the old map-edit bug can't be taken out of one that is read only
  it('leaves a Spot alone when a read only dataset also holds it', () => {
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [13]};
    state.datasets[13].spotIds.push(spotId);
    const {datasets} = projectReducer(state, movedSpotIdBetweenDatasets({spotIds: [spotId], toDatasetId: 12}));
    expect(datasets[13].spotIds).toEqual([1756000000003, spotId]);
    expect(datasets[13].modified_timestamp).toBe(1);
  });
});

describe('project settings', () => {
  // The setting is kept on the project and sent to the server, so changing it is a change to the project
  it('marks the project as modified when continuous tagging is switched', () => {
    const {project} = projectReducer({project: {modified_timestamp: 1}}, setUseContinuousTagging(true));
    expect(project.useContinuousTagging).toBe(true);
    expect(project.modified_timestamp).toBeGreaterThan(1);
  });

  // Only says where the tag being made goes, so opening the tag pages must not mark the project for save or sync
  it('leaves the project as it was when a tag is set to go on the selected Spot', () => {
    const {project} = projectReducer({project: {modified_timestamp: 1}}, addedTagToSelectedSpot(true));
    expect(project.modified_timestamp).toBe(1);
  });
});

// New Spots go into the target, so a read only dataset is never it
describe('target and read only datasets', () => {
  it('sets a writable dataset as the target', () => {
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [13]};
    expect(projectReducer(state, setTargetDataset(12)).targetDatasetId).toBe(12);
  });

  it('leaves no target when asked for a read only dataset, known by its id as a string', () => {
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [13], targetDatasetId: 12};
    expect(projectReducer(state, setTargetDataset('13')).targetDatasetId).toBeUndefined();
  });

  it('won\'t make the target read only', () => {
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [], targetDatasetId: 12};
    expect(projectReducer(state, setReadOnlyDatasetsIds(12)).readOnlyDatasetsIds).toEqual([]);
  });

  it('makes a dataset that isn\'t the target read only, and writable again', () => {
    const state = {...getDatasetsState(), readOnlyDatasetsIds: [], targetDatasetId: 12};
    const readOnlyState = projectReducer(state, setReadOnlyDatasetsIds(13));
    expect(readOnlyState.readOnlyDatasetsIds).toEqual([13]);
    expect(projectReducer(readOnlyState, setReadOnlyDatasetsIds(13)).readOnlyDatasetsIds).toEqual([]);
  });
});

// Measurement templates are stored as three flat keys while every other kind is stored as one bucket, so the
// reducers write through templates.helpers rather than indexing `templates` themselves. These pin the shape
// that reaches the server: a project is shared with collaborators who may be on an older build, so a reducer
// quietly writing the other shape would look fine here and only show up as missing templates over there.
describe('template reducers', () => {
  const planar = {id: 'a', name: 'Bedding', values: {type: 'planar_orientation'}};
  const linear = {id: 'b', name: 'Lineation', values: {type: 'linear_orientation'}};
  const note = {id: 'c', name: 'Daily', values: {note: 'Sunny'}};

  const getState = (templates = {}) => ({project: {modified_timestamp: 1, templates: templates}});

  const applyActions = (state, actions) => actions.reduce((acc, action) => projectReducer(acc, action), state);

  describe('a measurement key, stored as flat siblings', () => {
    it('writes the list, the active list and the in-use flag to their own keys', () => {
      const {project} = applyActions(getState(), [
        addedTemplates({key: MEASUREMENT_TEMPLATE_KEY, templates: [planar, linear]}),
        setActiveTemplates({key: MEASUREMENT_TEMPLATE_KEY, templates: [planar]}),
        setUseTemplate({key: MEASUREMENT_TEMPLATE_KEY, bool: true}),
      ]);
      expect(project.templates).toEqual({
        measurementTemplates: [planar, linear],
        activeMeasurementTemplates: [planar],
        useMeasurementTemplates: true,
      });
    });

    // Emptying these rather than deleting them is the one deliberate change of the accessor pass: the flat
    // measurement keys used to be deleted here while every other key kept an empty active list and a false
    // flag. No reader can tell the two apart - all of them default an absent value - so they now match.
    it('drops a deleted template from both lists and switches templates off with the last active one', () => {
      const state = getState({
        measurementTemplates: [planar, linear],
        activeMeasurementTemplates: [planar],
        useMeasurementTemplates: true,
      });
      const {project} = projectReducer(state, deletedTemplate({key: MEASUREMENT_TEMPLATE_KEY, template: planar}));
      expect(project.templates).toEqual({
        measurementTemplates: [linear],
        activeMeasurementTemplates: [],
        useMeasurementTemplates: false,
      });
    });

    it('keeps the other active templates, and templates on, when one of several is deleted', () => {
      const state = getState({
        measurementTemplates: [planar, linear],
        activeMeasurementTemplates: [planar, linear],
        useMeasurementTemplates: true,
      });
      const {project} = projectReducer(state, deletedTemplate({key: MEASUREMENT_TEMPLATE_KEY, template: planar}));
      expect(project.templates).toEqual({
        measurementTemplates: [linear],
        activeMeasurementTemplates: [linear],
        useMeasurementTemplates: true,
      });
    });

    it('takes the active list and the in-use flag with the last template', () => {
      const state = getState({
        measurementTemplates: [planar],
        activeMeasurementTemplates: [planar],
        useMeasurementTemplates: true,
      });
      const {project} = projectReducer(state, deletedTemplate({key: MEASUREMENT_TEMPLATE_KEY, template: planar}));
      expect(project.templates).toEqual({});
    });
  });

  describe('every other key, stored as one bucket', () => {
    it('writes the list, the active list and the in-use flag into a bucket it creates', () => {
      const {project} = applyActions(getState(), [
        addedTemplates({key: 'notes', templates: [note]}),
        setActiveTemplates({key: 'notes', templates: [note]}),
        setUseTemplate({key: 'notes', bool: true}),
      ]);
      expect(project.templates).toEqual({notes: {templates: [note], active: [note], isInUse: true}});
    });

    it('leaves the other keys alone', () => {
      const state = getState({measurementTemplates: [planar]});
      const {project} = projectReducer(state, addedTemplates({key: 'notes', templates: [note]}));
      expect(project.templates).toEqual({measurementTemplates: [planar], notes: {templates: [note]}});
    });

    it('takes the whole bucket with the last template', () => {
      const state = getState({notes: {templates: [note], active: [note], isInUse: true}});
      const {project} = projectReducer(state, deletedTemplate({key: 'notes', template: note}));
      expect(project.templates).toEqual({});
    });
  });

  // deletedTemplate was the one template reducer that did not do this, so a deletion could sit unsynced
  it('marks the project as modified on a delete, like the other template reducers do', () => {
    const state = getState({notes: {templates: [note], active: [note], isInUse: true}});
    const {project} = projectReducer(state, deletedTemplate({key: 'notes', template: note}));
    expect(project.modified_timestamp).toBeGreaterThan(1);
  });
});

describe('updatedProject', () => {
  it('replaces the selected tag with its copy in the new tag list', () => {
    const state = {project: {tags: [{id: 't1', name: 'Old'}]}, selectedTag: {id: 't1', name: 'Old'}};
    const {selectedTag} = projectReducer(state, updatedProject({field: 'tags', value: [{id: 't1', name: 'New'}]}));
    expect(selectedTag).toEqual({id: 't1', name: 'New'});
  });

  // The tag detail panel reads selectedTag.type, so it has to be left an object
  it('clears the selected tag when the new tag list no longer has it', () => {
    const state = {project: {tags: [{id: 't1'}]}, selectedTag: {id: 't1'}};
    const {selectedTag} = projectReducer(state, updatedProject({field: 'tags', value: [{id: 't2'}]}));
    expect(selectedTag).toEqual({});
  });
});

describe('updatedProjectPreference', () => {
  const getState = () => ({
    project: {
      modified_timestamp: 1,
      preferences: {spot_prefix: 'Spot ', starting_number_for_spot: 7, warn_on_dupe_spot_name: true},
    },
  });

  it('sets the preference it is given', () => {
    const {project} = projectReducer(getState(), updatedProjectPreference({key: 'starting_number_for_spot', value: 8}));
    expect(project.preferences.starting_number_for_spot).toBe(8);
  });

  // The point of having this alongside updatedProject, which replaces the whole preferences object
  it('leaves every other preference as it was', () => {
    const {project} = projectReducer(getState(), updatedProjectPreference({key: 'starting_number_for_spot', value: 8}));
    expect(project.preferences.spot_prefix).toBe('Spot ');
    expect(project.preferences.warn_on_dupe_spot_name).toBe(true);
  });

  // discardSpot hands back a Spot number that was unset before the Spot took it
  it('takes undefined as a value, so an unset preference can be restored to unset', () => {
    const state = projectReducer(getState(), updatedProjectPreference({key: 'starting_number_for_spot', value: 8}));
    const {project} = projectReducer(state, updatedProjectPreference({key: 'starting_number_for_spot'}));
    expect(project.preferences.starting_number_for_spot).toBeUndefined();
    expect(project.preferences.spot_prefix).toBe('Spot ');
  });

  it('adds preferences to a project that has none', () => {
    const {project} = projectReducer({project: {modified_timestamp: 1}}, updatedProjectPreference({key: 'a', value: 1}));
    expect(project.preferences).toEqual({a: 1});
  });

  it('marks the project as modified', () => {
    const {project} = projectReducer(getState(), updatedProjectPreference({key: 'starting_number_for_spot', value: 8}));
    expect(project.modified_timestamp).toBeGreaterThan(1);
  });
});
