import {createSlice, current, original} from '@reduxjs/toolkit';

import {getUniqueTitle, isEmpty, isSameId} from '../../shared/helpers';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';

const MAX_RECENT_VIEWS = 20;

// The placeholder editedSpotImages gives an image that arrives with no title of its own
const UNTITLED_TITLE = /^Untitled \d+$/;

// A change to a Spot carries the time it was made, so the Spot, the dataset holding it and the project are all
// given the same one (see propagateModifiedTimestamps). An interval drag turns shouldPropagateTimestamps off, so its
// Spots move without updating their dataset or the project until the reorder is saved. One to go up over the server's
// copy is given its timestamp to be later than (laterThan), as this device's clock can be behind.
const withModifiedTimestamp = reducer => ({
  prepare: (payload, {laterThan = 0, shouldPropagateTimestamps = true} = {}) => ({
    meta: {shouldPropagateTimestamps: shouldPropagateTimestamps, timestamp: Math.max(Date.now(), laterThan + 1)},
    payload: payload,
  }),
  reducer: reducer,
});

const initialSpotState = {
  intersectedSpotsForTagging: [],
  recentViews: [],
  selectedAttributes: [],
  selectedSpot: {},
  spots: {},
};

// Every action type of the slice starts with it
export const SPOT_SLICE_NAME = 'spot';

