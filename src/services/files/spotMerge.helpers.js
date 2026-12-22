// Pure rules for merging a Spot changed both on this device and on the server since the last sync, feature by feature.
// The Spot as the server last had it (the base) tells which side changed what. A feature is a record in a list, such as
// one measurement or one image, or a field of the Spot's own, such as its notes. Changed on one side only, that side's
// is taken; changed on both, differently, it is a conflict for the user. Like the project's merge, these functions only
// classify: the hooks own the I/O and dispatching.

import {mergeIdSet, mergeKeys, mergeList, mergeValue} from './projectMerge.helpers';
import {getImageVersion} from '../../modules/images/imageFileVersions.helpers';
import {
  getNestedDifferences,
  getSpotDifferences,
  isPlainObject,
  isRecordList,
} from '../../modules/project/sync/sync.helpers';
import {getLatestTimestamp, isOnStratSection, isSpotIdInDataset} from '../../modules/spots/spots.helpers';
import {isEmpty, isSameId} from '../../shared/helpers';

const GEOMETRY_KEY = 'geometry';
const IMAGES_KEY = 'images';
const NESTING_KEY = 'nesting';
const NOTES_KEY = 'notes';
const NOTES_TIMESTAMP_KEY = 'notesTimestamp';
const PET_KEY = 'pet';

// Fields that only mean something together, so they are taken from one side: where the Spot is, and when it was made
const LOCATION_KEYS = [GEOMETRY_KEY, 'altitude', 'altitude_accuracy', 'gps_accuracy', 'lat', 'lng'];
const DATE_KEYS = ['date', 'time'];
// The shape of a Spot mapped on a strat section is drawn from its sed data, so there they go together too
const INTERVAL_KEYS = [...LOCATION_KEYS, 'sed', 'surface_feature'];

// Kept by the app rather than entered, so nothing to ask about: this device's stays
const DEVICE_KEYS = ['id', 'modified_timestamp', NOTES_TIMESTAMP_KEY, 'rockd_synced_timestamp', 'self', 'symbology'];

/* Internal Functions */

const getField = (spot, key) => (key === GEOMETRY_KEY ? spot.geometry : spot.properties[key]);

// Whether a difference (getNestedDifferences) is in the feature a conflict is about, or in what holds it
const isDifferenceInConflict = (difference, {id, path}) => {
  const steps = id === undefined ? path : [...path, id];
  return steps.slice(0, difference.path.length).every((step, i) => (
    i < path.length ? difference.path[i].key === step : isSameId(difference.path[i].id, step)));
};

// The rock data is grouped by kind, each a list of its own. The older way of storing it, one record with a rock_type,
// can only be merged whole.
const isGroupedPet = (...pets) => pets.every(pet => isEmpty(pet) || (isPlainObject(pet) && !pet.rock_type));

// Whether each side's value is a list of records told apart by id, or nothing. One with a record lacking an id, or two
// of the same id, can't be merged record by record without losing one.
const isRecordLists = (...lists) => lists.every(list => isEmpty(list)
    || (isRecordList(list) && new Set(list.map(item => String(item.id))).size === list.length))
  && lists.some(list => !isEmpty(list));

// Compared as the conflict screen compares them, so an id the server gives as a string, or a field empty on one side
// and left out on the other, is no change
const isSameContent = (a, b) => isEmpty(getNestedDifferences(a, b));

// A redrawn image keeps its details, so its version is compared too
const isSameImage = (a, b) => isSameContent(a, b) && (!a || !b || getImageVersion(a) === getImageVersion(b));

// A list emptied is left out, as one never filled in is
const withoutEmptyList = list => (list.length ? list : undefined);

/* Exported Functions */

// What there is to choose for among the features in conflict, as fields taken together share a choice
export const getChoiceKeys = (conflicts = []) => [...new Set(conflicts.map(({choiceKey}) => choiceKey))];

// The server's copies of the Spots in conflict (connections.conflictedSpots), which can still be put back here
export const getConflictedServerSpots = conflictedSpots => conflictedSpots
  .map(({serverSpot}) => serverSpot).filter(Boolean);

