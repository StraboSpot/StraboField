import {Platform} from 'react-native';

import * as Sentry from '@sentry/react-native';
import * as turf from '@turf/turf';
import {useToast} from 'react-native-toast-notifications';
import {useDispatch, useSelector, useStore} from 'react-redux';

import {
  getDatasetWithSpotId,
  getImageBasemapsInSpot,
  getSpotGeometryIconSource,
  getSpotHoldingMapOf,
  isOnGeoMap,
  isOnImageBasemap,
  isOnSameImageBasemap,
  isOnSameStratSection,
  isOnStratSection,
  isStratInterval,
  putBackItems,
  sortSpotsAlphabetically,
  sortSpotsByDateCreated,
  sortSpotsByDateLastModified,
} from './spots.helpers';
import {
  clearedSelectedSpots,
  deletedSpot,
  editedOrCreatedSpot,
  editedOrCreatedSpots,
  editedSpotProperties,
  restoredSpots,
  setSelectedSpot,
} from './spots.slice';
import {deepCopyWithNewIds, getNewId, isEmpty, isEqual, isSameId, sleep} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {setActiveModal} from '../home/home.slice';
import {hasValidCoords} from '../maps/maps.helpers';
import {
  clearedSpotsInMapExtentIds,
  clearedStratSection,
  setCurrentImageBasemap,
  setStratSection,
} from '../maps/maps.slice';
import {MODAL_KEYS, PAGE_KEYS} from '../page/pageKeys.constants';
import {
  addedNewSpotIdsToDataset,
  addedNewSpotIdToDataset,
  restoredSpotReferences,
  setActiveDatasets,
  updatedProject,
  updatedProjectPreference,
} from '../project/projects.slice';
import useProject from '../project/useProject';
import {getParentsBySampleId, getRichSamples, getSampleParent, getSamplesWithout} from '../samples/samples.helpers';
import useTags from '../tags/useTags';

