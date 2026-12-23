import {Platform} from 'react-native';

import * as Sentry from '@sentry/react-native';
import {useDispatch, useSelector} from 'react-redux';

import {APP_DIRECTORIES} from './directories.constants';
import {getPartValue, isSamePart, mergeProject, setPartValues} from './projectMerge.helpers';
import {isDatasetDeletedHere, selectPendingUploadDatasetIds} from './syncConflicts.helpers';
import {useAutoSaveNow} from './useAutoSave';
import useServerSpots from './useServerSpots';
import {DOWNLOAD_STEP} from '../../modules/connections/connections.constants';
import {
  resetSyncState,
  setConflictedProjectParts,
  setImageDownloadNeeded,
  setLocalSaveNeeded,
  setLastSyncedDatasets,
  setLastSyncedProject,
  setTransferringImages,
  updatedImageFileVersions,
} from '../../modules/connections/connections.slice';
import {
  addedProjectDownloadWarning,
  addedStatusMessage,
  clearedStatusMessages,
  failedProjectDownload,
  finishedProjectDownload,
  finishedProjectDownloadDataset,
  finishedProjectDownloadStep,
  openedProjectLoadStatusModal,
  removedLastStatusMessage,
  setIsProjectDownloadWaitingForSync,
  setIsProjectLoadSelectionModalVisible,
  setIsStatusMessagesModalVisible,
  setLoadingStatus,
  setProjectDownloadDatasets,
  setStatusMessageModalTitle,
} from '../../modules/home/home.slice';
import {selectHasUnsavedEdits} from '../../modules/home/useUnsavedEdit';
import {
  getDiscardedFileVersions,
  getDiscardedIdsWithNoServerFile,
  getImageIdsToRedownload,
  getImagesOf,
  getImageVersion,
  getServerFileVersions,
  isFileMaybeBehind,
} from '../../modules/images/imageFileVersions.helpers';
import useImages from '../../modules/images/useImages';
import {CUSTOM_MAP_SOURCES} from '../../modules/maps/custom-maps/customMaps.constants';
import {
  buildCustomMap,
  getCustomMapsAfterChange,
  stripMapboxToken,
} from '../../modules/maps/custom-maps/customMaps.helpers';
import {addedCustomMapsFromBackup} from '../../modules/maps/maps.slice';
import {
  addedDataset,
  addedDatasetFromServer,
  addedDatasets,
  addedProjectFromServer,
  normalizeProject,
  removedSampleSpotIdsToUpload,
  restoredDatasetLinks,
  setActiveDatasetsMultiple,
  setTargetDataset,
} from '../../modules/project/projects.slice';
import useProject from '../../modules/project/useProject';
import {MISSING_STRABO_USER_ID_MESSAGE, STRABOSAMPLES_LINKED_DATA_KEYS} from '../../modules/samples/samples.constants';
import {getSampleMetadata, getStraboSampleFromResponse} from '../../modules/samples/samples.helpers';
import {addedSpotsFromServer} from '../../modules/spots/spots.slice';
import {setUserData} from '../../modules/user/userProfile.slice';
import useUserProfile from '../../modules/user/useUserProfile';
import {isEmpty, isEqual, isSameId, pluralize, toError} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import {MODAL_TRANSITION_DELAY} from '../../shared/ui/modals/modal.constants';
import {store} from '../../store/ConfigureStore';
import useResetState from '../../store/useResetState';
import useDevice from '../device/useDevice';
import useServerRequests from '../network/useServerRequests';

let customMapsToSave = {};
let datasetsObjToSave = {};
let imagesDownloadedCount = 0;
let imagesFailedCount = 0;
let spotsToSave = [];

// Every caller shares the accumulators above, so a second download would reset the arrays the first is still
// filling and save a mixed set. Module scope too, since the project list, QAQC and auto-login all start downloads.
let isDownloadInFlight = false;

// Auto sync waits while a download runs, since the download replaces the project it would sync
export const isDownloadRunning = () => isDownloadInFlight;

