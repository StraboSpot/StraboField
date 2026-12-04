import spotReducer, {
  deletedSpot,
  deletedSpots,
  deselectedAttributes,
  editedOrCreatedSpots,
  restoredIntervalDragSnapshot,
  setSelectedAttributes,
  setSelectedSpot,
} from './spots.slice';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';
import {PAGE_KEYS} from '../page/pageKeys.constants';

describe('editedOrCreatedSpots', () => {
  const spot = {properties: {id: 1756000000001, name: 'Spot 1', orientation_data: [{id: 'm1', strike: 45}]}};
  const spotEdited = {
    properties: {...spot.properties, orientation_data: [{id: 'm1', dip_direction: 135, strike: 45}]},
  };

  it('saves the edited Spot', () => {
    const state = {selectedSpot: {}, spots: {[spot.properties.id]: spot}};
    const {spots} = spotReducer(state, editedOrCreatedSpots([spotEdited]));
    expect(spots[spot.properties.id].properties.orientation_data[0].dip_direction).toBe(135);
  });

  it('refreshes the selected Spot, which is what an open Notebook page renders', () => {
    const state = {selectedSpot: spot, spots: {[spot.properties.id]: spot}};
    const {selectedSpot} = spotReducer(state, editedOrCreatedSpots([spotEdited]));
    expect(selectedSpot.properties.orientation_data[0].dip_direction).toBe(135);
  });

  it('leaves a selected Spot that was not edited alone', () => {
    const otherSpot = {properties: {id: 1756000000002, name: 'Spot 2'}};
    const state = {selectedSpot: otherSpot, spots: {[otherSpot.properties.id]: otherSpot}};
    const {selectedSpot} = spotReducer(state, editedOrCreatedSpots([spotEdited]));
    expect(selectedSpot).toEqual(otherSpot);
  });
});

// The project slice matches a deleted Spot's id as a string, so recent views must too, or they keep a Spot that is gone
describe('recent views of a deleted Spot', () => {
  const spotId = 1756000000001;
  const otherSpotId = 1756000000002;
  const getState = () => ({
    recentViews: [spotId, otherSpotId],
    selectedSpot: {},
    spots: {[spotId]: {properties: {id: spotId}}, [otherSpotId]: {properties: {id: otherSpotId}}},
  });

  it('drops the Spot deleted by its id as a string', () => {
    expect(spotReducer(getState(), deletedSpot(spotId.toString())).recentViews).toEqual([otherSpotId]);
  });

  it('drops the Spots deleted together by their ids as strings', () => {
    expect(spotReducer(getState(), deletedSpots([spotId.toString()])).recentViews).toEqual([otherSpotId]);
  });
});

// The list keeps the 20 most recent, and used to drop the Spot just viewed rather than the oldest once it was full
describe('recent views on selecting a Spot', () => {
  const getSpot = id => ({properties: {id: id}});
  const fullRecentViews = Array.from({length: 20}, (_, i) => 1756000000100 + i);
  const select = (recentViews, spotId) =>
    spotReducer({recentViews: recentViews}, setSelectedSpot(getSpot(spotId))).recentViews;

  it('puts a newly viewed Spot first and drops the oldest from a full list', () => {
    const recentViews = select(fullRecentViews, 1756000000001);
    expect(recentViews).toHaveLength(20);
    expect(recentViews[0]).toBe(1756000000001);
    expect(recentViews).not.toContain(fullRecentViews[19]);
  });

  it('moves a Spot viewed again to the front of a full list, keeping the rest', () => {
    const recentViews = select(fullRecentViews, fullRecentViews[5]);
    expect(recentViews).toEqual([fullRecentViews[5], ...fullRecentViews.filter((_, i) => i !== 5)]);
  });

  // The old limit let the list reach 21, after which every view was dropped as soon as it was recorded
  it('records the Spot viewed when the saved list is past the limit, trimming it', () => {
    const recentViews = select([...fullRecentViews, 1756000000200], 1756000000001);
    expect(recentViews).toHaveLength(20);
    expect(recentViews[0]).toBe(1756000000001);
  });
});