const useSpots = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const activeModal = useSelector(state => state.home.activeModal);
  const currentImageBasemap = useSelector(state => state.map.currentImageBasemap);
  const datasets = useSelector(state => state.project.datasets);
  const memos = useSelector(state => state.project.project?.reports);
  const preferences = useSelector(state => state.project.project?.preferences) || {};
  const recentViews = useSelector(state => state.spot.recentViews);
  const spots = useSelector(state => state.spot.spots);
  const spotsInMapExtentIds = useSelector(state => state.map.spotsInMapExtentIds);
  const store = useStore();
  const stratSection = useSelector(state => state.map.stratSection);
  const tags = useSelector(state => state.project.project?.tags) || [];

  const useContinuousTagging = useSelector(state => state.project.project?.useContinuousTagging);
  const {
    getActiveDatasets,
    getDatasetIdFromSpotId,
    getTargetDatasetFromId,
    isAnythingReadOnly,
    isSpotInReadOnlyDataset,
  } = useProject();
  const {addSpotsToTags} = useTags();
  const toast = useToast();

  /* Internal Functions */

  // Turn on the Datasets holding these Spots that are off, with one toast for them all
  const activateDatasetsWithSpots = (spotsToShow) => {
    const datasetIds = [...new Set(spotsToShow.map(spot => getDatasetIdFromSpotId(spot.properties.id)))].filter(
      datasetId => !isEmpty(datasetId) && !getActiveDatasets().some(dataset => isSameId(dataset.id, datasetId)));
    if (isEmpty(datasetIds)) return;
    datasetIds.forEach(datasetId => dispatch(setActiveDatasets({bool: true, dataset: datasetId})));
    dispatch(clearedSpotsInMapExtentIds());
    const datasetNames = datasetIds.map(datasetId => datasets[datasetId].name).join(', ');
    toast.show(`${datasetIds.length === 1 ? 'Dataset' : 'Datasets'} ${datasetNames} turned on to show this Spot.`,
      {duration: 5000});
  };

  const getNewSpotNameObj = (newSpot) => {
    let namePrefix = preferences.spot_prefix || '';
    if (newSpot && preferences.nested_spot_prefix && (isOnImageBasemap(newSpot) || isOnStratSection(newSpot))) {
      namePrefix = preferences.nested_spot_prefix;
    }

    let newSpotName = namePrefix;
    if (newSpot && preferences.prepend_spot_name_nested_spot
      && (isOnImageBasemap(newSpot) || isOnStratSection(newSpot))) {
      if (isOnImageBasemap(newSpot)) {
        const parentSpot = getSpotWithThisImage(newSpot.properties.image_basemap);
        newSpotName = parentSpot.properties.name + namePrefix;
      }
      else {
        const parentSpot = getSpotWithThisStratSection(newSpot.properties.strat_section_id);
        newSpotName = parentSpot.properties.name + namePrefix;
      }
    }

    let spotNumber;
    if (newSpot && preferences.restart_num_each_nested_spot
      && (isOnImageBasemap(newSpot) || isOnStratSection(newSpot))) {
      if (isOnImageBasemap(newSpot)) {
        const parentSpot = getSpotWithThisImage(newSpot.properties.image_basemap);
        const imageBasemaps = getImageBasemapsInSpot(parentSpot);
        const nestedImageBasemapSpots = imageBasemaps.flatMap(i => getAllSpotsOnImageBasemap(i.id));
        spotNumber = nestedImageBasemapSpots.length + 1;
      }
      else spotNumber = getAllSpotsOnStratSection(newSpot.properties.strat_section_id).length + 1;
    }
    else spotNumber = parseInt(preferences.starting_number_for_spot, 10) || Object.keys(spots).length + 1;

    newSpotName = spotNumber < 10 ? newSpotName + '0' + spotNumber : newSpotName + spotNumber;

    return {spotName: newSpotName, spotNumber: spotNumber};
  };

  // Find Spots that reference any of the given ids in their samples array (e.g. a rich sample's parent Spot),
  // so an undo can also restore the parent -> sample link that deleteRichSample severs. Compared with isSameId, as
  // deleteRichSample takes off a stub holding its id as a string too.
  const getReferencingParentSpots = (deletedSpotIds) => {
    const isDeletedId = id => deletedSpotIds.some(deletedSpotId => isSameId(deletedSpotId, id));
    return Object.values(spots).filter(
      spot => !isDeletedId(spot.properties.id) && spot.properties.samples?.some(sample => isDeletedId(sample.id)),
    );
  };

  // Every Spot whose dataset can make the given Spot read only. Locking always spreads down from the Spot
  // holding an image basemap or strat section to everything mapped on it, since that map is the Spot's own.
  // It spreads back up only from a strat section, where adding or resizing an interval shifts every Spot on
  // the section above or below it - intervals and anything else drawn there alike, see
  // moveSpotsUpOrDownByPixels - so one locked Spot anywhere on a section locks all of it. Spots sharing an
  // image basemap write nothing to each other, so they never lock each other or the Spot holding the image.
  // Ids already collected end the walk, so maps that somehow reference each other can't loop.
  const getSpotsThatCanLockSpot = (spot) => {
    const foundSpots = {};
    const collectSpot = (spotToCollect) => {
      if (foundSpots[spotToCollect.properties.id]) return;
      foundSpots[spotToCollect.properties.id] = spotToCollect;
      const parentSpot = getSpotWithThisMap(isOnImageBasemap(spotToCollect), isOnStratSection(spotToCollect));
      if (!isEmpty(parentSpot)) collectSpot(parentSpot);
      const stratSectionId = spotToCollect.properties?.sed?.strat_section?.strat_section_id;
      if (stratSectionId) getAllSpotsOnStratSection(stratSectionId).forEach(collectSpot);
    };
    collectSpot(spot);
    return Object.values(foundSpots);
  };

  // The Spot holding a given image basemap or strat section, generalizing getSpotWithThisImage and
  // getSpotWithThisStratSection. Takes both ids because the map asked about is sometimes the one on screen
  // and sometimes the one a given Spot sits on, which are not always the same. The geo map has no Spot
  // holding it, hence no id and no result.
  const getSpotWithThisMap = (imageBasemapId, stratSectionId) => {
    if (imageBasemapId) return getSpotWithThisImage(imageBasemapId);
    return stratSectionId ? getSpotWithThisStratSection(stratSectionId) : undefined;
  };

  // Puts back only the Spots deleted and what linked to them, as anything else can have changed since the delete. Reads
  // the store live, as the toast holds the functions from when the Spot was deleted.
  const undoDeleteSpot = ({deletedSpots, onUndone, parentSpots, projectId, references, spotsOnMaps}) => {
    const showUnableToUndo = reason => toast.show(`Unable to undo the delete. ${reason}`,
      {placement: 'top', type: 'warning'});
    if (store.getState().project.project?.id !== projectId) return;
    // A sample always has a parent
    const {spots: spotsNow} = store.getState().spot;
    if (parentSpots.some(({properties: {id}}) => !spotsNow[id])) {
      showUnableToUndo('The Spot it was taken at has been deleted.');
      return;
    }
    if (spotsOnMaps.some(spot => !getSpotHoldingMapOf(spotsNow, spot))) {
      showUnableToUndo('The image or strat section it was on has been deleted.');
      return;
    }
    dispatch(restoredSpotReferences({...references, spotIds: deletedSpots.map(spot => spot.properties.id)}));
    const {project, spot: spotState} = store.getState();
    const spotsToRestore = deletedSpots.filter(({properties: {id}}) => getDatasetWithSpotId(project.datasets, id)
      && !spotState.spots[id]);
    if (isEmpty(spotsToRestore)) {
      showUnableToUndo('Its dataset has been deleted.');
      return;
    }
    dispatch(restoredSpots(Object.fromEntries(spotsToRestore.map(spot => [spot.properties.id, spot]))));
    const isRestoredSample = sample => spotsToRestore.some(spot => isSameId(spot.properties.id, sample.id));
    parentSpots.forEach(({properties: {id, samples}}) => {
      const liveSamples = spotState.spots[id].properties.samples;
      const value = putBackItems(liveSamples, samples, isRestoredSample, sample => sample.id);
      dispatch(editedSpotProperties({field: PAGE_KEYS.SAMPLES, spotId: id, value: value}));
    });
    onUndone?.();
    dispatch(setSelectedSpot(store.getState().spot.spots[spotsToRestore[0].properties.id]));
  };

  /* Exported Functions */

  const checkIsSafeDelete = (spotToDelete) => {
    const readOnlyDeleteMessage = getReadOnlyDeleteMessage(spotToDelete);
    if (readOnlyDeleteMessage) return readOnlyDeleteMessage;
    // Check if Spot is manually nested - get the first Spot that has this Spot nested manually in spot.properties.nesting
    const spotWithManualNest = Object.values(spots).find(
      spot => spot.properties?.nesting?.includes(spotToDelete.properties.id));
    if (spotWithManualNest) {
      return 'Remove the link to this Spot from the Samples page in Spot ' + spotWithManualNest.properties.name
        + ' before deleting.';
    }
    if (spotToDelete.properties?.sed?.strat_section) return 'Remove the strat section from this Spot before deleting.';
    if (!isEmpty(spotToDelete.properties?.images)) {
      return `Remove all ${(spotToDelete.properties.images).length} images from this Spot before deleting.`;
    }
    //var childrenSpots = getChildrenGenerationsSpots(spotToDelete, 1)[0];
    // Get only children that are mapped on an image basemap or strat section which is
    // different from the image basemap or strat section of the Spot being deleted
    // var altMappedChildrenSpots = _.filter(childrenSpots, function (spot) {
    //   return spotToDelete.properties.imageBasemap !== spot.properties.image_basemap || spotToDelete.properties.strat_section_id !== spot.properties.strat_section_id;
    // });
    // if (!_.isEmpty(altMappedChildrenSpots)) return 'Delete the nested Spots for this Spot before deleting.';

    return null;
  };

  // Show toast warning if duplicate Sample name used
  const checkSampleName = async (name) => {
    if (preferences.warn_on_dupe_sample_name) {
      const sampleNames = Object.values(spots).reduce((acc, spot) => {
        const spotSampleNames = spot.properties.samples?.map(sample => sample.sample_id_name);
        return spotSampleNames ? [...new Set([...acc, ...spotSampleNames])] : acc;
      }, []);
      return sampleNames.includes(name);
    }
    else return;
  };

  // Show toast warning if duplicate Spot name used
  const checkSpotName = async (name) => {
    if (preferences.warn_on_dupe_spot_name) {
      const spotNames = Object.values(spots).map(spot => spot.properties.name);
      const foundDuplicateName = spotNames.includes(name);
      if (foundDuplicateName) {
        toast.show('Warning! Spot Name has Already Been Used.', {duration: 3000, type: 'warning', placement: 'top'});
        if (Platform.OS === 'web') await sleep(3000);
      }
    }
  };

  // Copy a Spot to a new Spot, omitting specific properties
  const copySpot = async (spotToCopy) => {
    let copiedSpot = {'type': 'Feature'};
    let {
      name,
      id,
      date,
      time,
      modified_timestamp,
      images,
      samples,
      lat,
      lng,
      altitude,
      gps_accuracy,
      orientation_data,
      spot_radius,
      ...properties
    } = spotToCopy.properties;
    copiedSpot.properties = properties;
    // Omit strat_section from copied properties
    if (copiedSpot.properties?.sed?.strat_section) {
      const {strat_section, ...restSed} = copiedSpot.properties.sed;
      copiedSpot.properties = {...copiedSpot.properties, sed: restSed};
    }
    // A deep copy, both to unshare the nested values the rest element above left pointing at the source Spot and to
    // mint the copy's own feature ids. Sharing them does no harm today - a feature id is only ever looked up within
    // one Spot, as tag.features[spotId] and deepFindFeatureTypeById(spot.properties, ...) do - but it leaves every
    // future cross-Spot view of features having to carry a Spot alongside the id to tell two features apart.
    copiedSpot.properties = deepCopyWithNewIds(copiedSpot.properties);
    const newSpot = await createSpot(copiedSpot);
    dispatch(setSelectedSpot(newSpot));
    console.log('Spot Copied. New Spot', newSpot);
  };

  // Given geojson for a point with coordinates and a number of spots, create that many spots randomly around given point
  const createRandomSpots = (feature, numRandomSpots) => {
    const targetDataset = getTargetDatasetFromId();
    if (isEmpty(targetDataset)) {
      toast.show('No Target Dataset. A target dataset needs to be set before creating Spots.',
        {placement: 'top', type: 'warning'});
      return;
    }
    let newSpots = [];
    Array.from({length: numRandomSpots}, (_, n) => {
      const randomLongOffset = Math.random() * 0.01 * (Math.round(Math.random()) ? 1 : -1);
      const randomLatOffset = Math.random() * 0.01 * (Math.round(Math.random()) ? 1 : -1);
      let d = new Date(Date.now());
      d.setMilliseconds(0);
      const newSpot = {
        ...feature,
        geometry: {
          ...feature.geometry,
          coordinates: [feature.geometry.coordinates[0] + randomLongOffset, feature.geometry.coordinates[1] + randomLatOffset],
        },
        properties: {
          id: getNewId(),
          date: d.toISOString(),
          time: d.toISOString(),
          modified_timestamp: Date.now(),
          name: n.toString(),
        },
      };
      newSpots.push(newSpot);
    });
    console.log('Creating', numRandomSpots, 'new random Spots near current location.');
    dispatch(addedNewSpotIdsToDataset({datasetId: targetDataset.id, spotIds: newSpots.map(s => s.properties.id)}));
    dispatch(editedOrCreatedSpots(newSpots));
    console.log('Finished creating new random Spot. All Spots: ', spots);
  };

  // Create a new Spot
  const createSpot = async (feature) => {
    let newSpot = feature;
    newSpot.properties.id = getNewId();
    let d = new Date(Date.now());
    d.setMilliseconds(0);
    newSpot.properties.date = newSpot.properties.time = d.toISOString();
    newSpot.properties.modified_timestamp = Date.now();

    // Set spot name
    if (newSpot.properties?.isSample) {
      const initialNamePrefix = preferences.sample_prefix || '';
      const startingNumber = preferences.starting_sample_number;
      newSpot.properties.name = initialNamePrefix + (startingNumber < 10 ? '0' + startingNumber : startingNumber);
    }
    if (!newSpot.properties.name) {
      const {spotName, spotNumber} = getNewSpotNameObj(newSpot);
      newSpot.properties.name = spotName;
      let updatedPreferences;
      if (!(preferences.restart_num_each_nested_spot && (isOnImageBasemap(newSpot) || isOnStratSection(newSpot)))) {
        updatedPreferences = {...preferences, starting_number_for_spot: spotNumber + 1};
      }
      if (activeModal === MODAL_KEYS.SHORTCUTS.SAMPLE) {
        updatedPreferences = {
          ...(updatedPreferences || preferences),
          starting_sample_number: (Number(preferences.starting_sample_number) || 1) + 1,
        };
      }
      if (updatedPreferences) dispatch(updatedProject({field: 'preferences', value: updatedPreferences}));
    }
    await checkSpotName(newSpot.properties.name);

    // A Spot created on an image basemap or strat section gets pixel coordinates, so record its real world location
    // alongside them. A copy arrives with no geometry (see copySpot), so it has no place on this map to record yet.
    if (newSpot.geometry && (currentImageBasemap || stratSection)) {
      const geoCoords = getRootSpotGeoCoords(currentImageBasemap?.id, stratSection?.strat_section_id);
      if (geoCoords) {
        newSpot.properties.lng = geoCoords[0];
        newSpot.properties.lat = geoCoords[1];
      }
    }
    // Continuous tagging
    if (useContinuousTagging) {
      let continuousTaggingList = tags.filter(tag => tag.continuousTagging);
      addSpotsToTags(continuousTaggingList, [newSpot]);
    }
    const targetDataset = getTargetDatasetFromId();
    if (isEmpty(targetDataset)) {
      toast.show('No Target Dataset. A target dataset needs to be set before creating Spots.',
        {placement: 'top', type: 'warning'});
      return;
    }
    console.log('Creating new Spot:', newSpot);
    dispatch(addedNewSpotIdToDataset({datasetId: targetDataset.id, spotId: newSpot.properties.id}));
    dispatch(editedOrCreatedSpot(newSpot));
    console.log('Finished creating new Spot. All Spots: ', spots);
    return newSpot;
  };

  // With a dataset deleted, does what deleting each of its Spots would to samples filed across its edge: their
  // samples filed elsewhere are deleted with them, and parents in no dataset, which its samples had nowhere to move
  // to, lose their stubs for them. So no sample is left without a parent, and no parent keeps a stub for a sample
  // that is gone.
  // Takes what getSamplesSplitByDataset found, which the caller has already worked out to check and to confirm.
  const deleteSamplesSplitByDataset = ({parentsToUnlink, samplesToDelete}) => {
    samplesToDelete.forEach(sampleSpot => dispatch(deletedSpot(sampleSpot.properties.id)));
    parentsToUnlink.forEach(({parentSpot, sampleIds}) => {
      const samples = getSamplesWithout(parentSpot, sampleIds);
      dispatch(editedSpotProperties({field: PAGE_KEYS.SAMPLES, spotId: parentSpot.properties.id, value: samples}));
    });
  };

  // Whether the Spot was deleted. The delete modal has already said why not, through checkIsSafeDelete, but nothing in a
  // read only dataset may change whichever way the delete arrives. onUndone runs once an undo has put the Spot back.
  const deleteSpot = (spotToDelete, {onUndone} = {}) => {
    const readOnlyDeleteMessage = getReadOnlyDeleteMessage(spotToDelete);
    if (readOnlyDeleteMessage) {
      toast.show(`Unable to delete ${spotToDelete.properties.name}. ${readOnlyDeleteMessage}`,
        {placement: 'top', type: 'warning'});
      return false;
    }
    const spotId = spotToDelete.properties.id;
    console.log('Deleting Spot ID', spotId, '...');
    const spotsToDelete = [spotToDelete, ...getRichSamples(spotToDelete, spots)];

    // Undo is native-only: web syncs deletes to the server immediately, so a local-only undo would be misleading.
    // Capture the pre-delete state BEFORE dispatching, for the toast's undo to put the Spots back from.
    let undoSnapshot;
    if (Platform.OS !== 'web') {
      const deletedSpotIds = spotsToDelete.map(spot => spot.properties.id);
      undoSnapshot = {
        deletedSpots: spotsToDelete,
        onUndone: onUndone,
        // Parent Spots aren't deleted, but their samples array is edited elsewhere - keep them to restore the link.
        parentSpots: getReferencingParentSpots(deletedSpotIds),
        projectId: store.getState().project.project?.id,
        references: {datasets: datasets, memos: memos, tags: tags},
        // Those with an image basemap or strat section to go back on
        spotsOnMaps: spotsToDelete.filter(spot => getSpotHoldingMapOf(spots, spot)),
      };
    }

    // One at a time, as on web each is sent to the server on its own. Its datasets, tags and memos let it go with it.
    spotsToDelete.forEach(spot => dispatch(deletedSpot(spot.properties.id)));
    dispatch(setActiveModal({modal: null}));

    if (undoSnapshot) {
      toast.show(`Deleted ${spotToDelete.properties.isSample ? 'Sample' : 'Spot'} "${spotToDelete.properties.name}"`, {
        // animationDuration: 150,
        data: {onUndo: () => undoDeleteSpot(undoSnapshot)},
        duration: 8000,
        placement: 'bottom',
        type: 'undo',
      });
    }
    return true;
  };

  // Takes back a Spot made ahead of content that never arrived. Unlike deleteSpot it says nothing and offers no
  // undo, since the user cancelled rather than deleted. References go with it, as does the Spot number it took -
  // safe to hand back only because callers hold the screen meanwhile, so nothing else can have claimed it.
  const discardSpot = (spotToDiscard, spotNumberToRestore) => {
    console.log('Discarding unused Spot ID', spotToDiscard.properties.id, '...');
    dispatch(deletedSpot(spotToDiscard.properties.id));
    dispatch(updatedProjectPreference({key: 'starting_number_for_spot', value: spotNumberToRestore}));
    dispatch(clearedSelectedSpots());
  };

  const getActiveImageBasemaps = () => {
    return Object.values(getActiveSpotsObj()).reduce((acc, spot) => {
      const imageBasemaps = getImageBasemapsInSpot(spot);
      return [...acc, ...imageBasemaps];
    }, []);
  };

  // Get the Interval Spots on a Strat Section that are in the active Datasets, i.e. the ones actually drawn
  // on the section. Anything measuring the section's own shape wants getAllIntervalSpotsOnStratSection.
  const getActiveIntervalSpotsOnStratSection = (stratSectionId) => {
    return Object.values(getActiveSpotsObj()).filter(
      s => s.properties.strat_section_id === stratSectionId && isStratInterval(s));
  };

  // Get only the Spots in the active Datasets
  const getActiveSpotsObj = () => {
    let activeSpots = {};
    const activeDatasets = getActiveDatasets();
    console.log('Getting Spots in Active Datasets...');
    Object.values(activeDatasets).forEach((dataset) => {
      let missingSpotsCount = 0;
      let missingSpotsIds = [];
      dataset.spotIds?.forEach((spotId) => {
        if (spots[spotId]) activeSpots = {...activeSpots, [spotId]: spots[spotId]};
        else {
          missingSpotsCount++;
          missingSpotsIds.push(spotId);
        }
      });
      if (missingSpotsCount > 0) {
        console.warn(dataset.name + ':', 'Missing', missingSpotsCount,
          '/', dataset.spotIds?.length || 0, 'Spots', missingSpotsIds);
      }
    });
    console.log('Found', Object.values(activeSpots).length, 'Active Spots:', activeSpots);
    return activeSpots;
  };

  const getAllFeaturesFromSpot = (spotToEvaluate) => {
    let spotsToEvaluate;
    let allFeatures = [];
    if (isEmpty(spotToEvaluate)) spotsToEvaluate = Object.values(getActiveSpotsObj());
    else spotsToEvaluate = [spotToEvaluate];
    let featureElements = [PAGE_KEYS.MEASUREMENTS, PAGE_KEYS.OTHER_FEATURES, PAGE_KEYS.THREE_D_STRUCTURES];
    spotsToEvaluate.forEach((spot) => {
      featureElements.map((featureElement) => {
        if (spot.properties[featureElement]) {
          let featuresCopy = JSON.parse(JSON.stringify(spot.properties[featureElement]));
          featuresCopy.map((featureCopy) => {
            featureCopy.parentSpotId = spot.properties.id;
          });
          allFeatures = allFeatures.concat(featuresCopy);
        }
      });
    });
    return JSON.parse(JSON.stringify(allFeatures)).slice(0, 25);
  };

  // Get every Interval Spot on a Strat Section, active Dataset or not. The section's own shape - where the
  // next interval stacks, how far the axes run - comes from every interval on it, so measuring it with
  // getActiveIntervalSpotsOnStratSection would move the column whenever a Dataset is switched off.
  const getAllIntervalSpotsOnStratSection = (stratSectionId) => {
    return getAllSpotsOnStratSection(stratSectionId).filter(isStratInterval);
  };

  // Get every Spot mapped on a specific image basemap, active Dataset or not
  const getAllSpotsOnImageBasemap = (basemapId) => {
    return Object.values(spots).reduce((acc, s) => {
      return s.properties?.image_basemap?.toString() === basemapId?.toString() ? [...acc, s] : acc;
    }, []);
  };

  // Get every Spot mapped on a specific strat section, active Dataset or not
  const getAllSpotsOnStratSection = (stratSectionId) => {
    return Object.values(spots).reduce((acc, s) => {
      return s.properties?.strat_section_id?.toString() === stratSectionId?.toString() ? [...acc, s] : acc;
    }, []);
  };

  // Get Active Spots (not Samples) with Valid Geometry
  const getMappableSpots = () => {
    const allSpotsCopyFiltered = Object.values(getActiveSpotsObj()).filter((spot) => {
      if (spot.properties.isSample) return false;
      const geometries = spot.geometry?.geometries || [spot.geometry] || [];
      let hasValidGeometry = true;
      geometries.forEach((g) => {
        const coordsFlat = g?.coordinates?.flat(Infinity) || [];
        const coordsFlatValid = coordsFlat.filter(c => c !== null && c !== undefined && !Number.isNaN(c));
        if (!hasValidGeometry || isEmpty(coordsFlat) || !isEqual(coordsFlat, coordsFlatValid)) {
          hasValidGeometry = false;
        }
      });
      if (spot.geometry && !hasValidGeometry) {
        alert('Invalid Geometry',
          'Spot ' + spot.properties.name + ' has invalid geometry. Please edit the geometry of this Spot'
          + ' or delete the Spot.');
        console.error('INVALID Geometry! Spot:', spot);
      }
      return hasValidGeometry;
    });
    // console.log('Spots with Valid Geometry:', allSpotsCopyFiltered);
    return allSpotsCopyFiltered;
  };

  const getNewSpotName = () => {
    const {spotName} = getNewSpotNameObj();
    return spotName;
  };

  // Why a delete would change a read only Spot, or null if it wouldn't. A Spot's samples are deleted with it, and
  // deleting a sample takes its stub off its parent, so any of them being read only blocks the delete - whether by its
  // own dataset or by a Spot that locks it, such as the one holding the map it sits on.
  const getReadOnlyDeleteMessage = (spotToDelete) => {
    if (!isAnythingReadOnly) return null;
    if (isSpotReadOnly(spotToDelete)) return 'It is read only.';
    const readOnlySample = getRichSamples(spotToDelete, spots).find(isSpotReadOnly);
    if (readOnlySample) return `Its Sample ${readOnlySample.properties.name} is read only.`;
    const parentSpot = spotToDelete.properties.isSample && getSampleParent(spotToDelete, spots);
    if (parentSpot && isSpotReadOnly(parentSpot)) {
      return `The Spot it was taken from, ${parentSpot.properties.name}, is read only, and deleting the Sample would `
        + 'change it.';
    }
    return null;
  };

  // Why a Spot is read only, so the notebook can say more than which dataset to unlock. cause is:
  //   dataset      - the Spot sits in the read only dataset itself
  //   stratSection - another Spot on the same strat section does, which locks the section as a whole
  //   map          - the image basemap or strat section it is on belongs to a Spot that does
  // Only a Spot on the very same section counts as stratSection. A locked Spot reached further up the
  // chain is a map cause, since this Spot is not on that section and saying otherwise would misdirect.
  const getReadOnlyReason = (spot) => {
    if (isEmpty(spot) || !isAnythingReadOnly) return undefined;
    const lockingSpots = getSpotsThatCanLockSpot(spot)
      .filter(lockingSpot => isSpotInReadOnlyDataset(lockingSpot.properties.id));
    if (isEmpty(lockingSpots)) return undefined;

    const datasetNames = lockingSpots.reduce((acc, lockingSpot) => {
      const name = datasets[getDatasetIdFromSpotId(lockingSpot.properties.id)]?.name;
      return isEmpty(name) || acc.includes(name) ? acc : [...acc, name];
    }, []).sort();

    const stratSectionId = isOnStratSection(spot) || spot.properties?.sed?.strat_section?.strat_section_id;
    const isOwnDatasetReadOnly = lockingSpots.some(
      lockingSpot => isSameId(lockingSpot.properties.id, spot.properties.id));
    const isLockedBySpotOnSameSection = !!stratSectionId && lockingSpots.some(
      lockingSpot => isSameId(isOnStratSection(lockingSpot), stratSectionId));
    const cause = isOwnDatasetReadOnly ? 'dataset' : isLockedBySpotOnSameSection ? 'stratSection' : 'map';
    return {cause: cause, datasetNames: datasetNames};
  };

  const getRecentSpots = () => {
    const activeSpotIds = Object.keys(getActiveSpotsObj());
    return getRecentViewIds().reduce((acc, spotId) => {
      return activeSpotIds.includes(spotId.toString()) ? [...acc, spots[spotId.toString()]] : acc;
    }, []);
  };

  // The ids of the Spots viewed, most recent first. Users see a sample as part of its parent Spot, so opening a Sample
  // Spot counts as viewing its parent too, placed right after it unless the parent itself was viewed more recently.
  const getRecentViewIds = () => {
    const parentsBySampleId = getParentsBySampleId(spots);
    return [...new Set(recentViews.flatMap((spotId) => {
      const parent = spots[spotId]?.properties.isSample && parentsBySampleId[spotId];
      return parent ? [spotId, parent.properties.id] : [spotId];
    }))];
  };

  // Find the rootSpot for a given image id.
  const getRootSpot = (imageId) => {
    let rootSpot, imageFound = false;
    const allSpots = getActiveSpotsObj();
    for (let index in allSpots) {
      let currentSpot = allSpots[index];
      let spotImages = currentSpot.properties.images;
      for (let imageIndex in spotImages) {
        let currentImage = spotImages[imageIndex];
        if (currentImage.id === imageId) imageFound = true;
      }
      if (imageFound) {
        rootSpot = currentSpot;
        break;
      }
    }
    if (rootSpot && rootSpot.properties.image_basemap) return getRootSpot(rootSpot.properties.image_basemap);
    return rootSpot;
  };

  // Real world coordinates of the Spot holding an image basemap or strat section. Neither map is georeferenced -
  // their coordinates are pixels in a space of their own - so that Spot's location is the only real one a Spot on
  // either map has. A map can hang off a Spot that is itself on another map, so keep walking up until one records
  // its own lng/lat or stands on the geo map, a holder still on a pixel map having pixels for coordinates itself.
  const getRootSpotGeoCoords = (imageBasemapId, stratSectionId) => {
    const visitedSpotIds = new Set();   // a map held by a Spot on itself would otherwise loop forever
    let rootSpot = getSpotWithThisMap(imageBasemapId, stratSectionId);
    while (!isEmpty(rootSpot) && !visitedSpotIds.has(rootSpot.properties.id)) {
      visitedSpotIds.add(rootSpot.properties.id);
      if (!isEmpty(rootSpot.properties.lng) && !isEmpty(rootSpot.properties.lat)) {
        return [rootSpot.properties.lng, rootSpot.properties.lat];
      }
      if (isOnGeoMap(rootSpot)) {
        if (!hasValidCoords(rootSpot)) return undefined;
        return rootSpot.geometry.type === 'Point' ? rootSpot.geometry.coordinates
          : turf.centroid(rootSpot).geometry.coordinates;
      }
      rootSpot = getSpotWithThisMap(rootSpot.properties.image_basemap, rootSpot.properties.strat_section_id);
    }
    return undefined;
  };

  const getSampleSpotIconSource = () => require('../../assets/icons/SampleRound.png');

  const getSpotById = (spotId) => {
    if (spots[spotId]) return spots[spotId];
    else Sentry.captureMessage(`Missing Spot ${spotId}`);
  };

  const getSpotByImageId = (imageId) => {
    return Object.values(getActiveSpotsObj()).find((spot) => {
      return spot.properties.images && spot.properties.images.find(image => image.id === imageId);
    });
  };

  const getSpotsByIds = (spotIds) => {
    const idsSet = new Set(spotIds);
    return Object.values(spots).filter(spot => idsSet.has(spot.properties.id));
  };

  const getSpotsInMapExtent = () => spotsInMapExtentIds.map(id => spots[id]);

  const getSpotsWithKey = (key) => {
    return Object.values(getActiveSpotsObj()).filter(spot => !isEmpty(spot.properties[key]));
  };

  // Get all active Spots that contain a strat section
  const getSpotsWithStratSection = () => {
    return Object.values(getActiveSpotsObj()).filter(spot => spot?.properties?.sed?.strat_section);
  };

  // Any image, basemap or not
  const getSpotWithThisImage = (imageId) => {
    return Object.values(getActiveSpotsObj()).find((spot) => {
      const spotFound = spot.properties?.images?.find(image => image.id?.toString() === imageId?.toString());
      return spotFound ? spot : undefined;
    });
  };

  // Get the Spot that Contains a Specific Strat Section Given the ID of the Strat Section
  const getSpotWithThisStratSection = (stratSectionId) => {
    return Object.values(getActiveSpotsObj()).find(
      spot => spot?.properties?.sed?.strat_section?.strat_section_id?.toString() === stratSectionId?.toString());
  };

  const getVisibleSpots = () => {
    return Object.values(getActiveSpotsObj()).filter(spot => !spot.properties?.isSample);
  };

  // Select a Spot and open the map it is on, turning on its Dataset and that of the Spot holding the map if either is
  // off (the Nesting page lists Spots from every Dataset). The map is read straight off the Spot holding it, found in
  // every Dataset, because a Dataset turned on here is not active in the store until the next render.
  const handleSpotSelected = (spot) => {
    dispatch(setSelectedSpot(spot));
    const spotsToShow = [spot];

    // Set correct map for type of selected Spot
    if (isOnGeoMap(spot)) {
      if (currentImageBasemap) dispatch(setCurrentImageBasemap(undefined));
      if (stratSection) dispatch(clearedStratSection());
    }
    // The Spot holding the map is searched for in every Dataset, and the map is read straight off it, because
    // a Dataset turned on here is not active in the store until the next render
    else if (isOnImageBasemap(spot)
      && (!currentImageBasemap || currentImageBasemap.id !== spot.properties.image_basemap)) {
      const isThisImageBasemap = imageBasemap => isSameId(imageBasemap.id, spot.properties.image_basemap);
      const spotWithImageBasemap = Object.values(spots).find(s => getImageBasemapsInSpot(s).some(isThisImageBasemap));
      if (stratSection) dispatch(clearedStratSection());
      if (spotWithImageBasemap) {
        spotsToShow.push(spotWithImageBasemap);
        dispatch(setCurrentImageBasemap(getImageBasemapsInSpot(spotWithImageBasemap).find(isThisImageBasemap)));
      }
      else dispatch(setCurrentImageBasemap(undefined));
    }
    else if (isOnStratSection(spot)
      && (!stratSection || stratSection.strat_section_id !== spot.properties.strat_section_id)) {
      const spotWithStratSection = Object.values(spots).find(
        s => isSameId(s.properties?.sed?.strat_section?.strat_section_id, spot.properties.strat_section_id));
      if (currentImageBasemap) dispatch(setCurrentImageBasemap(undefined));
      if (spotWithStratSection) {
        spotsToShow.push(spotWithStratSection);
        dispatch(setStratSection(spotWithStratSection.properties.sed.strat_section));
      }
    }
    activateDatasetsWithSpots(spotsToShow);
  };

  // An image basemap or strat section is locked exactly when the Spot holding it is read only. Nothing new
  // is drawn on a locked map and no interval on it is added, edited or reordered.
  const isCurrentMapReadOnly = () => isSpotReadOnly(
    getSpotWithThisMap(currentImageBasemap?.id, stratSection?.strat_section_id));

  // Whether the map a Spot sits on is locked, which is not the same question as the Spot being read only. A
  // read only Spot on the geo map can still be copied, which is how you fork someone else's observation into
  // your own dataset; one on a locked map cannot, because the copy would land back on that map.
  const isSpotOnReadOnlyMap = spot => !isEmpty(spot)
    && isSpotReadOnly(getSpotWithThisMap(isOnImageBasemap(spot), isOnStratSection(spot)));

  // A Spot is read only when its own dataset is, and equally when any Spot that can lock it is - see
  // getSpotsThatCanLockSpot for which Spots those are and why the answer differs by map type.
  const isSpotReadOnly = (spot) => {
    // This runs once per row of a Spot list, so skip the walk entirely when nothing can be read only.
    // isEmpty stays first: the geo map passes no holding Spot, and has none to lock it
    if (isEmpty(spot) || !isAnythingReadOnly) return false;
    return getSpotsThatCanLockSpot(spot).some(lockingSpot => isSpotInReadOnlyDataset(lockingSpot.properties.id));
  };

  // Use RecentViews to move those spots to the beginning of the spotsToSort
  // Don't use viewed_timestamp as this is supposed to be removed from Spot objects. Updating viewed_timestamp
  // in slice requires entire spots object to update in redux which breaks editing a feature on the map.
  const sortSpotsByRecentlyViewed = (spotsToSort) => {
    const spotsById = new Map(spotsToSort.map(spot => [spot.properties.id, spot]));
    const recentIds = new Set(getRecentViewIds().filter(id => spotsById.has(id)));
    return [...recentIds].map(id => spotsById.get(id)).concat(spotsToSort.filter(s => !recentIds.has(s.properties.id)));
  };

  return {
    checkIsSafeDelete,
    checkSampleName,
    checkSpotName,
    copySpot,
    createRandomSpots,
    createSpot,
    deleteSamplesSplitByDataset,
    deleteSpot,
    discardSpot,
    getActiveImageBasemaps,
    getActiveIntervalSpotsOnStratSection,
    getActiveSpotsObj,
    getAllFeaturesFromSpot,
    getAllIntervalSpotsOnStratSection,
    getAllSpotsOnImageBasemap,
    getAllSpotsOnStratSection,
    getMappableSpots,
    getNewSpotName,
    getReadOnlyDeleteMessage,
    getReadOnlyReason,
    getRecentSpots,
    getRootSpot,
    getRootSpotGeoCoords,
    getSampleSpotIconSource,
    getSpotById,
    getSpotByImageId,
    getSpotGeometryIconSource,
    getSpotsByIds,
    getSpotsInMapExtent,
    getSpotsWithKey,
    getSpotsWithStratSection,
    getSpotWithThisImage,
    getSpotWithThisStratSection,
    getVisibleSpots,
    handleSpotSelected,
    isCurrentMapReadOnly,
    isOnGeoMap,
    isOnImageBasemap,
    isOnSameImageBasemap,
    isOnSameStratSection,
    isOnStratSection,
    isSpotOnReadOnlyMap,
    isSpotReadOnly,
    isStratInterval,
    sortSpotsAlphabetically,
    sortSpotsByDateCreated,
    sortSpotsByDateLastModified,
    sortSpotsByRecentlyViewed,
  };
};

export default useSpots;
