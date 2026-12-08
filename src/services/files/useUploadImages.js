import {useState} from 'react';

import {useDispatch, useSelector} from 'react-redux';

import {APP_DIRECTORIES} from './directories.constants';
import {getImageIds} from './files.helpers';
import {updatedProjectTransferProgress} from '../../modules/connections/connections.slice';
import {addedStatusMessage, clearedStatusMessages, setIsProgressModalVisible} from '../../modules/home/home.slice';
import {getLocalImageURI} from '../../modules/images/imageURIs.helpers';
import useImages from '../../modules/images/useImages';
import useImageSize from '../../modules/images/useImageSize';
import {removedChangedImageIds, setIsImageTransferring} from '../../modules/project/projects.slice';
import {getTimestampFromId, isEmpty, toError} from '../../shared/helpers';
import useDevice from '../device/useDevice';
import useServerRequests from '../network/useServerRequests';

const useUploadImages = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const changedImageIds = useSelector(state => state.project.changedImageIds);
  const spots = useSelector(state => state.spot.spots);
  const user = useSelector(state => state.user);

  const {deleteTempImagesFolder, doesDeviceDirExist} = useDevice();
  const {getAllImages} = useImages();
  const {resizeImageForUpload} = useImageSize();
  const {uploadImage, verifyImagesExistence} = useServerRequests();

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

      console.log(': Uploading Image', imageId, '...');

      let formdata = new FormData();
      formdata.append('image_file', {uri: imageUri, name: 'image.jpg', type: 'image/jpeg'});
      formdata.append('id', imageId);
      formdata.append('modified_timestamp', modifiedTimestamp);
      const res = await uploadImage(formdata, isProfileImage);
      console.log('Image Upload Res', res);
      console.log(': Finished Uploading Image', imageId);
      dispatch(updatedProjectTransferProgress(0));
    }
    catch (err) {
      throw new Error(`Error uploading image ${imageId}: ${toError(err).message}`);
    }
  };

  /* Exported Functions */

  const initializeImageUpload = async () => {
    let imagesStatus = {};
    try {
      setImageUploadStatusMessage('');
      console.log('Looking for Images to Upload in Spots...', spots);
      setImageUploadStatusMessage('Looking for images to upload in spots...');
      const images = getAllImages();
      const imageIds = getImageIds(images);
      setImageUploadStatusMessage('Checking to see if image files are on server...');
      const neededImages = await verifyImagesExistence(imageIds, user.encoded_login);
      // A sketch update keeps the image's id, so the server reports it as already there
      const changedImages = changedImageIds.filter(id => imageIds.some(i => i.toString() === id.toString()))
        .map(id => id.toString());
      const imagesToSend = [...new Set([...neededImages, ...changedImages])];
      setImageUploadStatusMessage(`Checking to see if ${imagesToSend.length} image files are on device...`);
      console.log('Needed Images from server', neededImages, 'plus changed images', changedImages);
      const {imagesToUpload, imagesNotFoundOnDevice} = await verifyImageExistsOnDevice(imagesToSend, images);
      console.log('Done verifying images on device', imagesToUpload);
      if (!isEmpty(imagesToUpload)) {
        setImageUploadStatusMessage('Uploading needed images to server...');
        dispatch(setIsImageTransferring(true));
        imagesStatus = await uploadImages(imagesToUpload);
        console.log('DONE UPLOADING IMAGES');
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
        dispatch(removedChangedImageIds([imageProps.id]));  // Cleared per image, so a failure retries
        imagesUploadedCount++;
      }
      catch (err) {
        console.error(`Failed to upload image ${imageProps.id}`, err);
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