describe('restoredIntervalDragSnapshot', () => {
  const spot = {properties: {id: 1756000000001, interval_thickness: 10, name: 'Spot 1'}};
  const spotDragged = {properties: {...spot.properties, interval_thickness: 25}};

  it('puts the Spot back as it was before the drag', () => {
    const state = {selectedSpot: {}, spots: {[spot.properties.id]: spotDragged}};
    const {spots} = spotReducer(state, restoredIntervalDragSnapshot([spot]));
    expect(spots[spot.properties.id].properties.interval_thickness).toBe(10);
  });

  // Web cancels a drag with this alone, so nothing else is left to refresh an open Notebook page
  it('refreshes the selected Spot, which is what an open Notebook page renders', () => {
    const state = {selectedSpot: spotDragged, spots: {[spot.properties.id]: spotDragged}};
    const {selectedSpot} = spotReducer(state, restoredIntervalDragSnapshot([spot]));
    expect(selectedSpot.properties.interval_thickness).toBe(10);
  });

  it('leaves a selected Spot outside the strat section alone', () => {
    const otherSpot = {properties: {id: 1756000000002, name: 'Spot 2'}};
    const state = {selectedSpot: otherSpot, spots: {[otherSpot.properties.id]: otherSpot}};
    const {selectedSpot} = spotReducer(state, restoredIntervalDragSnapshot([spot]));
    expect(selectedSpot).toEqual(otherSpot);
  });
});

// The notebook swaps one page component for another, so a page mounts reading whatever is in the store and used
// to open a detail view over a record belonging to the page just left - which then saved that record's fields
// into this page's data, since a save only strips the fields its own survey declares.
describe('selectedAttributes on changing the notebook page', () => {
  const measurement = {id: 'm1', label: 'Planar Feature - BEDDING', strike: 45};

  it('drops the features selected on the page being left', () => {
    const state = {selectedAttributes: [measurement]};
    const {selectedAttributes} = spotReducer(state, setNotebookPageVisible(PAGE_KEYS.DIAGENESIS));
    expect(selectedAttributes).toEqual([]);
  });

  // Opening a feature from another page's list sets the page first and the feature second, so the clear lands
  // before the selection rather than wiping it
  it('keeps a feature selected after the page it belongs to is opened', () => {
    let state = {selectedAttributes: [{id: 'old'}]};
    state = spotReducer(state, setNotebookPageVisible(PAGE_KEYS.MEASUREMENTS));
    state = spotReducer(state, setSelectedAttributes([measurement]));
    expect(state.selectedAttributes).toEqual([measurement]);
  });
});

// A page that closes drops its own selection, but never one the page replacing it has already made
describe('deselectedAttributes', () => {
  const fabric = {id: 'f1', type: 'fault_rock'};
  const mineral = {id: 'mn1'};

  it('drops the selection while it is still the one given', () => {
    const state = spotReducer({selectedAttributes: []}, setSelectedAttributes([fabric]));
    expect(spotReducer(state, deselectedAttributes(state.selectedAttributes)).selectedAttributes).toEqual([]);
  });

  it('leaves a selection made since alone', () => {
    const left = spotReducer({selectedAttributes: []}, setSelectedAttributes([fabric]));
    const state = spotReducer(left, setSelectedAttributes([mineral]));
    expect(spotReducer(state, deselectedAttributes(left.selectedAttributes)).selectedAttributes).toEqual([mineral]);
  });

  // A sed rock's link hands the Lithologies page the very lithology the sed rock page has open
  it('leaves a selection made since alone, even of the same feature', () => {
    const left = spotReducer({selectedAttributes: []}, setSelectedAttributes([fabric]));
    const state = spotReducer(left, setSelectedAttributes([fabric]));
    expect(spotReducer(state, deselectedAttributes(left.selectedAttributes)).selectedAttributes).toEqual([fabric]);
  });
});
