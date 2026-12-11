import {Linking, Platform} from 'react-native';

import * as turf from '@turf/turf';
import {useToast} from 'react-native-toast-notifications';
import {useDispatch, useSelector, useStore} from 'react-redux';

import {SAMPLE_LOCATION_KEY, STRABOSAMPLES_LINKED_DATA_KEYS} from './samples.constants';
import {
  getLinkedSample,
  getSampleMetadata,
  getSampleParent,
  getSamplesWithout,
  getStraboSampleLocation,
  getUnlinkedSample,
  isSampleStub,
} from './samples.helpers';
import {SAMPLES_PATHS} from '../../services/network/urls.constants';
import useServerRequests from '../../services/network/useServerRequests';
import {isEmpty} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {hasValidCoords} from '../maps/maps.helpers';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';
import {PAGE_KEYS} from '../page/pageKeys.constants';
import {getDatasetOwnerId} from '../project/projects.helpers';
import {addedNewSpotIdToDataset, addedSampleSpotIdToUpload} from '../project/projects.slice';
import useProject from '../project/useProject';
import {isOnGeoMap} from '../spots/spots.helpers';
import {
  clearedSelectedSpots,
  editedOrCreatedSpot,
  editedSpotProperties,
  setSelectedAttributes,
  setSelectedSpot,
} from '../spots/spots.slice';
import useSpots from '../spots/useSpots';
import useTags from '../tags/useTags';
import useUserProfile from '../user/useUserProfile';

