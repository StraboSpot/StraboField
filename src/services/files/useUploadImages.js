import {useDispatch, useSelector} from 'react-redux';

import {APP_DIRECTORIES} from './directories.constants';
import {getImageIds, getImageIdsToUpload} from './files.helpers';
import {
  endedImageUpload,
  finishedImageUpload,
  setTransferringImages,
  startedImageUpload,
  updatedImageUploadPercent,
} from '../../modules/connections/connections.slice';
import {addedStatusMessage, clearedStatusMessages, setIsProgressModalVisible} from '../../modules/home/home.slice';
import {getImagesOf} from '../../modules/images/imageFileVersions.helpers';
import {getLocalImageURI} from '../../modules/images/imageURIs.helpers';
import useImageSize from '../../modules/images/useImageSize';
import {setIsImageTransferring} from '../../modules/project/projects.slice';
import {getTimestampFromId, isEmpty, toError} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import useDevice from '../device/useDevice';
import useServerRequests from '../network/useServerRequests';

const useUploadImages = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const projectId = useSelector(state => state.project.project.id);
  const user = useSelector(state => state.user);

  const {deleteTempImagesFolder, doesDeviceDirExist, getSizeOnDevice} = useDevice();
  const {resizeImageForUpload} = useImageSize();
  const {getProjectImages, uploadImage, verifyImagesExistence} = useServerRequests();

  /* Internal Functions */

  // The server keeps modified_timestamp as sent, so it is when the image last changed, not when it was uploaded.
  // onProgress, if given, hears how far along the file is, from 0 to 1.
  const doUploadImage = async (imageId, imageUri, modifiedTimestamp, isProfileImage, onProgress) => {
    try {
      console.log(': Uploading Image', imageId, '...');

      let formdata = new FormData();
      formdata.append('image_file', {uri: imageUri, name: 'image.jpg', type: 'image/jpeg'});
      formdata.append('id', imageId);
      formdata.append('modified_timestamp', modifiedTimestamp);
      const res = await uploadImage(formdata, isProfileImage, onProgress);
      console.log('Image Upload Res', res);
      console.log(': Finished Uploading Image', imageId);
    }
    catch (err) {
      throw new Error(`Error uploading image ${imageId}: ${toError(err).message}`);
    }
  };

  // The images of the Spots in conflict, and of those in a dataset in conflict, wait for the user's choice. Kept from the
  // server, the file here is the one not kept, and sent first, the server would have it as the newer version.
  const getImageIdsInConflict = ({connections, project, spot}) => {
    const spotIds = [
      ...connections.conflictedSpots.map(conflict => conflict.spotId),
      ...connections.conflictedDatasetIds.flatMap(datasetId => project.datasets[datasetId]?.spotIds ?? []),
    ];
    return new Set(spotIds.flatMap(spotId => spot.spots[spotId]?.properties.images ?? []).map(image => String(image.id)));
  };

  // A redrawn image keeps its id, so only the timestamps projectImages gives can tell its new file from the old one.
  // verifyImages answers by id alone, but looks for the file itself: it checks the images projectImages does not say
  // are needed, and all of them on a server without projectImages, as a custom endpoint may be, where a redrawn image
  // already uploaded is not sent again.
  const getImageIdsNeededOnServer = async (images) => {
    let serverImages;
    try {
      serverImages = await getProjectImages(projectId);
    }
    catch (err) {
      console.warn('Could not get the project\'s images from the server, so checking them by id', err);
      return verifyImagesExistence(getImageIds(images), user.encoded_login);
    }
    const {imageIdsToUpload, imageIdsToVerify} = getImageIdsToUpload(images, serverImages);
    if (isEmpty(imageIdsToVerify)) return imageIdsToUpload;
    const missingImageIds = await verifyImagesExistence(imageIdsToVerify, user.encoded_login);
    return [...imageIdsToUpload, ...missingImageIds];
  };

  // The percent of the whole batch gone up, by bytes, kept to whole steps, as the upload reports far more often than
  // that shows
  const reportBatchPercent = (totalBytes) => {
    let lastPercent = 0;
    return (bytesSent) => {
      const percent = totalBytes > 0 ? Math.min(100, Math.floor(bytesSent / totalBytes * 100)) : 0;
      if (percent === lastPercent) return;
      lastPercent = percent;
      dispatch(updatedImageUploadPercent(percent));
    };
  };

  // Their progress is in the connections slice, so whatever shows it sees the same upload, the Sync button's or auto
  // sync's. Each is resized first, so the bytes of the whole batch are known before any goes up, and the percent is of
  // those bytes. One that fails counts as done, so the batch still ends at 100%.
  const uploadImages = async (imagesToUpload) => {
    if (imagesToUpload.length === 0) {
      await deleteTempImagesFolder();
      dispatch(setIsProgressModalVisible(false));
      return;
    }
    let imagesUploadedCount = 0;
    let imagesUploadFailedCount = 0;
    const recordFailure = (imageId, err) => {
      console.error(`Failed to upload image ${imageId}`, err);
      imagesUploadFailedCount++;
      dispatch(finishedImageUpload(false));
    };

    dispatch(startedImageUpload(imagesToUpload.length));
    const preparedImages = [];
    for (const imageProps of imagesToUpload) {
      try {
        const resizedImage = await resizeImageForUpload(imageProps);
        const size = await getSizeOnDevice(resizedImage.uri.split('?')[0].replace('file://', ''));
        preparedImages.push({imageProps, size, uri: resizedImage.uri});
      }
      catch (err) {
        recordFailure(imageProps.id, err);
      }
    }

    const totalBytes = preparedImages.reduce((total, {size}) => total + size, 0);
    const reportBytesSent = reportBatchPercent(totalBytes);
    let bytesDone = 0;
    for (const {imageProps, size, uri} of preparedImages) {
      try {
        // An image never redrawn has no modified_timestamp, and its id says when it was made
        const modifiedTimestamp = imageProps.modified_timestamp ?? getTimestampFromId(imageProps.id);
        await doUploadImage(imageProps.id, uri, modifiedTimestamp, false,
          fraction => reportBytesSent(bytesDone + fraction * size));
        imagesUploadedCount++;
        dispatch(finishedImageUpload(true));
      }
      catch (err) {
        recordFailure(imageProps.id, err);
      }
      bytesDone += size;
      reportBytesSent(bytesDone);
    }
    return ({success: imagesUploadedCount, failed: imagesUploadFailedCount});
  };

  const verifyImageExistsOnDevice = async (neededImageIds, imagesFound) => {
    const imagesToUpload = [];
    const imagesNotFoundOnDevice = [];
    await Promise.all((
      neededImageIds.map(async (imageId) => {
          const imageURI = getLocalImageURI(imageId);
          const isValidImageURI = await doesDeviceDirExist(imageURI);
          if (isValidImageURI) {
            console.log(`Image ${imageId} EXISTS`);
            return imagesFound.find((image) => {
              if (image.id.toString() === imageId) {
                // Versioned, since on iOS resizeImageForUpload decodes through RCTImageLoader's cache
                imagesToUpload.push({...image, uri: getLocalImageURI(image.id, image.modified_timestamp)});
                // setImagesToUpload(prevState => ([...prevState, imageWithPath]));
                // return {...image, uri: imageURI};
              }
            });
          }
          else {
            console.log('Local file not found for image:' + imageId);
            imagesNotFoundOnDevice.push(imageId);
          }
        },
      )
    ));
    return {imagesToUpload: imagesToUpload, imagesNotFoundOnDevice: imagesNotFoundOnDevice};
  };

  /* Exported Functions */

  const initializeImageUpload = async () => {
    let imagesStatus = {};
    try {
      // Read live, as a sync can find what is left out here just before it uploads images, and one that follows a
      // delete can start before this hook has rendered without the deleted Spots
      const state = store.getState();
      console.log('Looking for Images to Upload in Spots...', state.spot.spots);
      const imageIdsInConflict = getImageIdsInConflict(state);
      const {imageFileVersions} = state.connections;
      // Compared with the server's and sent by the version of the file here, which can differ from its Spot's, and
      // never one thrown away for the server's (0)
      const images = getImagesOf(Object.values(state.spot.spots), state.project.project.reports)
        .filter(image => imageFileVersions[image.id] !== 0 && !imageIdsInConflict.has(String(image.id)))
        .map(image => (imageFileVersions[image.id] === undefined ? image
          : {...image, modified_timestamp: imageFileVersions[image.id]}));
      const imagesToSend = [...new Set(await getImageIdsNeededOnServer(images))];
      console.log('Needed Images from server', imagesToSend);
      const {imagesToUpload, imagesNotFoundOnDevice} = await verifyImageExistsOnDevice(imagesToSend, images);
      console.log('Done verifying images on device', imagesToUpload);
      if (!isEmpty(imagesToUpload)) {
        dispatch(setIsImageTransferring(true));
        // Flag transferring only now that there are images to upload, so the status indicator doesn't
        // flicker "Pending upload" during a data-only sync where the image check finds nothing.
        dispatch(setTransferringImages(true));
        imagesStatus = await uploadImages(imagesToUpload);
        console.log('DONE UPLOADING IMAGES');
      }
      if (!isEmpty(imagesNotFoundOnDevice)) {
        imagesStatus = {...imagesStatus, imagesNotFound: imagesNotFoundOnDevice.length};
      }
      return imagesStatus;
    }
    finally {
      // Always clear so the status indicator can't stay stuck "transferring" for any caller.
      dispatch(setTransferringImages(false));
      dispatch(endedImageUpload());
    }
  };

  const uploadProfileImage = async () => {
    try {
      // Uploaded as soon as it is set, so now is when it last changed
      await doUploadImage('profileImage', 'file://' + APP_DIRECTORIES.PROFILE_IMAGE, Date.now(), true);
      console.log('Profile Image Uploaded');
      dispatch(clearedStatusMessages());
      dispatch(addedStatusMessage('Profile Image Uploaded'));
    }
    catch (err) {
      console.error('Failed to upload profile image', err);
      dispatch(clearedStatusMessages());
      dispatch(addedStatusMessage('Failed to upload profile image'));
      throw toError(err);
    }
  };

  return {
    initializeImageUpload,
    uploadProfileImage,
  };
};

export default useUploadImages;