const useDownload = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const {activeDatasetsIds, project, targetDatasetId} = useSelector(state => state.project);
  const spots = useSelector(state => state.spot.spots);
  const encodedLogin = useSelector(state => state.user.encoded_login);
  const isStatusMessagesModalVisible = useSelector(state => state.home.isStatusMessagesModalVisible);
  const {endpoint, isSelected} = useSelector(state => state.connections.databaseEndpoint);
  const connectionType = useSelector(state => state.connections.isOnline?.type);
  const isPendingImagesChanges = useSelector(state => state.connections.isPendingImagesChanges);
  const isWifiOnlyForImages = useSelector(state => state.connections.isWifiOnlyForImages);

  const {autoSaveNow} = useAutoSaveNow();
  const {doesDeviceDirectoryExist, downloadAndSaveProfileImage, downloadImageAndSave} = useDevice();
  const {doesImageExistOnDevice, gatherNeededImages} = useImages();
  const {createDataset} = useProject();
  const {clearProject} = useResetState();
  const {
    getDatasets,
    getDatasetSpots,
    getProfile,
    getProfileImage,
    getProject,
    getProjectImages,
    getStraboSample,
    testCustomMapUrl,
  } = useServerRequests();
  const {getServerSpots} = useServerSpots();
  const {getStraboUserId} = useUserProfile();

  const resetDownloadState = () => {
    customMapsToSave = {};
    datasetsObjToSave = {};
    spotsToSave = [];
    imagesDownloadedCount = 0;
    imagesFailedCount = 0;
  };

  /* Internal Functions */

  const confirmDownloadWithoutBackup = () => new Promise((resolve) => {
    alert('Backup Failed',
      'The current project could not be saved to the device. Downloading will replace it, and any changes not yet'
      + ' uploaded will be lost.',
      [
        {onPress: () => resolve(false), style: 'cancel', text: 'Cancel'},
        {onPress: () => resolve(true), style: 'destructive', text: 'Download Anyway'},
      ]);
  });

  // A sync's results are checked only against the open project's id, which a download of the same project keeps
  const waitForAutoSyncToFinish = () => new Promise((resolve) => {
    if (!store.getState().connections.isAutoSyncing) return resolve();
    const unsubscribe = store.subscribe(() => {
      if (store.getState().connections.isAutoSyncing) return;
      unsubscribe();
      resolve();
    });
  });

  // Returns which datasets to show and which takes new Spots, for initializeDownload to set once everything has arrived
  const downloadDatasets = async (selectedProject, encodedLoginScoped) => {
    try {
      const res = await getDatasets(selectedProject.id, encodedLoginScoped);
      const datasets = res?.datasets || [];
      console.log('Datasets Response:', JSON.stringify(res));
      dispatch(setProjectDownloadDatasets(datasets.map(({id, name}) => ({id, name}))));
      let isTargetDatasetCleared = false;
      let datasetSelection;

      // If same project set active and target dataset to same as before if they still exist
      if (!isEmpty(project) && project.id === selectedProject.id && datasets.length >= 1) {
        const newDatasetIds = datasets.map(d => d.id);
        const updatedActiveDatasetIds = (activeDatasetsIds || []).reduce((acc, prevActiveDatasetId) => {
          console.log('Checking if active dataset still exists:', prevActiveDatasetId);
          return newDatasetIds.includes(prevActiveDatasetId) ? [...acc, prevActiveDatasetId] : acc;
        }, []);
        const activeDatasetIds = isEmpty(updatedActiveDatasetIds) ? [datasets[0].id] : updatedActiveDatasetIds;
        // A target that is not shown would take new Spots out of sight, so the previous target is kept only if it
        // is still among the shown datasets. Otherwise there is none, and which dataset takes new Spots stays the
        // user's choice
        const isPrevTargetDatasetKept = activeDatasetIds.includes(targetDatasetId);
        datasetSelection = {activeDatasetIds, targetDatasetId: isPrevTargetDatasetKept ? targetDatasetId : undefined};
        isTargetDatasetCleared = !!targetDatasetId && !isPrevTargetDatasetKept;
      }
      else if (datasets.length >= 1) {
        datasetSelection = {activeDatasetIds: [datasets[0].id], targetDatasetId: datasets[0].id};
      }
      else {
        const newDataset = createDataset();
        datasetSelection = {activeDatasetIds: [newDataset.id], newDataset, targetDatasetId: newDataset.id};
      }
      datasetsObjToSave = Object.assign({},
        ...datasets.map(item => ({[item.id]: {...item, modified_timestamp: item.modified_timestamp || Date.now()}})));
      // One at a time, each checked off in the status modal as its Spots arrive
      for (const dataset of datasets) {
        await downloadSpots(dataset, encodedLoginScoped);
        dispatch(finishedProjectDownloadDataset(dataset.id));
      }
      // The user had a target and did not choose to drop it
      if (isTargetDatasetCleared) {
        dispatch(addedProjectDownloadWarning('The previous target dataset was removed or is turned off, so no target '
          + 'dataset is set. Choose one to add new Spots.'));
      }
      return datasetSelection;
    }
    catch (err) {
      console.error('Error getting datasets:', err);
      throw err;
    }
  };

  // A linked Sample Spot's StraboMicro and StraboExperimental data can change after it was uploaded, so fetch it
  // fresh. A sample that can't be fetched keeps what came down with its Spot. Returns how many were fetched.
  const downloadLinkedSampleData = async (encodedLoginScoped) => {
    const linkedSpots = spotsToSave.filter(
      spot => spot.properties?.isSample && !isEmpty(getSampleMetadata(spot).strabosamples_id));
    if (isEmpty(linkedSpots)) return 0;
    const straboUserId = await getStraboUserId();
    if (isEmpty(straboUserId)) {
      dispatch(addedProjectDownloadWarning(`Linked sample data wasn't downloaded. ${MISSING_STRABO_USER_ID_MESSAGE}`));
      return 0;
    }
    let fetchedCount = 0;
    for (const spot of linkedSpots) {
      const strabosamplesId = getSampleMetadata(spot).strabosamples_id;
      try {
        const strabosample = getStraboSampleFromResponse(
          await getStraboSample(strabosamplesId, straboUserId, encodedLoginScoped));
        if (isEmpty(strabosample?.id)) throw Error('No sample returned');
        STRABOSAMPLES_LINKED_DATA_KEYS.forEach((key) => {
          if (isEmpty(strabosample[key])) delete spot.properties[key];
          else spot.properties[key] = strabosample[key];
        });
        fetchedCount++;
      }
      catch (err) {
        console.warn(spot.properties.id + ': Error Downloading Linked Sample Data for', strabosamplesId, err);
      }
    }
    const failedCount = linkedSpots.length - fetchedCount;
    if (failedCount > 0) {
      dispatch(addedProjectDownloadWarning(
        `Linked sample data couldn't be downloaded for ${pluralize(failedCount, 'sample')}.`));
    }
    return fetchedCount;
  };

  // Download Project Properties, for initializeDownload to save once everything has arrived. Memo images are saved to
  // the device now, which leaves the open project untouched if the download fails.
  const downloadProject = async (selectedProject, encodedLoginScoped) => {
    try {
      console.log('Downloading Project Properties...');
      const projectResponse = await getProject(selectedProject.id, encodedLoginScoped);
      // Strip before anything downstream reads it — loadCustomMaps spreads the whole map object through.
      if (!isEmpty(projectResponse.other_maps)) {
        projectResponse.other_maps = projectResponse.other_maps.map(stripMapboxToken);
      }
      console.log('Finished Downloading Project Properties.', projectResponse);
      if (!isEmpty(projectResponse.other_maps)) await loadCustomMaps(projectResponse.other_maps);
      // Web shows memo images from the server and has no device storage to save them to
      if (Platform.OS !== 'web' && !isEmpty(projectResponse.reports)) {
        await downloadMemoImages(projectResponse.reports);
      }
      return projectResponse;
    }
    catch (err) {
      console.error('Error Downloading Project Properties.', err);
      throw err;
    }
  };

  const downloadMemoImages = async (memos) => {
    try {
      let neededImagesIds = [];
      await Promise.all(memos.map(async (memo) => {
        // Deleting a memo's last image removes its images key rather than leaving an empty list
        await Promise.all((memo.images ?? []).map(async (image) => {
          const doesExist = await doesImageExistOnDevice(image.id);
          if (!doesExist) {
            console.log(image.id + ': Need to download memo image.');
            neededImagesIds.push(image.id);
          }
          else console.log(image.id + ': Already exists on device. Not downloading.');
        }));
      }));

      if (!isEmpty(neededImagesIds)) {
        console.log('Downloading Needed Memo Images...');
        // Check path first and if it doesn't exist, then create
        await doesDeviceDirectoryExist(APP_DIRECTORIES.IMAGES);
        for (const imageId of neededImagesIds) {
          const success = await downloadImageAndSave(imageId);
          if (success) imagesDownloadedCount++;
          else imagesFailedCount++;
        }
        if (imagesFailedCount > 0) {
          dispatch(addedProjectDownloadWarning(`${pluralize(imagesFailedCount, 'memo image')} couldn't be downloaded.`));
        }
      }
    }
    catch (err) {
      dispatch(addedProjectDownloadWarning('Memo images couldn\'t be downloaded.'));
      console.warn('Error Downloading Memo Images: ' + err);
    }
  };

  const downloadSpots = async (dataset, encodedLoginScoped) => {
    try {
      const featureCollection = await getDatasetSpots(dataset.id, encodedLoginScoped);
      if (isEmpty(featureCollection) || !featureCollection.features) {
        console.log(dataset.name + ': No Spots in dataset.');
      }
      else {
        const spotsDownloaded = featureCollection.features;
        spotsToSave.push(...spotsDownloaded);
        const spotIds = Object.values(spotsDownloaded).map(spot => spot.properties.id);
        datasetsObjToSave[dataset.id] = {...datasetsObjToSave[dataset.id], spotIds: spotIds};
      }
    }
    catch (err) {
      console.error(dataset.name, ':', 'Error Downloading Spots.', err);
      throw err;
    }
  };

  // The image files needed for the Spots and memos given: those missing from the device (for the Spots), and those the
  // server has a newer file for. The server is asked only about redrawn images and files that may be behind. Each with
  // the version to record once it is saved (recordSavedFileVersions), where the server gave one: none (null) when that
  // is the version its Spot gives, which is what a file with no record is taken to be.
  const gatherImageFilesToDownload = async (spotsToSearch, memos = []) => {
    const images = getImagesOf(spotsToSearch, memos);
    const missingIds = new Set((await gatherNeededImages(spotsToSearch, {}))?.neededImagesIds ?? []);
    const isMissing = image => missingIds.has(image.id);
    const {connections: {imageFileVersions: fileVersions}, project: projectState} = store.getState();
    const isToAskAbout = image => (isMissing(image) ? !!image.modified_timestamp : isFileMaybeBehind(image, fileVersions));
    let serverImages = [];
    if (images.some(isToAskAbout)) {
      try {
        serverImages = await getProjectImages(projectState.project.id);
      }
      catch (err) {
        console.warn('Could not get the project\'s images from the server, so no newer image files were looked for', err);
      }
    }
    // A file thrown away for the server's when the server has none is kept after all, and goes up as its Spot's version
    const keptIds = getDiscardedIdsWithNoServerFile(images, fileVersions, serverImages);
    if (!isEmpty(keptIds)) dispatch(updatedImageFileVersions(Object.fromEntries(keptIds.map(id => [id, null]))));
    const serverVersions = getServerFileVersions(serverImages);
    const staleIds = getImageIdsToRedownload(images.filter(image => !isMissing(image)), fileVersions, serverVersions);
    const imageIds = [...missingIds, ...staleIds];
    const imageIdsToRecord = new Set(imageIds.map(String));
    const versionsToRecord = Object.fromEntries(images
      .filter(image => imageIdsToRecord.has(String(image.id)) && serverVersions[String(image.id)] !== undefined)
      .map((image) => {
        const serverVersion = serverVersions[String(image.id)];
        return [image.id, serverVersion === getImageVersion(image) ? null : serverVersion];
      }));
    return {imageIds, versionsToRecord};
  };

  // Whether the server may have a newer file than one here for an image of the open project
  const hasStaleImageFiles = () => {
    const {connections: {imageFileVersions}, project: projectState, spot} = store.getState();
    if (isEmpty(imageFileVersions)) return false;
    return getImagesOf(Object.values(spot.spots), projectState.project.reports)
      .some(image => isFileMaybeBehind(image, imageFileVersions));
  };

  // Records, in one go, the version of each file saved that the server gave one for (gatherImageFilesToDownload)
  const recordSavedFileVersions = (savedIds, {versionsToRecord}) => {
    const fileVersions = Object.fromEntries(savedIds.filter(id => id in versionsToRecord)
      .map(id => [id, versionsToRecord[id]]));
    if (!isEmpty(fileVersions)) dispatch(updatedImageFileVersions(fileVersions));
  };

  // A My Maps map is kept only if its tiles are found on the custom endpoint; one that isn't is left out on its own
  const loadCustomMaps = async (maps) => {
    await Promise.all(maps.map(async (map) => {
      if (!map.id) {
        console.warn('Skipping custom map with no id', map);
        return;
      }
      if (map.source === CUSTOM_MAP_SOURCES.STRABO_MY_MAPS && !isEmpty(endpoint) && isSelected) {
        if (!await testCustomMapUrl(endpoint.replace('/db', '/strabo_mymaps_check/') + map.id)) {
          console.warn(map.id + ': My Maps map not found on the custom endpoint', map);
          dispatch(addedProjectDownloadWarning(
            `The custom map ${map.title || map.id} isn't on the custom endpoint, so it wasn't loaded.`));
          return;
        }
      }
      const customMap = buildCustomMap(map, {endpoint, isSelected});
      console.log(customMap.id + ': Loaded Custom Map', customMap);
      customMapsToSave = {...customMapsToSave, [customMap.id]: customMap};
    }));
  };

  /* Exported Functions */

  // Download + merge the given server datasets' spots. Callers pass only datasets that are safe to overwrite (no
  // pending local edits). isWifiOnlyIgnored gets images on any connection, for a sync the user asked for. Something open
  // can have been edited since the sync began, and saved after this it would go over what came in, so then nothing is
  // brought in (isHeld), for a sync after it is saved or discarded. areLinksRestored says whether a dataset the user
  // brought back had its Spots go back in their tags and memos, which then has to go up.
  const applyServerDownloads = async (serverDatasetsToPull, {isWifiOnlyIgnored = false} = {}) => {
    // A download can replace the open project while this is fetching, and what was fetched belongs to the old one
    const projectId = project.id;
    const isSameProjectOpen = () => store.getState().project.project?.id === projectId;
    let areLinksRestored = false;
    if (serverDatasetsToPull.length) {
      // A Spot with images is always fetched: the server gives each image with the version of the file it has, which
      // changes once a redrawn one is uploaded, while the Spot's timestamp doesn't
      const isAlwaysFetched = spot => !isEmpty(spot.properties.images);
      const serverSpots = {};  // By dataset id
      for (const {id} of serverDatasetsToPull) {
        serverSpots[id] = await getServerSpots(id, encodedLogin, {isAlwaysFetched});
      }
      if (!isSameProjectOpen()) return;
      if (selectHasUnsavedEdits(store.getState())) return {isHeld: true};
      // Re-read live: one of these may have been edited or deleted here since it was found safe, and its Spots stay too
      const livePendingIds = selectPendingUploadDatasetIds(store.getState());
      const {deletedDatasetsToUpload} = store.getState().project;
      const datasetsToApply = serverDatasetsToPull
        .filter(({id}) => !livePendingIds.includes(String(id)) && !isDatasetDeletedHere(deletedDatasetsToUpload, id))
        .map(serverDataset => (
          {...serverDataset, modified_timestamp: serverDataset.modified_timestamp || Date.now()}));
      dispatch(addedSpotsFromServer(datasetsToApply.flatMap(({id}) => serverSpots[id])));
      // FromServer variant so the merge doesn't re-flag the dataset for sync.
      datasetsToApply.forEach(serverDataset => dispatch(
        addedDatasetFromServer({...serverDataset, spotIds: serverSpots[serverDataset.id].map(spot => spot.properties.id)})));
      // Local now matches the server for these datasets - record them as the new base.
      if (!isEmpty(datasetsToApply)) {
        dispatch(setLastSyncedDatasets(datasetsToApply));
        dispatch(setImageDownloadNeeded(true));
      }
      const datasetsBroughtBack = datasetsToApply.filter(({id}) => store.getState().project.linksOfDeletedDatasets
        .some(({datasetId}) => isSameId(datasetId, id)));
      datasetsBroughtBack.forEach(({id}) => dispatch(restoredDatasetLinks(id)));
      areLinksRestored = !isEmpty(datasetsBroughtBack);
      // Loads don't flag a device save (listenerMiddleware), but a pull lands in the open project, so save it too
      dispatch(setLocalSaveNeeded());
    }

    // Check for needed images when Spots came from the server, now or in a sync that didn't get to their images, a prior
    // attempt left some pending (retries transient failures) or the server may have a newer file than one here, which a
    // failed download leaves for the next sync. Respect wifi-only since images are large/numerous.
    if (Platform.OS !== 'web' && (isWifiOnlyIgnored || connectionType === 'wifi' || !isWifiOnlyForImages)
      && (store.getState().connections.isImageDownloadNeeded || isPendingImagesChanges || hasStaleImageFiles())) {
      try {
        // Read live: addedSpotsFromServer above isn't reflected in the `spots` selector yet.
        const {project: liveProjectState, spot} = store.getState();
        const imageFiles = await gatherImageFilesToDownload(Object.values(spot.spots), liveProjectState.project.reports);
        if (imageFiles.imageIds.length) {
          dispatch(setTransferringImages(true));
          await doesDeviceDirectoryExist(APP_DIRECTORIES.IMAGES);
          const savedIds = [];
          for (const imageId of imageFiles.imageIds) {
            if (await downloadImageAndSave(imageId)) savedIds.push(imageId);
          }
          recordSavedFileVersions(savedIds, imageFiles);
        }
        dispatch(setImageDownloadNeeded(false));
        // NOTE: don't touch isPendingImagesChanges here. That flag means "local images pending
        // UPLOAD" and is owned by the upload path. A failed download (e.g. an image referenced by
        // a spot but missing on both device and server) must not re-flag images as pending upload,
        // or the status would never clear for those orphaned references.
      }
      catch (err) {
        console.error('Auto sync: error downloading images', err);
      }
      finally {
        dispatch(setTransferringImages(false));
      }
    }

    return {areLinksRestored};
  };

  // Brings in what changed in the server's project since the last sync, merged field by field into this device's against
  // the project as it was then, so a change made on either side is kept: the server takes whatever copy it is sent
  // whole. A part changed on both sides keeps this device's value and is recorded for the user to choose between.
  // Gives whether the server lacks something of the merged project, which then has to go up, and the timestamp of the
  // server's copy (serverTimestamp), for its upload to be refused if that has changed since. Unchanged on the server
  // since the last sync, nothing comes in. Nor does it with something open edited since the sync began (isHeld), as
  // saved after this it would go over what came in, and then the project isn't to go up either.
  const mergeServerProject = async () => {
    const projectId = store.getState().project.project.id;
    const response = await getProject(projectId, encodedLogin);
    // Read once the server has answered, so an edit made meanwhile is merged too
    const {connections, project: {project: liveProject}} = store.getState();
    if (isEmpty(response) || liveProject?.id !== projectId) return {isSendNeeded: false};
    // Filled in as a project loaded here is, so a default it lacks doesn't read as a change made on the server
    const serverProject = normalizeProject(response);
    const serverTimestamp = serverProject.modified_timestamp;
    if (serverTimestamp === connections.lastSyncedProjectTimestamp) return {isSendNeeded: false, serverTimestamp};
    if (selectHasUnsavedEdits(store.getState())) return {isHeld: true};
    const {conflicts, project: merged} = mergeProject(
      {base: connections.lastSyncedProject, device: liveProject, server: serverProject});
    // Found in conflict before and not chosen between yet, so still in conflict while the two sides differ, whatever
    // the merge says: the server has had the server's value in its place since, so this device's reads as a change here
    const unresolvedParts = connections.conflictedProjectParts
      .filter(part => !conflicts.some(conflict => isSamePart(conflict, part)))
      .map(part => ({...part, device: getPartValue(liveProject, part), server: getPartValue(serverProject, part)}))
      .filter(part => !isEqual(part.device, part.server));
    const conflictedParts = [...conflicts, ...unresolvedParts];
    dispatch(setConflictedProjectParts(conflictedParts));
    const deviceMerged = setPartValues(merged, unresolvedParts, 'device');
    // What goes up carries the server's value for each part in conflict, so nothing of it is lost before the choice
    const withoutTimestamp = ({modified_timestamp, ...rest}) => rest;
    const isSendNeeded = !isEqual(withoutTimestamp(setPartValues(deviceMerged, conflictedParts, 'server')),
      withoutTimestamp(serverProject));
    // Its timestamp only moves forward. One with something the server lacks goes past the server's, as another device
    // finds a change there only by the timestamp moving: sent with the server's own, it would never be brought in there.
    const mergedProject = {
      ...deviceMerged,
      modified_timestamp: isSendNeeded ? Math.max(liveProject.modified_timestamp, serverTimestamp + 1, Date.now())
        : Math.max(liveProject.modified_timestamp, serverTimestamp),
    };
    if (!isEqual(mergedProject, liveProject)) {
      dispatch(addedProjectFromServer(mergedProject));
      // The maps shown are a copy of the project's
      if (!isEqual(mergedProject.other_maps, liveProject.other_maps)) {
        dispatch(addedCustomMapsFromBackup(getCustomMapsAfterChange(store.getState().map.customMaps, {
          databaseEndpoint: connections.databaseEndpoint,
          mapsAfter: mergedProject.other_maps,
          mapsBefore: liveProject.other_maps,
        })));
      }
      // Loads don't flag a device save (listenerMiddleware), but this one brought the server's changes
      dispatch(setLocalSaveNeeded());
    }
    // Nothing to go up, so the server's copy is what the next merge goes by, and its timestamp what tells the next sync
    // whether it changed again. One still to go up is recorded when it does.
    if (!isSendNeeded) dispatch(setLastSyncedProject(serverProject));
    return {isSendNeeded, serverTimestamp};
  };

  const downloadUserProfile = async (encodedLoginScoped = encodedLogin) => {
    try {
      let userProfileRes = await getProfile(encodedLoginScoped);

      // The server returns default_manual_measurement as an integer (1/0); coerce to a real boolean so Redux and the
      // measurement toggles never hold the numeric value.
      if ('default_manual_measurement' in userProfileRes) {
        userProfileRes.default_manual_measurement = Boolean(userProfileRes.default_manual_measurement);
      }

      // An account with nothing prepared gets no key at all, so clear any list left from the last sign-in
      userProfileRes.prepared_projects = userProfileRes.prepared_projects ?? [];

      if (Platform.OS === 'web') {
        const userProfileImageBlob = await getProfileImage(encodedLoginScoped);
        if (userProfileImageBlob) {
          const image = URL.createObjectURL(userProfileImageBlob);
          dispatch(setUserData({...userProfileRes, image: image, encoded_login: encodedLoginScoped}));
        }
        else dispatch(setUserData({...userProfileRes, encoded_login: encodedLoginScoped}));
      }
      else {
        await downloadAndSaveProfileImage(encodedLoginScoped);
        dispatch(setUserData({...userProfileRes, encoded_login: encodedLoginScoped}));
      }

      Sentry.setUser({'username': userProfileRes.name, 'email': userProfileRes.email});
    }
    catch (err) {
      // Not a no-op: the server layer rejects with plain strings and useSignIn reads err.message off this.
      throw toError(err);
    }
  };

  const initializeDownload = async (selectedProject, encodedLoginScoped = encodedLogin) => {
    if (isDownloadInFlight) return console.warn('A download is already running. Ignoring the duplicate request.');
    isDownloadInFlight = true;
    // Setup lives inside the try so the finally always reaches it; outside, a throw would strand the flag for good.
    try {
      resetDownloadState();
      if (setIsProjectLoadSelectionModalVisible) dispatch(setIsProjectLoadSelectionModalVisible(false));
      const projectName = selectedProject.name || selectedProject?.description?.project_name || 'Unknown';
      dispatch(setStatusMessageModalTitle(projectName));
      // A native modal is animating out right now — either the project-load modal (dismissed just above) or the
      // overwrite-confirm modal (closed before this ran). On iOS, presenting the status modal in the same beat runs a
      // native present and dismiss at once and trips UIViewControllerHierarchyInconsistency (Sentry STRABOSPOT-2-6JN).
      // Let it finish dismissing first.
      if (Platform.OS === 'ios') await new Promise(resolve => setTimeout(resolve, MODAL_TRANSITION_DELAY));
      // Saved before the status modal opens, so a failure's question never shows over it
      const {hasFailed} = await autoSaveNow();
      if (hasFailed && !await confirmDownloadWithoutBackup()) return false;
      dispatch(openedProjectLoadStatusModal({isDownload: true}));
      // A backup that couldn't be saved first is the one thing about it worth saying
      if (hasFailed) dispatch(addedProjectDownloadWarning('Could not save a backup of the current project to the device.'));
      // isDownloadInFlight already keeps a new sync from starting, so only one already running is waited out
      if (store.getState().connections.isAutoSyncing) {
        dispatch(setIsProjectDownloadWaitingForSync(true));
        await waitForAutoSyncToFinish();
        dispatch(setIsProjectDownloadWaitingForSync(false));
      }
      const projectResponse = await downloadProject(selectedProject, encodedLoginScoped);
      dispatch(finishedProjectDownloadStep(DOWNLOAD_STEP.PROJECT));
      const datasetSelection = await downloadDatasets(selectedProject, encodedLoginScoped);
      const linkedSampleCount = await downloadLinkedSampleData(encodedLoginScoped);
      dispatch(finishedProjectDownloadStep(DOWNLOAD_STEP.DATASETS));
      console.log('Download Complete! Spots Downloaded!');
      // A download of the open project replaces this device's copy, its image files included: each one other than the
      // server's version is thrown away for the server's, as keeping the server's copy over a conflict does
      const imagesBefore = project.id === selectedProject.id ? getImagesOf(Object.values(spots), project.reports) : [];
      // The open project is replaced only now, so a download that fails partway leaves it as it was
      if (!isEmpty(project)) clearProject();
      // Reset before loading, so a change made below (a dataset for a project with none) stays flagged
      dispatch(resetSyncState());
      dispatch(addedProjectFromServer(projectResponse));
      // Seed the base for every downloaded dataset and the project: local now matches the server exactly.
      dispatch(setLastSyncedProject(store.getState().project.project));
      dispatch(setLastSyncedDatasets(Object.values(datasetsObjToSave).filter(dataset => !isEmpty(dataset))));
      dispatch(addedSpotsFromServer(spotsToSave));
      if (Platform.OS !== 'web') {
        const discarded = getDiscardedFileVersions(imagesBefore, getImagesOf(spotsToSave, projectResponse.reports),
          store.getState().connections.imageFileVersions);
        if (!isEmpty(discarded)) dispatch(updatedImageFileVersions(discarded));
      }
      // What just came from the server is on it, so none of it waits to be uploaded - even when no project was open
      // for clearProject to clear the list with
      dispatch(removedSampleSpotIdsToUpload(spotsToSave.map(spot => spot.properties.id)));
      dispatch(addedDatasets(datasetsObjToSave));
      // Made here for a project with none, so dispatched as a change to save rather than loaded
      if (datasetSelection.newDataset) dispatch(addedDataset(datasetSelection.newDataset));
      dispatch(setActiveDatasetsMultiple(datasetSelection.activeDatasetIds));
      dispatch(setTargetDataset(datasetSelection.targetDatasetId));
      dispatch(addedCustomMapsFromBackup(customMapsToSave));
      dispatch(finishedProjectDownload({
        datasetCount: Object.keys(datasetsObjToSave).length,
        linkedSampleCount: linkedSampleCount,
        memoImageCount: imagesDownloadedCount,
        spotCount: spotsToSave.length,
      }));
      return true;
    }
    catch (err) {
      console.error('Error Initializing Download.', err);
      dispatch(failedProjectDownload(toError(err).message));
      throw err;
    }
    finally {
      isDownloadInFlight = false;
      // The status modal blocks both its exits while this is set, so it must clear on every path or it traps.
      dispatch(setLoadingStatus({view: 'modal', bool: false}));
    }
  };

  const initializeDownloadImages = async (dataset, onProgress) => {
    try {
      imagesDownloadedCount = 0;
      imagesFailedCount = 0;
      dispatch(setLoadingStatus({view: 'modal', bool: true}));
      dispatch(clearedStatusMessages());
      // Already open when started from a project load's dataset preferences, which reopening would replace
      if (!isStatusMessagesModalVisible) dispatch(setIsStatusMessagesModalVisible(true));
      dispatch(addedStatusMessage('Checking for needed images...'));
      // Read live, as a sync since the last render can have brought a Spot with a newer image
      const liveSpots = store.getState().spot.spots;
      const datasetSpots = (dataset.spotIds || []).map(id => liveSpots[id]).filter(Boolean);
      const imageFiles = await gatherImageFilesToDownload(datasetSpots);
      const neededImagesIds = imageFiles.imageIds;
      console.log('Downloading Needed Images...', neededImagesIds.length);
      dispatch(removedLastStatusMessage());
      dispatch(addedStatusMessage('Downloading Needed Images...'));
      if (!isEmpty(neededImagesIds)) {
        onProgress?.(0, neededImagesIds.length);
        await doesDeviceDirectoryExist(APP_DIRECTORIES.IMAGES);
        const savedIds = [];
        for (const imageId of neededImagesIds) {
          const success = await downloadImageAndSave(imageId);
          if (success) {
            imagesDownloadedCount++;
            savedIds.push(imageId);
          }
          else imagesFailedCount++;
          onProgress?.(imagesDownloadedCount, neededImagesIds.length);
          console.log('New/Modified Images Saved: ' + imagesDownloadedCount + '/'
            + neededImagesIds.length + ' Failed Images: ' + imagesFailedCount + '/' + neededImagesIds.length);
          dispatch(removedLastStatusMessage());
          dispatch(addedStatusMessage('New/Modified Images Saved: '
            + imagesDownloadedCount + '/' + neededImagesIds.length + '\n'
            + 'Failed Images: ' + imagesFailedCount + '/' + neededImagesIds.length));
        }
        recordSavedFileVersions(savedIds, imageFiles);
        dispatch(removedLastStatusMessage());
        if (imagesFailedCount > 0) {
          dispatch(addedStatusMessage('Finished downloading images but with failures.\n'
            + 'Downloaded Images: ' + imagesDownloadedCount + '/' + neededImagesIds.length + '\n'
            + 'Failed Images: ' + imagesFailedCount + '/' + neededImagesIds.length));
        }
        else {
          dispatch(addedStatusMessage('Finished downloading images: ' + imagesDownloadedCount + '/'
            + neededImagesIds.length));
          dispatch(addedStatusMessage('\nAll needed images have been downloaded for this dataset'));
        }
      }
    }
    catch (err) {
      dispatch(removedLastStatusMessage());
      dispatch(addedStatusMessage('Error Downloading Images!'));
      dispatch(addedStatusMessage('Complete!'));
      console.warn('Error Downloading Images: ' + err);
    }
    finally {
      // A dataset needing no images used to skip this, leaving the status modal open with no way out.
      dispatch(setLoadingStatus({view: 'modal', bool: false}));
    }
  };

  return {
    applyServerDownloads,
    downloadUserProfile,
    initializeDownload,
    initializeDownloadImages,
    mergeServerProject,
  };
};

export default useDownload;