// The differences between two copies of a Spot (getSpotDifferences) that are in conflict, leaving out those a merge
// settles on its own. Takes the conflicts mergeSpot gives.
export const getDifferencesInConflict = (fieldDifferences, conflicts) => fieldDifferences.flatMap((fieldDifference) => {
  const fieldConflicts = conflicts.filter(({path}) => path[0] === fieldDifference.key);
  if (isEmpty(fieldConflicts)) return [];
  const {differences, imagesThatDiffer} = fieldDifference;
  if (imagesThatDiffer) {
    const imagesInConflict = imagesThatDiffer.filter(({deviceImage, serverImage}) => fieldConflicts.some(
      ({id}) => id === undefined || isSameId(id, (deviceImage ?? serverImage).id)));
    return isEmpty(imagesInConflict) ? [] : [{...fieldDifference, imagesThatDiffer: imagesInConflict}];
  }
  if (!differences) return [fieldDifference];
  const differencesInConflict = differences.filter(
    difference => fieldConflicts.some(conflict => isDifferenceInConflict(difference, conflict)));
  return isEmpty(differencesInConflict) ? [] : [{...fieldDifference, differences: differencesInConflict}];
});

// The merge (mergeSpot) of a Spot found changed on both sides, given as connections.conflictedSpots holds it
// ({datasetId, serverSpot, spotId}), or null when it can only be kept whole: deleted on one side, moved here, or with
// no base to tell which side changed what. The base has to be the very copy the project's record says the server had,
// or something changed here could pass for unchanged and be lost. Only Spots in a dataset count as mapped on an image,
// as one deleted, here or on the server, leaves its copy behind until the sync is done with it. otherSpots count too:
// Spots not in a dataset here that can still be, such as the server's copies of those in conflict.
export const getSpotMerge = ({project, spot: {spots}}, {datasetId, serverSpot, spotId}, {getSide, otherSpots}) => {
  const base = project.baseSpots[spotId];
  const device = spots[spotId];
  if (!base || !device || !serverSpot) return null;
  if (base.properties.modified_timestamp !== project.expectedServerTimestamps.spots[spotId]) return null;
  if (project.movedSpotsToUpload.some(move => isSameId(move.spotId, spotId))) return null;
  if (!isSpotIdInDataset(project.datasets[datasetId], spotId)) return null;
  // Gathered only once an image was deleted, as that takes every Spot in the project
  let mappedImageIds;
  const isImageMappedOn = (imageId) => {
    if (!mappedImageIds) {
      const spotsInDatasets = Object.values(project.datasets)
        .flatMap(dataset => (dataset.spotIds || []).map(id => spots[id]).filter(Boolean));
      mappedImageIds = new Set([...spotsInDatasets, ...otherSpots].map(spot => String(spot.properties.image_basemap)));
    }
    return mappedImageIds.has(String(imageId));
  };
  return mergeSpot({base: base, device: device, getSide: getSide, isImageMappedOn: isImageMappedOn, server: serverSpot});
};

// The server's copy of a Spot with only its images in conflict, for a choice to settle the files of those and no others
export const getSpotWithImagesInConflict = (serverSpot, conflicts) => {
  const imageConflicts = conflicts.filter(({path}) => path[0] === IMAGES_KEY);
  const isInConflict = image => imageConflicts.some(({id}) => id === undefined || isSameId(id, image.id));
  const images = (serverSpot.properties.images ?? []).filter(isInConflict);
  return {...serverSpot, properties: {...serverSpot.properties, images: images}};
};

// Merges each Spot a dataset's merge found changed on both sides, with the project as it will be once the dataset is
// merged. Gives those with changes from both sides, still to go up (mergedSpots), those with nothing the server's copy
// doesn't have (serverCopies), and those left to the user (conflicts).
export const mergeConflictedSpots = ({conflicts, now, otherSpots, project, spot}) => {
  const result = {conflicts: [], mergedSpots: [], serverCopies: []};
  conflicts.forEach((conflict) => {
    const {serverSpot} = conflict;
    const spotMerge = getSpotMerge({project: project, spot: spot}, conflict, {otherSpots: otherSpots});
    if (!spotMerge || !isEmpty(spotMerge.conflicts)) result.conflicts.push(conflict);
    else if (spotMerge.isServerCopy) result.serverCopies.push(serverSpot);
    else {
      const {properties} = spotMerge.spot;
      // Later than both copies, as the server only takes a newer one, whatever this device's clock says
      const timestamp = Math.max(now, getLatestTimestamp([spotMerge.spot, serverSpot]) + 1);
      result.mergedSpots.push({...spotMerge.spot, properties: {...properties, modified_timestamp: timestamp}});
    }
  });
  return result;
};

