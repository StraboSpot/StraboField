import {useState} from 'react';

import {useDispatch, useSelector} from 'react-redux';

import {APP_DIRECTORIES} from './directories.constants';
import {getImageIds, getImageIdsToUpload} from './files.helpers';
import {updatedProjectTransferProgress} from '../../modules/connections/connections.slice';
import {addedStatusMessage, clearedStatusMessages, setIsProgressModalVisible} from '../../modules/home/home.slice';
import {getLocalImageURI} from '../../modules/images/imageURIs.helpers';
import useImages from '../../modules/images/useImages';
import useImageSize from '../../modules/images/useImageSize';
import {getSpotsInWritableDatasets} from '../../modules/project/projects.helpers';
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

  const {deleteTempImagesFolder, doesDeviceDirExist} = useDevice();
  const {getAllImages} = useImages();
  const {resizeImageForUpload} = useImageSize();
  const {getProjectImages, uploadImage, verifyImagesExistence} = useServerRequests();

  /* Local State */

  const [currentImage, setCurrentImage] = useState('');
  const [currentImageStatus, setCurrentImageStatus] = useState({success: 0, failed: 0});
  const [imageUploadStatusMessage, setImageUploadStatusMessage] = useState('');
  const [totalImages, setTotalImages] = useState(0);

  /* Internal Functions */

  // The server keeps modified_timestamp as sent, so it is when the image last changed, not when it was uploaded
  const doUploadImage = async (imageId, imageUri, modifiedTimestamp, isProfileImage) => {
    try {
      setCurrentImage(imageId);

      console.log('[Image Upload] Uploading', imageId, 'from', imageUri);

      let formdata = new FormData();
      formdata.append('image_file', {uri: imageUri, name: 'image.jpg', type: 'image/jpeg'});
      formdata.append('id', imageId);
      formdata.append('modified_timestamp', modifiedTimestamp);
      const res = await uploadImage(formdata, isProfileImage);
      console.log('[Image Upload] Finished', imageId, res);
      dispatch(updatedProjectTransferProgress(0));
    }
    catch (err) {
      throw new Error(`Error uploading image ${imageId}: ${toError(err).message}`);
    }
  };

  // A redrawn image keeps its id, so only the timestamps projectImages gives can tell its new file from the old one.
  // verifyImages answers by id alone: it checks the images projectImages does not list, and all of them on a server
  // without projectImages, as a custom endpoint may be, where a redrawn image already uploaded is not sent again.
  const getImageIdsNeededOnServer = async (images) => {
    let serverImages;
    try {
      serverImages = await getProjectImages(projectId);
    }
    catch (err) {
      console.warn('Could not get the project\'s images from the server, so checking them by id', err);
      return verifyImagesExistence(getImageIds(images), user.encoded_login);
    }
    const {imageIdsToUpload, unlistedImageIds} = getImageIdsToUpload(images, serverImages);
    if (isEmpty(unlistedImageIds)) return imageIdsToUpload;
    const missingImageIds = await verifyImagesExistence(unlistedImageIds, user.encoded_login);
    return [...imageIdsToUpload, ...missingImageIds];
  };

  /* Exported Functions */

  const initializeImageUpload = async () => {
    let imagesStatus = {};
    try {
      setImageUploadStatusMessage('');
      // Another user's datasets are theirs to upload, so their Spots' images are too. Every memo's images are
      // checked, whoever wrote the memo.
      const {project: {datasets}, spot: {spots}, user: {straboUserId}} = store.getState();
      const spotsToUpload = getSpotsInWritableDatasets(datasets, spots, straboUserId);
      console.log(`[Image Upload] User ${straboUserId} can edit ${spotsToUpload.length} of`,
        `${Object.keys(spots).length} Spots`);
      setImageUploadStatusMessage('Looking for images to upload in spots...');
      const images = getAllImages(spotsToUpload);
      setImageUploadStatusMessage('Checking to see if image files are on server...');
      const imagesToSend = [...new Set(await getImageIdsNeededOnServer(images))];
      console.log('[Image Upload] Server needs', imagesToSend);
      setImageUploadStatusMessage(`Checking to see if ${imagesToSend.length} image files are on device...`);
      const {imagesToUpload, imagesNotFoundOnDevice} = await verifyImageExistsOnDevice(imagesToSend, images);
      if (!isEmpty(imagesToUpload)) {
        setImageUploadStatusMessage('Uploading needed images to server...');
        dispatch(setIsImageTransferring(true));
        imagesStatus = await uploadImages(imagesToUpload);
        console.log('[Image Upload] Done', imagesStatus);
      }
      else setImageUploadStatusMessage('All images for this project are already on server.');
      if (!isEmpty(imagesNotFoundOnDevice)) {
        imagesStatus = {...imagesStatus, imagesNotFound: imagesNotFoundOnDevice.length};
      }
      return imagesStatus;
    }
    finally {
      dispatch(setIsImageTransferring(false));
    }
  };

  const resetState = () => {
    console.log('resetting State', imageUploadStatusMessage);
    setImageUploadStatusMessage('');
    setCurrentImage('');
    setCurrentImageStatus({success: 0, failed: 0});
  };

  const uploadImages = async (imagesToUpload) => {
    let imagesUploadedCount = 0;
    let imagesUploadFailedCount = 0;

    // Start uploading image by getting the image file, downsizing the image and then uploading
    const startUploadingImage = async (imageProps) => {
      try {
        // const imageURI = await getImageFile(imageProps.id);
        const resizedImage = await resizeImageForUpload(imageProps);
        // An image never redrawn has no modified_timestamp, and its id says when it was made
        const modifiedTimestamp = imageProps.modified_timestamp ?? getTimestampFromId(imageProps.id);
        await doUploadImage(imageProps.id, resizedImage.uri, modifiedTimestamp);
        imagesUploadedCount++;
      }
      catch (err) {
        console.error(`[Image Upload] Failed to upload image ${imageProps.id}`, err);
        imagesUploadFailedCount++;
      }

      setCurrentImageStatus({success: imagesUploadedCount, failed: imagesUploadFailedCount});

      if (imagesUploadedCount + imagesUploadFailedCount < imagesToUpload.length) {
        await startUploadingImage(imagesToUpload[imagesUploadedCount + imagesUploadFailedCount]);
      }
      else {
        if (imagesUploadFailedCount > 0) {
          setImageUploadStatusMessage(
            `Finished uploading images with Errors.\n ${imagesUploadFailedCount} Images failed to upload\n`);
        }
        else setImageUploadStatusMessage(`Finished uploading ${imagesUploadedCount} images to server.`);
      }
    };

    if (imagesToUpload.length > 0) {
      setImageUploadStatusMessage(
        `Uploading ${imagesToUpload.length} image${imagesToUpload.length <= 1 ? '' : 's'}...`);
      setTotalImages(imagesToUpload.length);
      await startUploadingImage(imagesToUpload[0]);
      return ({success: imagesUploadedCount, failed: imagesUploadFailedCount});
    }
    else setImageUploadStatusMessage('\nNo images to upload');
    await deleteTempImagesFolder();
    dispatch(setIsProgressModalVisible(false));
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

  const verifyImageExistsOnDevice = async (neededImageIds, imagesFound) => {
    const imagesToUpload = [];
    const imagesNotFoundOnDevice = [];
    await Promise.all((
      neededImageIds.map(async (imageId) => {
          const imageURI = getLocalImageURI(imageId);
          const isValidImageURI = await doesDeviceDirExist(imageURI);
          if (isValidImageURI) {
            console.log(`[Image Upload] Image ${imageId} found on device`);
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
            console.log(`[Image Upload] Image ${imageId} not found on device, so it can't be uploaded`);
            imagesNotFoundOnDevice.push(imageId);
          }
        },
      )
    ));
    return {imagesToUpload: imagesToUpload, imagesNotFoundOnDevice: imagesNotFoundOnDevice};
  };

  return {
    currentImage,
    currentImageStatus,
    imageUploadStatusMessage,
    initializeImageUpload,
    resetState,
    totalImages,
    uploadImages,
    uploadProfileImage,
    verifyImageExistsOnDevice,
  };
};

export default useUploadImages;