const useSamples = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const reduxStore = useStore();
  const datasets = useSelector(state => state.project.datasets);
  const encodedLogin = useSelector(state => state.user?.encoded_login);
  const projectOwnerId = useSelector(state => state.project.project?.owner_straboUserId);
  const sampleSpotIdsToUpload = useSelector(state => state.project.sampleSpotIdsToUpload);
  const selectedAttributes = useSelector(state => state.spot.selectedAttributes);
  const selectedSpot = useSelector(state => state.spot.selectedSpot);
  const spots = useSelector(state => state.spot.spots);
  const straboUserId = useSelector(state => state.user?.straboUserId);
  const {getDatasetIdFromSpotId, getTargetDatasetFromId} = useProject();
  const {getSignedInWebUrl} = useServerRequests();
  const {deleteSpot, getRootSpotGeoCoords, isSpotReadOnly} = useSpots();
  const {deleteFeatureTags} = useTags();
  const {getStraboUserId} = useUserProfile();
  const toast = useToast();

  /* Internal Functions */

  // A Sample Spot sits on the geo map, so it needs real world coordinates. A parent on an image basemap or strat
  // section has none of its own to give - its geometry is pixels - so fall back to the Spot holding that map, as
  // createSpot does. Undefined when there is no location to be had, which the notebook offers two ways to set.
  const getSampleGeometry = (parentSpot) => {
    const {image_basemap, lat, lng, strat_section_id} = parentSpot.properties;
    if (!isEmpty(lng) && !isEmpty(lat)) return turf.point([lng, lat]).geometry;
    if (!isOnGeoMap(parentSpot)) {
      const geoCoords = getRootSpotGeoCoords(image_basemap, strat_section_id);
      if (!geoCoords) return undefined;
      return turf.point(geoCoords).geometry;
    }
    if (!hasValidCoords(parentSpot)) return undefined;
    return parentSpot.geometry.type === 'Point' || parentSpot.geometry.type === 'LineString' ? parentSpot.geometry
      : turf.centroid(parentSpot).geometry;
  };

  // Replace the selected sample's record: the one a rich sample holds, or the one open on its parent Spot
  const saveSelectedSample = (editedSample) => {
    if (selectedSpot.properties.isSample) {
      dispatch(editedSpotProperties({field: PAGE_KEYS.SAMPLES, value: [editedSample]}));
      // A Sample Spot is named after its sample, as when the sample form is saved
      if (editedSample.sample_id_name && selectedSpot.properties.name !== editedSample.sample_id_name) {
        dispatch(editedSpotProperties({field: 'name', value: editedSample.sample_id_name}));
      }
    }
    else {
      const samples = (selectedSpot.properties[PAGE_KEYS.SAMPLES] || [])
        .map(s => s.id === editedSample.id ? editedSample : s);
      dispatch(editedSpotProperties({field: PAGE_KEYS.SAMPLES, value: samples}));
      dispatch(setSelectedAttributes([editedSample]));
    }
    // Linking and unlinking change the sample as the server has it, so its IGSN page waits for an upload, as after a
    // save from the sample form
    if (Platform.OS !== 'web') dispatch(addedSampleSpotIdToUpload(selectedSpot.properties.id));
  };

  // Keep what StraboMicro and StraboExperimental hold for a linked sample on its Sample Spot, or clear it when none
  const setLinkedData = (spotId, strabosample = {}) => STRABOSAMPLES_LINKED_DATA_KEYS.forEach(
    key => dispatch(editedSpotProperties({field: key, value: strabosample[key], spotId: spotId})),
  );

  /* Exported Functions */

  // Create new Sample Spot
  // The geometry is the parent's location unless one is given, as it is when linking takes StraboSamples'
  const createRichSample = (spot, selectedSample, sampleImages = [], geometry = getSampleGeometry(spot)) => {
    // Every way in already hides itself for a read only Spot - whether its own dataset is read only or a Spot that
    // can lock it is, such as the one holding the map it sits on. Refuse here too rather than rely on the UI alone.
    if (isSpotReadOnly(spot)) {
      toast.show('This Spot is read only, so a Sample can\'t be added to it.', {placement: 'top', type: 'warning'});
      return;
    }
    // A Sample is taken from a Spot, never from another Sample, and no way in offers one. Refused here too, so a
    // Sample Spot missing its own record can't end up with a Sample nested under it instead.
    if (spot.properties.isSample) {
      toast.show('A Sample can\'t be added to another Sample.', {placement: 'top', type: 'warning'});
      return;
    }
    // The Sample Spot goes in its parent's dataset, which needn't be the target - the target may have been switched
    // since the parent was made. The target is only the fallback for a parent not yet in any dataset. Nowhere to
    // file it without either, so stop before anything is created rather than leaving one behind in no dataset.
    const datasetId = getDatasetIdFromSpotId(spot.properties.id) ?? getTargetDatasetFromId()?.id;
    if (isEmpty(datasetId)) {
      toast.show('No Target Dataset. A target dataset needs to be set before creating a Sample.',
        {placement: 'top', type: 'warning'});
      return;
    }
    // A sample already on the parent Spot is a legacy sample being converted, so it was created with that Spot and
    // keeps the parent's created date. A brand new sample isn't on the parent Spot yet, so it gets today's date.
    const isConvertingLegacySample = spot.properties[PAGE_KEYS.SAMPLES]?.some(s => s.id === selectedSample.id);
    let d = isConvertingLegacySample && spot.properties.date ? new Date(spot.properties.date) : new Date(Date.now());
    d.setMilliseconds(0);

    const newEnrichedSample = {
      geometry: geometry,
      properties: {
        date: d.toISOString(),
        id: selectedSample.id,
        isSample: true,
        modified_timestamp: Date.now(),
        name: selectedSample.sample_id_name,
        samples: [selectedSample],
        time: d.toISOString(),
        ...(sampleImages.length > 0 && {images: sampleImages}),
      },
      type: 'Feature',
    };

    console.log('Creating new Enriched Sample:', newEnrichedSample);
    dispatch(addedNewSpotIdToDataset({datasetId: datasetId, spotId: newEnrichedSample.properties.id}));
    dispatch(editedOrCreatedSpot(newEnrichedSample));
    if (Platform.OS !== 'web') dispatch(addedSampleSpotIdToUpload(newEnrichedSample.properties.id));

    // Modify current sample in Spot object to only have id of new Sample Spot
    let editedSample = {id: selectedSample.id};
    let samplesCopy = JSON.parse(JSON.stringify(spot.properties[PAGE_KEYS.SAMPLES] || []));
    console.log('Saving Sample data', editedSample, 'to Spot samples:', samplesCopy);
    const i = samplesCopy.findIndex(f => f.id === selectedSample.id);
    if (i === -1) samplesCopy.push(editedSample);
    else samplesCopy.splice(i, 1, editedSample);
    const spotId = spot.properties.id;
    dispatch(editedSpotProperties({field: PAGE_KEYS.SAMPLES, value: samplesCopy, spotId: spotId}));

    dispatch(setSelectedSpot(newEnrichedSample));
    dispatch(setNotebookPageVisible(PAGE_KEYS.OVERVIEW));
    return newEnrichedSample;
  };

  // A legacy sample is a record on the selected Spot, so only the record is taken out, as its own page's Delete does.
  // Its tags go with it, and clearing the selected attributes closes its page.
  const deleteLegacySample = (sampleToDelete) => {
    if (isSpotReadOnly(selectedSpot)) {
      toast.show('This Spot is read only, so its Sample can\'t be deleted.', {placement: 'top', type: 'warning'});
      return;
    }
    console.log('Deleting legacy Sample', sampleToDelete, 'from Spot', selectedSpot);
    const updatedSamples = getSamplesWithout(selectedSpot, [sampleToDelete.id]);
    dispatch(
      editedSpotProperties({field: PAGE_KEYS.SAMPLES, value: updatedSamples, spotId: selectedSpot.properties.id}));
    deleteFeatureTags([sampleToDelete]);
    dispatch(setSelectedAttributes([]));
  };

  // The parent's stub is only taken off once the sample is gone. deleteSpot refuses when a read only dataset holds
  // either of them, and the parent then has to be left as it is. The parent is found as deleteSpot's read only check
  // finds it, so the Spot it guards is the one edited, even when that parent is itself a sample.
  const deleteRichSample = (sampleToDelete) => {
    const parentSpot = getSampleParent(sampleToDelete, spots);
    console.log('Deleting Sample', sampleToDelete, 'from Spot', parentSpot);
    if (!deleteSpot(sampleToDelete)) return;
    if (parentSpot) {
      const updatedSamples = getSamplesWithout(parentSpot, [sampleToDelete.properties.id]);
      let updatedParentSpot = JSON.parse(JSON.stringify(parentSpot));
      if (isEmpty(updatedSamples)) delete updatedParentSpot.properties[PAGE_KEYS.SAMPLES];
      else updatedParentSpot.properties[PAGE_KEYS.SAMPLES] = updatedSamples;
      dispatch(
        editedSpotProperties({field: PAGE_KEYS.SAMPLES, value: updatedSamples, spotId: parentSpot.properties.id}));
      dispatch(setSelectedSpot(updatedParentSpot));
      dispatch(setNotebookPageVisible(PAGE_KEYS.OVERVIEW));
    }
    else dispatch(clearedSelectedSpots());
  };

  // The selected sample's record, whether it is a rich sample or a sample kept on its parent Spot
  // A stub on a parent Spot is not a sample of its own, so it is never given back to be linked: filling it in would
  // turn it into a second sample record on the server.
  const getSelectedSample = () => {
    if (selectedSpot.properties?.isSample) return getSampleMetadata(selectedSpot);
    // Read back off the Spot, which holds the sample as last saved, rather than the copy taken when it was opened
    const sample = selectedSpot.properties?.[PAGE_KEYS.SAMPLES]?.find(s => s.id === selectedAttributes?.[0]?.id)
      ?? selectedAttributes?.[0];
    return sample && !isSampleStub(sample) ? sample : undefined;
  };

  // Where the selected sample is: its own Spot's geometry, or for one kept on its parent Spot, the geometry it would
  // be given as a Sample Spot of its own
  const getSelectedSampleGeometry = () => selectedSpot.properties?.isSample ? selectedSpot.geometry
    : getSampleGeometry(selectedSpot);

  // Link the selected sample, taking the StraboSamples values for the keys picked. Linking adds data to the sample, so
  // one kept on its parent Spot is made a Sample Spot of its own with the linked record. False if it could not be.
  // The StraboSamples location is taken too if picked, which moves the Sample Spot there.
  // Unlink every other sample in the project linked to this StraboSamples sample. The server keeps only one Field
  // sample's link, so linking one sample moves the link to it. Each Spot changed waits for an upload, like the one
  // linked. Read from the store, as the link just made may have changed a Spot since this render.
  const unlinkOtherSamplesLinkedTo = (strabosamplesId, fieldSampleId) => Object.values(reduxStore.getState().spot.spots)
    .forEach((spot) => {
    const samples = spot.properties?.[PAGE_KEYS.SAMPLES] || [];
    if (!samples.some(sample => sample.strabosamples_id === strabosamplesId && sample.id !== fieldSampleId)) return;
    const spotId = spot.properties.id;
    const editedSamples = samples.map(sample => sample.strabosamples_id === strabosamplesId
      && sample.id !== fieldSampleId ? getUnlinkedSample(sample) : sample);
    dispatch(editedSpotProperties({field: PAGE_KEYS.SAMPLES, value: editedSamples, spotId: spotId}));
    if (spot.properties.isSample) setLinkedData(spotId);
    if (Platform.OS !== 'web') dispatch(addedSampleSpotIdToUpload(spotId));
    });

  // What StraboMicro and StraboExperimental hold for the sample is kept on the Sample Spot, beside the sample record
  // rather than in it, so it isn't sent back as part of the Field sample.
  const linkSample = (strabosample, keysToTake = []) => {
    const linkedSample = getLinkedSample(getSelectedSample(), strabosample, keysToTake);
    const location = keysToTake.includes(SAMPLE_LOCATION_KEY) && getStraboSampleLocation(strabosample);
    const geometry = location ? turf.point(location).geometry : getSelectedSampleGeometry();
    if (selectedSpot.properties.isSample) {
      // The geometry goes first, so the sample saved after it is saved onto the Spot as moved
      if (location) dispatch(editedOrCreatedSpot({...selectedSpot, geometry: geometry}));
      saveSelectedSample(linkedSample);
    }
    else if (!createRichSample(selectedSpot, linkedSample, [], geometry)) return false;
    // A rich sample's Spot shares the sample's id. Any key the sample no longer has is cleared from a relink.
    setLinkedData(linkedSample.id, strabosample);
    unlinkOtherSamplesLinkedTo(linkedSample.strabosamples_id, linkedSample.id);
    return true;
  };

  // strabospot.org keeps a sample's page under whoever owns the dataset holding the Spot it is uploaded with, which in
  // a shared project may not be the user: a collaborator viewing an IGSN, or the project owner viewing one in a
  // collaborator's dataset. A dataset saved before the server sent its owner falls back to the project's, and with
  // neither known it is the user's own.
  const getSampleOwnerId = spotId => getDatasetOwnerId(datasets?.[getDatasetIdFromSpotId(spotId)], projectOwnerId);

  // strabospot.org keeps a sample linked to StraboSamples under the StraboSamples id, not the Field sample's own id.
  // The sample is found on its own Sample Spot, or for one kept on its parent, on the Spot holding it.
  const getSamplePageId = (sampleId, uploadSpotId) => {
    const sample = spots?.[sampleId]?.properties?.isSample ? getSampleMetadata(spots[sampleId])
      : spots?.[uploadSpotId]?.properties?.samples?.find(s => s.id === sampleId);
    return isEmpty(sample?.strabosamples_id) ? sampleId : sample.strabosamples_id;
  };

  // Opened signed in, so the user isn't asked to sign in to the website again
  const openSampleUrl = async (sampleId, ownerId, uploadSpotId) => {
    const pageId = getSamplePageId(sampleId, uploadSpotId);
    const samplePath = `${SAMPLES_PATHS.WEB_SAMPLE_PATH}${encodeURIComponent(ownerId)}/${encodeURIComponent(pageId)}`;
    Linking.openURL(await getSignedInWebUrl(samplePath));
  };

  // IGSNs are minted and sent to SESAR on strabospot.org, which can only work from what has been uploaded there.
  // A guest has no account to upload to. A legacy sample is saved, and so uploaded, as part of its parent Spot, so
  // pass that Spot's id as uploadSpotId.
  const openSamplePage = async (sampleId, startUpload, uploadSpotId = sampleId) => {
    if (!encodedLogin || sampleSpotIdsToUpload.includes(uploadSpotId)) {
      alert('Upload Project First',
        'This sample, or its latest changes, is not on your StraboSpot account yet. Upload the project to your '
        + 'account first.',
        [{text: 'Not Now', style: 'cancel'}, {text: 'Upload', onPress: startUpload}]);
      return;
    }
    const datasetOwnerId = getSampleOwnerId(uploadSpotId);
    const ownerId = isEmpty(datasetOwnerId) ? await getStraboUserId() : datasetOwnerId;
    if (ownerId) await openSampleUrl(sampleId, ownerId, uploadSpotId);
    else {
      alert('Sample Page Unavailable',
        'Your StraboSpot account details could not be loaded. Check your connection and try again.');
    }
  };

  // After an upload, so the user's id is already loaded for when the dataset's owner isn't known
  const openUploadedSamplePage = async (sampleId, uploadSpotId = sampleId) => {
    const datasetOwnerId = getSampleOwnerId(uploadSpotId);
    await openSampleUrl(sampleId, isEmpty(datasetOwnerId) ? straboUserId : datasetOwnerId, uploadSpotId);
  };

  const unlinkSample = () => {
    saveSelectedSample(getUnlinkedSample(getSelectedSample()));
    if (selectedSpot.properties.isSample) setLinkedData(selectedSpot.properties.id);
  };

  return {
    createRichSample,
    deleteLegacySample,
    deleteRichSample,
    getSelectedSample,
    getSelectedSampleGeometry,
    linkSample,
    openSamplePage,
    openUploadedSamplePage,
    unlinkSample,
  };
};

export default useSamples;
