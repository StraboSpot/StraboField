import {useState} from 'react';
import {Platform} from 'react-native';

import {activateKeepAwake, deactivateKeepAwake} from '@sayem314/react-native-keep-awake';
import {useDispatch, useSelector} from 'react-redux';

import {useAutoSaveNow} from './useAutoSave';
import useUploadImages from './useUploadImages';
import {setSpotsUploadedTimestamp} from '../../modules/connections/connections.slice';
import {addedStatusMessage} from '../../modules/home/home.slice';
import {stripMapboxTokenFromProject} from '../../modules/maps/custom-maps/customMaps.helpers';
import {isDatasetReadOnly} from '../../modules/project/projects.helpers';
import {
  addedProjectFromServer,
  deletedSpotIdFromDataset,
  removedSampleSpotIdsToUpload,
  setIsImageTransferring,
} from '../../modules/project/projects.slice';
import useProject from '../../modules/project/useProject';
import {getTimestampFromId, isEmpty, toError} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {store} from '../../store/ConfigureStore';
import useServerRequests from '../network/useServerRequests';

let projectUploadStatus = {};

const useUpload = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const project = useSelector(state => state.project.project);
  const user = useSelector(state => state.user);

  const {autoSaveNow} = useAutoSaveNow();
  const {checkValidDateTime} = useProject();
  const {
    addDatasetToProject,
    deleteAllSpotsInDataset,
    updateDataset,
    updateDatasetSpots,
    updateProfile,
    updateProject,
    uploadWebImage,
  } = useServerRequests();
  const {initializeImageUpload} = useUploadImages();

  /* Local State */

  // Kept apart from uploadStatusMessage, which each upload step replaces
  const [backupStatusMessage, setBackupStatusMessage] = useState('');
  const [uploadStatusMessage, setUploadStatusMessage] = useState('');

  /* Internal Functions */

  const uploadDataset = async (dataset) => {
    try {
      // Another user's dataset is theirs to upload, even where the server would take it
      if (!isDatasetReadOnly(dataset, store.getState().user.straboUserId)) {
        setUploadStatusMessage(`Uploading dataset ${dataset.name}...`);
        let datasetCopy = JSON.parse(JSON.stringify(dataset));
        delete datasetCopy.spotIds;
        delete datasetCopy.images;  // No longer written, but datasets stored before then still carry it
        const resJSON = await updateDataset(datasetCopy);
        if (resJSON.modified_on_server && !resJSON.isReadOnly) {
          console.log(dataset.name + ': Dataset that was uploaded:', resJSON);
          await addDatasetToProject(project.id, dataset.id);
          setUploadStatusMessage(`Finished uploading dataset ${dataset.name}...`);
          await uploadSpots(dataset);
        }
        else {
          // Rejected: the server copy is newer, so it was not overwritten.
          setUploadStatusMessage(`Dataset ${dataset.name} has a newer copy on the server and was not overwritten.`);
        }
      }
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Dataset Properties...', err);
      throw toError(err);
    }
  };

  // Upload Spots
  const uploadSpots = async (dataset) => {
    // Read live, like the datasets in uploadDatasets: a copy from the last render can belong to the project open
    // before, and match none of these ids. Matched as strings, since a numeric id can arrive as one.
    const spotIds = dataset.spotIds || [];
    const idsSet = new Set(spotIds.map(String));
    const datasetSpots = Object.values(store.getState().spot.spots)
      .filter(spot => idsSet.has(String(spot.properties.id)));
    datasetSpots.forEach(spotValue => checkValidDateTime(spotValue));
    try {
      // Only a dataset with no Spots of its own empties its copy on the server. One whose Spots are all missing from
      // the device would otherwise delete every one of them there too.
      if (isEmpty(spotIds)) {
        setUploadStatusMessage('There are no spots to upload.');
        await deleteAllSpotsInDataset(dataset.id);
      }
      else if (isEmpty(datasetSpots)) {
        throw Error(`None of the ${spotIds.length} Spots in ${dataset.name} were found on this device, so the`
          + ' upload stopped and its Spots on the server were left as they are.');
      }
      else {
        const spotCollection = {
          type: 'FeatureCollection',
          features: Object.values(datasetSpots),
        };
        console.log(dataset.name + ': Uploading Spots...', spotCollection);
        setUploadStatusMessage(`Uploading ${dataset.name} spots...`);
        await updateDatasetSpots(dataset.id, spotCollection);
        // A Spot edited again while it was going up still has changes the server has not seen
        const liveSpots = store.getState().spot.spots;
        const uploadedSpotIds = datasetSpots
          .filter(spot => liveSpots[spot.properties.id]?.properties.modified_timestamp
            === spot.properties.modified_timestamp)
          .map(spot => spot.properties.id);
        dispatch(removedSampleSpotIdsToUpload(uploadedSpotIds));
        dispatch(setSpotsUploadedTimestamp(Date.now()));
        setUploadStatusMessage(`Finished uploading ${dataset.name} spots.`);
      }
    }
    catch (err) {
      console.error(dataset.name + ': Error Uploading Project Spots.', err);
      setUploadStatusMessage(`${dataset.name}: Error Uploading Spots.\n\n ${err}\n`);
      // The server rejects a spot that belongs to two datasets; drop it from this one and let the user retry.
      const errMsg = typeof err === 'string' ? err : (err?.message ?? String(err));
      if (errMsg.startsWith('Spot(s) already exist in another dataset')) {
        const spotId = parseInt(errMsg.split(')')[1].split('(')[1].split(')')[0], 10);
        dispatch(deletedSpotIdFromDataset({datasetId: dataset.id, spotId: spotId}));
        alert('Fixed Spot in Another Dataset Error',
          'Spot removed from ' + dataset.name + '. Please try uploading again.');
      }
      throw toError(err);
    }
  };

  /* Exported Functions */

  const initializeUpload = async () => {
    activateKeepAwake();
    try {
      console.log('Initializing Upload...');
      await uploadProject();
      await uploadDatasets();
      if (Platform.OS !== 'web') {
        const imageStatus = await initializeImageUpload();
        projectUploadStatus = {...projectUploadStatus, images: imageStatus};
        dispatch(setIsImageTransferring(false));
      }
      return projectUploadStatus;
    }
    catch (err) {
      dispatch(addedStatusMessage(`\nUpload Failed!\n\n ${err}`));
      console.error('Upload Failed!', err);
      throw toError(err);
    }
    finally {
      // Release the wake lock on every path. A throw here used to skip it, leaving the screen awake indefinitely.
      deactivateKeepAwake();
    }
  };

  // Upload the given datasets sequentially (server can't handle parallel dataset writes)
  const uploadDatasetsSequentially = async (datasets, label) => {
    if (!datasets.length) {
      console.log('No Datasets Found.');
      return true;
    }
    setUploadStatusMessage(`Uploading ${datasets.length} ${label}datasets...\n`);
    for (const dataset of datasets) {
      await uploadDataset(dataset);
    }
    projectUploadStatus = {...projectUploadStatus, datasets: 'uploaded'};
    console.log('Completed uploading datasets!');
    setUploadStatusMessage(
      `Finished uploading ${datasets.length} ${label}Dataset${datasets.length === 1 ? '!' : 's!'}\n`);
    return true;
  };

  // Upload all datasets in the project
  const uploadDatasets = () =>
    uploadDatasetsSequentially(Object.values(store.getState().project.datasets), '');

  const uploadFromWeb = async (imageId, imageFile) => {
    try {
      dispatch(setIsImageTransferring(true));
      let formData = new FormData();
      formData.append('name', imageFile.name);
      formData.append('image_file', imageFile);
      formData.append('id', imageId);
      formData.append('modified_timestamp', getTimestampFromId(imageId));  // A new image, made when its id was

      const res = await uploadWebImage(formData, user.encoded_login);
      console.log('Image Upload Res', res);
      return res;
    }
    catch (err) {
      console.error('Error Uploading Image:', err);
      dispatch(setIsImageTransferring(false));
      throw err;
    }
  };

  const uploadProfile = async (userValues) => {
    try {
      // The server echoes default_manual_measurement back as an integer (1/0); normalize to a real boolean so the
      // JSON payload sends true/false rather than the numeric value that came down on the last download.
      const userValuesToUpload = 'default_manual_measurement' in userValues
        ? {...userValues, default_manual_measurement: Boolean(userValues.default_manual_measurement)}
        : userValues;
      console.log('Uploading Profile...', userValuesToUpload);
      await updateProfile(userValuesToUpload);
    }
    catch (err) {
      console.error('Error uploading profile:', err);
      throw Error('Error uploading profile:', err);
    }
  };

  // Upload Project Properties
  const uploadProject = async () => {
    // Every upload starts here, so save to the device first
    setBackupStatusMessage('');
    setUploadStatusMessage('Saving the project to the device...');
    const {hasFailed, hasSaved} = await autoSaveNow();
    if (hasSaved) setBackupStatusMessage('Saved a backup of the current project to the device.');
    if (hasFailed) setBackupStatusMessage('Could not save a backup of the current project to the device.');
    // Read live from the store: an async caller (e.g. trySync) can close over a stale `project`
    // snapshot, which would make uploadedTimestamp mismatch the live store and never clear the flag.
    // Strip on the way out too: a project loaded before custom maps stopped storing the token still carries it.
    const liveProject = stripMapboxTokenFromProject(store.getState().project.project);
    console.log(`Uploading ${liveProject.description.project_name} Properties...`);
    setUploadStatusMessage(`Uploading ${liveProject.description.project_name} Properties...`);
    // console.log('Uploading Project JSON', JSON.stringify(liveProject));
    const uploadedTimestamp = liveProject.modified_timestamp;
    const uploadProjectResponse = await updateProject(liveProject);
    console.log('Response Project JSON', JSON.stringify(uploadProjectResponse));

    // /project gives no accept/reject signal; acceptance = server echoed back our timestamp.
    const isAccepted = !isEmpty(uploadProjectResponse)
      && uploadProjectResponse.modified_timestamp === uploadedTimestamp;
    // Skip acting on the response if a newer local edit landed mid-flight (already flagged for sync, retries next cycle).
    const noNewerLocalEdit = store.getState().project.project.modified_timestamp === uploadedTimestamp;

    if (isAccepted && noNewerLocalEdit) {
      // Apply server-merged data (tags, memos, templates) back.
      dispatch(addedProjectFromServer(uploadProjectResponse));
    }
    setUploadStatusMessage(`Finished uploading ${liveProject.description.project_name} Properties.`);
    return true;
  };

  return {
    backupStatusMessage,
    initializeUpload,
    uploadDatasets,
    uploadFromWeb,
    uploadProfile,
    uploadProject,
    uploadStatusMessage,
  };
};

export default useUpload;
