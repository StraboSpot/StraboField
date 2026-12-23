import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useSpotConflicts from './useSpotConflicts';
import {makeServerCopies} from '../../../../jest/serverCopies';
import propagateModifiedTimestamps from '../../../store/propagateModifiedTimestamps';
import connectionsReducer, {updatedImageFileVersions} from '../../connections/connections.slice';
import spotReducer, {addedSpotsFromServer} from '../../spots/spots.slice';
import projectReducer, {mergedDatasetFromServer} from '../projects.slice';

let mockStore;

jest.mock('../../../store/ConfigureStore', () => ({store: {getState: () => mockStore.getState()}}));

const makeSpot = (id, timestamp, notes) => ({
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {id: id, modified_timestamp: timestamp, name: 'Spot ' + id, notes: notes},
  type: 'Feature',
});

// Spot 1 was edited here (5) and on the server (9); Spot 2 was deleted here and edited on the server; Spot 3 was
// edited here and deleted on the server. All three were last synced at 1.
const CONFLICTS = {
  editedBoth: {datasetId: 12, serverSpot: makeSpot(1, 9, 'There'), spotId: 1},
  deletedHere: {datasetId: 12, serverSpot: makeSpot(2, 9, 'There'), spotId: 2},
  deletedThere: {datasetId: 12, serverSpot: null, spotId: 3},
};

const renderHook = () => {
  mockStore = configureStore({
    preloadedState: {
      connections: {...connectionsReducer(undefined, {type: 'init'}), conflictedSpots: Object.values(CONFLICTS)},
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        datasets: {12: {id: 12, modified_timestamp: 5, name: 'Dataset', spotIds: [3, 1, 4]}},
        deletedSpotsToUpload: [{datasetId: 12, spotId: 2}],
        expectedServerCopies: makeServerCopies({1: 1, 2: 1, 3: 1}),
        project: {id: 1, modified_timestamp: 5},
      },
      spot: {
        ...spotReducer(undefined, {type: 'init'}),
        spots: {1: makeSpot(1, 5, 'Here'), 3: makeSpot(3, 5, 'Here'), 4: makeSpot(4, 1)},
      },
    },
    reducer: propagateModifiedTimestamps(
      combineReducers({connections: connectionsReducer, project: projectReducer, spot: spotReducer})),
  });
  let hookApi;
  const Probe = () => {
    hookApi = useSpotConflicts();
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={mockStore}><Probe/></Provider>);
  });
  return hookApi;
};

const choose = (choice, conflicts) => ReactTestRenderer.act(() => {
  choice(conflicts);
});

const getState = () => mockStore.getState();

describe('keeping this device\'s copy', () => {
  // Stamped later than the server's copy, as the server only takes a newer one
  it('records the Spot as changed since the server\'s copy and stamps it now', () => {
    const {keepDeviceSpots} = renderHook();
    choose(keepDeviceSpots, [CONFLICTS.editedBoth]);
    expect(getState().project.expectedServerCopies.spots[1].modified_timestamp).toBe(9);
    expect(getState().spot.spots[1].properties.notes).toBe('Here');
    expect(getState().spot.spots[1].properties.modified_timestamp).toBeGreaterThan(9);
    expect(getState().project.datasets[12].modified_timestamp).toBeGreaterThan(5);
    expect(getState().connections.conflictedSpots.map(({spotId}) => spotId)).toEqual([2, 3]);
  });

  // With no copy to stamp, the dataset is, or the delete would wait for its next change
  it('keeps a Spot deleted here deleted, with its delete still to go up', () => {
    const {keepDeviceSpots} = renderHook();
    choose(keepDeviceSpots, [CONFLICTS.deletedHere]);
    expect(getState().project.expectedServerCopies.spots[2].modified_timestamp).toBe(9);
    expect(getState().project.deletedSpotsToUpload).toEqual([{datasetId: 12, spotId: 2}]);
    expect(getState().project.datasets[12].modified_timestamp).toBeGreaterThan(5);
  });

  it('records a Spot deleted on the server as new to it, to go up again', () => {
    const {keepDeviceSpots} = renderHook();
    choose(keepDeviceSpots, [CONFLICTS.deletedThere]);
    expect(getState().project.expectedServerCopies.spots[3].modified_timestamp).toBeNull();
    expect(getState().project.datasets[12].spotIds).toEqual([3, 1, 4]);
  });
});