const spotSlice = createSlice({
  name: SPOT_SLICE_NAME,
  initialState: initialSpotState,
  reducers: {
    addedSpotsFromDevice(state, action) {
      state.spots = action.payload;
    },
    addedSpotsFromServer(state, action) {
      // Merge each downloaded spot in by id, overwriting the local copy.
      action.payload.forEach((spot) => {
        state.spots[spot.properties.id] = spot;
      });
      // If the currently selected spot was among those refreshed (e.g. keeping the server copy on a
      // conflict), update it too so the open view shows the new server data instead of the stale copy.
      if (!isEmpty(state.selectedSpot)) {
        const refreshedSpot = action.payload.find(
          spot => spot.properties.id === state.selectedSpot.properties.id,
        );
        if (refreshedSpot) state.selectedSpot = refreshedSpot;
      }
    },
    clearedSelectedSpots(state) {
      state.selectedSpot = {};
    },
    clearedSpots(state) {
      state.selectedSpot = {};
      state.spots = {};
      state.recentViews = [];
    },
    deletedSpot: withModifiedTimestamp((state, action) => {
      const {[action.payload]: deletedSpot, ...remainingSpots} = state.spots;
      console.log('DELETED Spot:', action.payload, deletedSpot);
      console.log('Remaining Spots:', remainingSpots);
      state.selectedSpot = {};
      state.spots = remainingSpots;
      state.recentViews = state.recentViews.filter(id => !isSameId(id, action.payload));
    }),
    deletedSpots: withModifiedTimestamp((state, action) => {
      const spotIds = action.payload;     // ids of spots to delete
      const spotIdsStrings = spotIds.map(spotId => spotId.toString());
      const remainingSpotsObj = Object.entries(state.spots).reduce((acc, [key, val]) => {
        return spotIdsStrings.includes(key) ? acc : {...acc, [key]: val};
      }, {});
      state.selectedSpot = {};
      state.spots = remainingSpotsObj;
      state.recentViews = state.recentViews.filter(id => !spotIdsStrings.includes(String(id)));
    }),
    // Drops the selection only if it is still the one given, not one the next page has made since - even of the same
    // feature. original(state), because the draft hands back a stand-in that never matches the dispatched array.
    deselectedAttributes(state, action) {
      if (original(state).selectedAttributes === action.payload) state.selectedAttributes = [];
    },
    editedOrCreatedSpot: withModifiedTimestamp((state, action) => {
      const modifiedSpot = {
        ...action.payload,
        properties: {...action.payload.properties, modified_timestamp: action.meta.timestamp},
      };
      state.spots = {...state.spots, [modifiedSpot.properties.id]: modifiedSpot};
      console.log('UPDATED Spot:', modifiedSpot, 'in Existing Spots:', state.spots);
      if (isEmpty(state.selectedSpot)) {
        state.selectedSpot = modifiedSpot;
        console.log('ADDED NEW Selected Spot:', state.selectedSpot);
      }
      else if (state.selectedSpot.properties.id === modifiedSpot.properties.id) {
        state.selectedSpot = modifiedSpot;
        console.log('UPDATED Selected Spot:', state.selectedSpot);
      }
    }),
    editedOrCreatedSpots: withModifiedTimestamp((state, action) => {
      const spotsWithTimestamp = action.payload.map(s => (
        {...s, properties: {...s.properties, modified_timestamp: action.meta.timestamp}}
      ));
      const spotsEdited = Object.assign({}, ...spotsWithTimestamp.map(spot => ({[spot.properties.id]: spot})));
      state.spots = {...state.spots, ...spotsEdited};
      console.log('UPDATED Spots:', state.spots, 'in Existing Spots:', current(state));
      // Only the Spots just edited are keyed here, so finding the selected Spot among them is what says to refresh
      // it, and the lookup coerces its number id to the string it is keyed under
      const selectedSpotUpdated = spotsEdited[state.selectedSpot?.properties?.id];
      if (selectedSpotUpdated) {
        state.selectedSpot = selectedSpotUpdated;
        console.log('UPDATED Selected Spot:', state.selectedSpot);
      }
    }),
    editedSpotImage: withModifiedTimestamp((state, action) => {
      const foundSpot = Object.values(state.spots).find((spot) => {
        return spot.properties.images && spot.properties.images.find(image => image.id === action.payload.id);
      });
      if (foundSpot) {
        // Replaced where it sits: the Spot was found by holding this image, so it is always there to replace
        const i = foundSpot.properties.images.findIndex(image => image.id === action.payload.id);
        foundSpot.properties.images.splice(i, 1, action.payload);
        // The Spot holding the image is the one changed, whichever Spot is selected
        foundSpot.properties.modified_timestamp = action.meta.timestamp;
        const selectedSpotCopy = isEmpty(state.selectedSpot)
        || state.selectedSpot.properties.id === foundSpot.properties.id ? foundSpot : state.selectedSpot;
        console.log('Edit Image for selectedSpot', selectedSpotCopy);
        state.selectedSpot = selectedSpotCopy;
        state.spots = {...state.spots, [foundSpot.properties.id]: foundSpot};
      }
    }),
    editedSpotImages: withModifiedTimestamp((state, action) => {
      // An image saved again under an id the Spot already has replaces the one there rather than joining it.
      // Two of an id is a duplicate the server refuses the whole Spot for, leaving it unable to save at all.
      const updatedIds = action.payload.map(image => image.id);
      let tempImages = (state.selectedSpot.properties.images || []).filter(
        image => !updatedIds.includes(image.id));
      // Updated as titles are assigned, so images added together cannot collide either
      const takenTitles = tempImages.map(image => image.title).filter(title => !isEmpty(title));
      const updatedSpotObj = action.payload.map((image) => {
        // A copy of an untitled image falls through to the backfill instead of inheriting the
        // placeholder it was copied from as "Untitled 1 (2)"
        const isPlaceholder = !isEmpty(image.title) && UNTITLED_TITLE.test(image.title);
        const title = isEmpty(image.title) || isPlaceholder ? undefined
          : getUniqueTitle(image.title, takenTitles);
        if (!isEmpty(title)) takenTitles.push(title);
        return {
          id: image.id,
          height: image.height,
          width: image.width,
          image_type: image.image_type,
          ...(!isEmpty(title) && {title: title}),
          ...(!isEmpty(image.view_angle_plunge) && {view_angle_plunge: image.view_angle_plunge}),
          ...(!isEmpty(image.view_azimuth_trend) && {view_azimuth_trend: image.view_azimuth_trend}),
        };
      });
      tempImages = [...tempImages, ...updatedSpotObj];
      // Lowest free slot rather than the array index, so an image deliberately titled "Untitled 2"
      // cannot collide with the backfill
      let untitledNumber = 1;
      const tempImagesWithTitles = tempImages.map((image) => {
        if (!isEmpty(image.title)) return {...image, title: image.title.toString()};
        while (takenTitles.includes('Untitled ' + untitledNumber)) untitledNumber++;
        takenTitles.push('Untitled ' + untitledNumber);
        return {...image, title: 'Untitled ' + untitledNumber};
      });
      state.selectedSpot.properties.images = tempImagesWithTitles;
      state.selectedSpot.properties.modified_timestamp = action.meta.timestamp;
      state.spots = {...state.spots, [state.selectedSpot.properties.id]: state.selectedSpot};
    }),
    editedSpotProperties: withModifiedTimestamp((state, action) => {
      const {field, value, spotId = state.selectedSpot?.properties?.id} = action.payload;
      if (spotId) {
        const spotToEdit = state.spots[spotId];
        // A Spot can be selected before it is saved, e.g. the new half of a line split during map editing
        if (!spotToEdit) return;
        if (isEmpty(value)) delete spotToEdit.properties[field];
        else spotToEdit.properties[field] = value;
        spotToEdit.properties.modified_timestamp = action.meta.timestamp;
        if (field === 'notes') spotToEdit.properties.notesTimestamp = Date();
        if (spotId.toString() === state?.selectedSpot?.properties?.id.toString()) state.selectedSpot = spotToEdit;
        state.spots = {...state.spots, [spotId]: spotToEdit};
      }
      else throw Error('Missing Spot Id');
    }),
    resetSpotState() {
      return initialSpotState;
    },
    restoredIntervalDragSnapshot(state, action) {
      const spotsRestored = Object.assign({}, ...action.payload.map(spot => ({[spot.properties.id]: spot})));
      state.spots = {...state.spots, ...spotsRestored};
      // Only the Spots being restored are keyed here, so finding the selected Spot among them is what says to
      // refresh it, and the lookup coerces its number id to the string it is keyed under
      const selectedSpotRestored = spotsRestored[state.selectedSpot?.properties?.id];
      if (selectedSpotRestored) state.selectedSpot = selectedSpotRestored;
    },
    // Re-add previously deleted Spots (undo delete) by merging them back in without touching other Spots. They keep
    // their own timestamps, but their datasets and the project are updated: the delete may already have been sent.
    restoredSpots: withModifiedTimestamp((state, action) => {
      state.spots = {...state.spots, ...action.payload};
    }),
    setIntersectedSpotsForTagging(state, action) {
      state.intersectedSpotsForTagging = action.payload;
    },
    setSelectedAttributes(state, action) {
      state.selectedAttributes = action.payload;
    },
    // Recent views are most recent first, so the Spot moves to the front and the oldest drops off past the limit
    setSelectedSpot(state, action) {
      const spotToSelect = action.payload;
      const spotId = spotToSelect.properties.id;
      state.selectedSpot = spotToSelect;
      state.recentViews = [spotId, ...state.recentViews.filter(id => id !== spotId)].slice(0, MAX_RECENT_VIEWS);
      state.selectedAttributes = [];
    },
    // The Spot's sync time and its change time are one timestamp, so an edit made after the check-in matched it is later
    syncedSpotToRockd: withModifiedTimestamp((state, action) => {
      const spotToEdit = state.spots[action.payload];
      if (!spotToEdit) return;
      spotToEdit.properties.rockd_synced_timestamp = action.meta.timestamp;
      spotToEdit.properties.modified_timestamp = action.meta.timestamp;
      if (String(action.payload) === String(state.selectedSpot?.properties?.id)) state.selectedSpot = spotToEdit;
      state.spots = {...state.spots, [action.payload]: spotToEdit};
    }),
  },
  extraReducers: (builder) => {
    // A selected feature belongs to the page it was selected on, so leaving that page drops it. Without this a
    // page opened after one with something selected read that selection at mount - it is in the store before the
    // new page first renders - and opened a detail view over a record belonging to the page just left, which
    // then saved that record's fields into this page's data. Opening a feature from another page's list
    // therefore has to set the page before the feature - see openFeatureInNotebook.
    builder.addCase(setNotebookPageVisible, (state) => {
      state.selectedAttributes = [];
    });
  },
});

export const {
  addedSpotsFromDevice,
  addedSpotsFromServer,
  clearedSelectedSpots,
  clearedSpots,
  deletedSpot,
  deletedSpots,
  deselectedAttributes,
  editedOrCreatedSpot,
  editedOrCreatedSpots,
  editedSpotImage,
  editedSpotImages,
  editedSpotProperties,
  resetSpotState,
  restoredIntervalDragSnapshot,
  restoredSpots,
  setIntersectedSpotsForTagging,
  setSelectedAttributes,
  setSelectedSpot,
  syncedSpotToRockd,
} = spotSlice.actions;

export default spotSlice.reducer;