// Merges the three copies of a Spot. Gives the merged Spot, which is this device's with what changed only on the server
// taken in, and the features in conflict, each as the path of keys to it and, for a record in a list, its id, with the
// key it is chosen by (choiceKey), which fields taken together share. One in conflict takes the value of the side
// getSide gives for its choiceKey ('device' or 'server'). isServerCopy says whether the merged Spot holds nothing the
// server's copy doesn't, so has nothing to go up. An image deleted on one side with Spots mapped on it
// (isImageMappedOn, given its id) is a conflict too, as deleting it leaves them without their basemap.
export const mergeSpot = ({base, device, getSide = () => 'device', isImageMappedOn = () => false, server}) => {
  const conflicts = [];

  // The value to take of one feature, recorded when it is in conflict
  const mergeFeature = (values, conflict) => {
    const isImage = conflict.path[0] === IMAGES_KEY && conflict.id !== undefined;
    const {isConflict, value} = mergeValue({...values, isBaseKnown: true, isSame: isImage ? isSameImage : isSameContent});
    const isOnEitherSide = !!(values.device ?? values.server);
    const isDeletedUnderSpots = isImage && isOnEitherSide && value === undefined && isImageMappedOn(conflict.id);
    if (!isConflict && !isDeletedUnderSpots) return value;
    conflicts.push(conflict);
    return values[getSide(conflict.choiceKey)];
  };

  // A list of records is merged record by record, and anything else as one value
  const mergeContent = (values, path) => {
    if (!isRecordLists(values.base, values.device, values.server)) {
      return mergeFeature(values, {choiceKey: path.join('/'), path: path});
    }
    return withoutEmptyList(mergeList({
      ...values,
      getKey: record => record.id,
      isBaseKnown: true,
      mergeItem: (recordValues) => {
        const {id} = recordValues.device ?? recordValues.server ?? recordValues.base;
        return {value: mergeFeature(recordValues, {choiceKey: [...path, id].join('/'), id: id, path: path})};
      },
    }));
  };

  const mergePet = (values) => {
    const pet = mergeKeys({...values, mergeKey: ({key, ...kindValues}) => ({value: mergeContent(kindValues, [PET_KEY, key])})});
    return isEmpty(pet) ? undefined : pet;
  };

  const mergeField = (key) => {
    const values = {base: getField(base, key), device: getField(device, key), server: getField(server, key)};
    if (key === NESTING_KEY) return withoutEmptyList(mergeIdSet({...values, isBaseKnown: true}));
    if (key === PET_KEY && isGroupedPet(values.base, values.device, values.server)) return mergePet(values);
    return mergeContent(values, [key]);
  };

  // Fields taken together from one side, as an object of them
  const mergeGroup = (keys) => {
    const getGroup = spot => Object.fromEntries(keys.map(key => [key, getField(spot, key)]));
    const isSameGroup = (a, b) => keys.every(key => isSameContent(a[key], b[key]));
    const values = {base: getGroup(base), device: getGroup(device), server: getGroup(server)};
    const [choiceKey] = keys;
    const {isConflict, value} = mergeValue({...values, isBaseKnown: true, isSame: isSameGroup});
    if (!isConflict) return value;
    keys.filter(key => !isSameContent(values.device[key], values.server[key]))
      .forEach(key => conflicts.push({choiceKey: choiceKey, path: [key]}));
    return values[getSide(choiceKey)];
  };

  const groups = [[base, device, server].some(isOnStratSection) ? INTERVAL_KEYS : LOCATION_KEYS, DATE_KEYS];
  const keysMergedApart = [...DEVICE_KEYS, ...groups.flat()];
  const keys = [...new Set([base, device, server].flatMap(spot => Object.keys(spot.properties)))]
    .filter(key => !keysMergedApart.includes(key));
  const {geometry, ...groupedProperties} = Object.assign({}, ...groups.map(mergeGroup));
  const mergedProperties = {...groupedProperties, ...Object.fromEntries(keys.map(key => [key, mergeField(key)]))};
  // When the notes were edited goes with the notes taken
  const notesSpot = isSameContent(mergedProperties[NOTES_KEY], device.properties[NOTES_KEY]) ? device : server;
  mergedProperties[NOTES_TIMESTAMP_KEY] = notesSpot.properties[NOTES_TIMESTAMP_KEY];
  const properties = {...device.properties, ...mergedProperties};
  Object.keys(mergedProperties).filter(key => properties[key] === undefined).forEach(key => delete properties[key]);
  const spot = {...device, properties: properties};
  if (geometry === undefined) delete spot.geometry;
  else spot.geometry = geometry;

  const isServerCopy = getSpotDifferences(spot, server).every(({key}) => DEVICE_KEYS.includes(key));
  return {conflicts: conflicts, isServerCopy: isServerCopy, spot: spot};
};