describe('keeping the server\'s copy', () => {
  it('takes the server\'s copy in place of this device\'s, keeping its place in the dataset', () => {
    const {keepServerSpots} = renderHook();
    choose(keepServerSpots, [CONFLICTS.editedBoth]);
    expect(getState().spot.spots[1]).toEqual(CONFLICTS.editedBoth.serverSpot);
    expect(getState().project.datasets[12].spotIds).toEqual([3, 1, 4]);
    expect(getState().project.expectedServerCopies.spots[1]).toBeUndefined();
  });

  it('puts back a Spot deleted here, and drops its delete', () => {
    const {keepServerSpots} = renderHook();
    choose(keepServerSpots, [CONFLICTS.deletedHere]);
    expect(getState().spot.spots[2]).toEqual(CONFLICTS.deletedHere.serverSpot);
    expect(getState().project.datasets[12].spotIds).toEqual([3, 1, 4, 2]);
    expect(getState().project.deletedSpotsToUpload).toEqual([]);
  });

  it('takes a Spot deleted on the server out of its dataset here too', () => {
    const {keepServerSpots} = renderHook();
    choose(keepServerSpots, [CONFLICTS.deletedThere]);
    expect(getState().project.datasets[12].spotIds).toEqual([1, 4]);
    expect(getState().project.expectedServerCopies.spots[3]).toBeUndefined();
  });

  it('chooses for several Spots at once', () => {
    const {keepServerSpots} = renderHook();
    choose(keepServerSpots, Object.values(CONFLICTS));
    expect(getState().connections.conflictedSpots).toEqual([]);
    expect(getState().project.datasets[12].spotIds).toEqual([1, 4, 2]);
  });
});

// Spot 1's image was redrawn here (300) and on the server (200), and its file here was not uploaded
describe('the image of a Spot changed on both sides', () => {
  const withImage = (spot, modifiedTimestamp) => (
    {...spot, properties: {...spot.properties, images: [{id: 50, modified_timestamp: modifiedTimestamp}]}});
  const conflict = {...CONFLICTS.editedBoth, serverSpot: withImage(CONFLICTS.editedBoth.serverSpot, '200')};

  const renderHookWithImage = () => {
    const hookApi = renderHook();
    mockStore.dispatch(addedSpotsFromServer([withImage(getState().spot.spots[1], 300)]));
    mockStore.dispatch(updatedImageFileVersions({50: 300}));
    return hookApi;
  };

  // Thrown away, so it is not uploaded and the server's file comes down in its place
  it('throws away the file here when the server\'s copy is kept', () => {
    const {keepServerSpots} = renderHookWithImage();
    choose(keepServerSpots, [conflict]);
    expect(getState().connections.imageFileVersions[50]).toBe(0);
  });

  // The server takes whatever file it is sent last, so the one here goes up as the newest
  it('makes the file here the newest when this device\'s copy is kept', () => {
    const {keepDeviceSpots} = renderHookWithImage();
    choose(keepDeviceSpots, [conflict]);
    expect(getState().connections.imageFileVersions[50]).toBeGreaterThan(300);
  });
});

// Spot 1 as the server had it is known, so only what both sides changed is chosen between: its notes, and image 50.
// Image 51 was added here, and on the server image 52 was added and image 53 redrawn.
describe('a Spot that can be merged', () => {
  const withImages = (spot, images) => ({...spot, properties: {...spot.properties, images: images}});
  const serverSpot = withImages(makeSpot(1, 9, 'There'),
    [{id: 50, title: 'There'}, {id: 53, modified_timestamp: 200}, {id: 52}]);
  const conflict = {datasetId: 12, serverSpot: serverSpot, spotId: 1};

  const renderHookWithBase = () => {
    const hookApi = renderHook();
    const {project} = getState();
    const baseSpot = withImages(makeSpot(1, 1, 'Before'), [{id: 50, title: 'Before'}, {id: 53, modified_timestamp: 100}]);
    mockStore.dispatch(addedSpotsFromServer([withImages(getState().spot.spots[1],
      [{id: 50, title: 'Here'}, {id: 53, modified_timestamp: 100}, {id: 51}])]));
    mockStore.dispatch(mergedDatasetFromServer(
      {...project.datasets[12], changedSpots: [{serverSpot: baseSpot, spotId: 1}]}));
    mockStore.dispatch(updatedImageFileVersions({53: 100}));
    return hookApi;
  };

  // The server turns down an older Spot or dataset, so either would keep the choice from ever going up
  it.each(['keepDeviceSpots', 'keepServerSpots'])(
    'is stamped later than the server\'s copy by %s with this device\'s clock behind', (choiceName) => {
      const hookApi = renderHookWithBase();
      const future = Date.now() + 1000000;
      const {project} = getState();
      mockStore.dispatch(mergedDatasetFromServer({...project.datasets[12], modified_timestamp: future + 50}));
      choose(hookApi[choiceName], [{...conflict,
        serverSpot: {...serverSpot, properties: {...serverSpot.properties, modified_timestamp: future}}}]);
      expect(getState().spot.spots[1].properties.modified_timestamp).toBe(future + 1);
      expect(getState().project.datasets[12].modified_timestamp).toBe(future + 51);
    });

  it('takes the copy chosen for each feature, with the file of an image following its choice', () => {
    const {keepChosenFeatures} = renderHookWithBase();
    ReactTestRenderer.act(() => {
      mockStore.dispatch(updatedImageFileVersions({50: 300}));
      keepChosenFeatures(conflict, {'images/50': 'server', 'notes': 'device'});
    });
    const {connections, project, spot} = getState();
    const {images, notes} = spot.spots[1].properties;
    expect(notes).toBe('Here');
    expect(images).toEqual([{id: 50, title: 'There'}, {id: 53, modified_timestamp: 200}, {id: 51}, {id: 52}]);
    expect(connections.imageFileVersions).toMatchObject({50: 0, 53: 100});
    expect(project.expectedServerCopies.spots[1].modified_timestamp).toBe(9);
    expect(connections.conflictedSpots.map(({spotId}) => spotId)).toEqual([2, 3]);
  });

  it.each([
    ['this device\'s', 'keepDeviceSpots', 'Here'], ['the server\'s', 'keepServerSpots', 'There'],
  ])('takes %s copy of what both changed, and every other change from both', (_, choiceName, value) => {
    choose(renderHookWithBase()[choiceName], [conflict]);
    const {connections, project, spot} = getState();
    const {images, modified_timestamp, notes} = spot.spots[1].properties;
    expect(notes).toBe(value);
    expect(images).toEqual([{id: 50, title: value}, {id: 53, modified_timestamp: 200}, {id: 51}, {id: 52}]);
    // Still to go up, over the server's copy
    expect(modified_timestamp).toBeGreaterThan(9);
    expect(project.expectedServerCopies.spots[1].modified_timestamp).toBe(9);
    expect(project.expectedServerCopies.spots[1].spot).toEqual(serverSpot);
    expect(project.datasets[12].modified_timestamp).toBeGreaterThan(5);
    expect(connections.conflictedSpots.map(({spotId}) => spotId)).toEqual([2, 3]);
    // Redrawn only on the server, so its file here is left behind the server's, neither sent nor thrown away
    expect(connections.imageFileVersions[53]).toBe(100);
  });
});
