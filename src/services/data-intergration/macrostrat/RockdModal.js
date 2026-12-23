import React from 'react';
import {ScrollView, Text, View} from 'react-native';

import {Icon, ListItem} from '@rn-vui/base';
import RNFS from 'react-native-fs';
import {useDispatch, useSelector} from 'react-redux';

import {
  buildCheckinUpdate,
  getPendingUploads,
  getPhotoRecord,
  getRemovedPhotos,
  getRockdImageName,
  getRockdPhotos,
  withUploadsDone,
} from './rockd.helpers';
import RockdLogo from '../../../assets/images/logos/rockd_transparent.png';
import ImageThumbnail from '../../../modules/images/ImageThumbnail';
import {getDisplayedVersion, getLocalImageURI} from '../../../modules/images/imageURIs.helpers';
import useImageSize from '../../../modules/images/useImageSize';
import useImageThumbnails from '../../../modules/images/useImageThumbnails';
import {editedSpotProperties, syncedSpotToRockd} from '../../../modules/spots/spots.slice';
import {setMacrostratToken} from '../../../modules/user/userProfile.slice';
import commonStyles from '../../../shared/common.styles';
import {isEmpty, toError} from '../../../shared/helpers';
import {BLUE, DARKGREY} from '../../../shared/styles.constants';
import OutlineButton from '../../../shared/ui/buttons/OutlineButton';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import {store} from '../../../store/ConfigureStore';
import LottieAnimations from '../../../utils/animations/LottieAnimations';
import useDevice from '../../device/useDevice';
import useServerRequests from '../../network/useServerRequests';

const STATUS_MESSAGES = {
  checkinMissing: 'Rockd has no check-in for this Spot in your account. It may have been deleted in Rockd.',
  converting: 'Converting spot to Rockd format...',
  downloading: 'Getting the Spot\'s images from StraboSpot...',
  fetching: 'Getting the check-in from Rockd...',
  sending: 'Sending check-in to Rockd...',
  success: 'Successfully checked in to Rockd!',
  updated: 'Successfully updated the check-in in Rockd!',
  updating: 'Updating the check-in in Rockd...',
};

const RockdModal = ({closeModal, isVisible}) => {
  const dispatch = useDispatch();
  const {deleteTempImagesFolder, doesDeviceDirExist, downloadImageAndSave} = useDevice();
  const {resizeImageForUpload} = useImageSize();
  const {
    convertSpotToMacrostrat,
    getCheckinFromRockd,
    openMacrostratLogin,
    postCheckinImageToRockd,
    postCheckinToRockd,
    updateCheckinInRockd,
  } = useServerRequests();

  const imageFileVersions = useSelector(state => state.connections.imageFileVersions);
  const macrostratToken = useSelector(state => state.user.macrostrat?.token);
  const selectedSpot = useSelector(state => state.spot.selectedSpot);

  const [checkInStatus, setCheckInStatus] = React.useState('idle');
  const [availableImages, setAvailableImages] = React.useState([]);
  const [errorMessage, setErrorMessage] = React.useState('');
  const [imagesNotSentCount, setImagesNotSentCount] = React.useState(0);
  const [selectedImageId, setSelectedImageId] = React.useState(null);
  const [uploadProgress, setUploadProgress] = React.useState({current: 0, total: 0});

  const {areImageThumbnailsLoading, imageThumbnailURIs} = useImageThumbnails({images: availableImages});

  const coverImage = availableImages.find(image => image.id === selectedImageId);
  const isLoading = ['converting', 'downloading', 'fetching', 'sending', 'updating', 'uploading'].includes(checkInStatus);
  const isCheckinMissing = checkInStatus === 'checkinMissing';
  const isSelectingImage = checkInStatus === 'selectingImage';
  const imagesNotSentMessage = imagesNotSentCount === 1
    ? ' 1 image is not on this device or on StraboSpot, so it was not sent.'
    : ` ${imagesNotSentCount} images are not on this device or on StraboSpot, so they were not sent.`;
  const statusMessage = checkInStatus === 'uploading'
    ? `Sending image ${uploadProgress.current} of ${uploadProgress.total} to Rockd...`
    : ['success', 'updated'].includes(checkInStatus) && imagesNotSentCount > 0
      ? STATUS_MESSAGES[checkInStatus] + imagesNotSentMessage
      : STATUS_MESSAGES[checkInStatus];

  React.useEffect(() => {
    if (macrostratToken && selectedSpot && isVisible) {
      setSelectedImageId(null);
      startCheckIn().catch(err => showError('RockdModal image lookup error', err));
    }
  }, [macrostratToken, isVisible]);

  const handleCheckIn = async (cover) => {
    try {
      // The converter makes the first image the check-in photo and each of the rest an observation, so send only
      // the images on this device, with the cover first
      const images = cover ? [cover, ...availableImages.filter(image => image !== cover)] : [];

      console.log('RockdModal check-in CONVERTING');
      setCheckInStatus('converting');
      const converted = await convertSpotToMacrostrat(
        {...selectedSpot, properties: {...selectedSpot.properties, images}});
      if (!converted) throw new Error('Conversion returned an empty result');

      console.log('RockdModal check-in SENDING');
      setCheckInStatus('sending');
      const checkInResponse = await postCheckinToRockd({...converted, token: macrostratToken});

      // A 400 resolves with its body rather than rejecting, so a failed check-in arrives here too
      const checkInId = checkInResponse?.success?.data?.checkin_id;
      if (!checkInId) throw new Error(checkInResponse?.error?.message ?? 'Rockd did not return a check-in id');

      console.log('RockdModal check-in SUCCESS', checkInResponse);
      dispatch(
        editedSpotProperties({
          field: 'rockd_checkin_id',
          value: checkInId,
        }),
      );
      recordPhotos(getPhotoRecord(checkInResponse, images, images[0] && getRockdImageName(images[0])));
      await uploadImages(
        {doneStatus: 'success', spotId: selectedSpot.properties.id, uploads: getUploads(checkInResponse, images)});
    }
    catch (err) {
      showError('RockdModal check-in error', err);
    }
  };

  // Rockd has no partial update: send back the whole check-in it holds, with the fields that come from the Spot
  // changed, the images on this device that are not in Rockd yet added and the images deleted from the Spot removed.
  // If the check-in has no cover yet and there are images to add, the cover has to be selected first.
  const handleUpdate = async (checkInId, cover) => {
    try {
      console.log('RockdModal update FETCHING', checkInId);
      setCheckInStatus('fetching');
      const getResponse = await getCheckinFromRockd(checkInId, macrostratToken);
      // Rockd answers a check-in that is gone with an empty list rather than an error
      if (getResponse?.success?.data?.length === 0) return setCheckInStatus('checkinMissing');
      const checkin = getResponse?.success?.data?.[0];
      if (!checkin) throw new Error(getResponse?.error?.message ?? 'Rockd did not return the check-in');

      // Read now rather than at render, as finishing an earlier send may have just changed the Spot's photo record
      const spot = getSpot();
      const rockdPhotos = getRockdPhotos(spot, checkin);
      const sentImageIds = rockdPhotos.map(photo => photo.image_id);
      const imagesToAdd = await getImagesOnDevice(
        (spot.properties.images ?? []).filter(image => !sentImageIds.includes(image.id)));
      const newCover = !checkin.photo && imagesToAdd.find(image => image.id === cover?.id);
      if (!checkin.photo && !newCover && !isEmpty(imagesToAdd)) return selectCoverImage(imagesToAdd);
      const newImages = newCover ? [newCover, ...imagesToAdd.filter(image => image !== newCover)] : imagesToAdd;
      const removedPhotos = getRemovedPhotos(rockdPhotos, checkin, spot.properties.images);

      console.log('RockdModal update CONVERTING');
      setCheckInStatus('converting');
      const converted = await convertSpotToMacrostrat(
        {...spot, properties: {...spot.properties, images: []}});
      if (!converted) throw new Error('Conversion returned an empty result');

      console.log('RockdModal update UPDATING');
      setCheckInStatus('updating');
      const updateResponse = await updateCheckinInRockd(
        buildCheckinUpdate(checkin, converted, macrostratToken, newImages, removedPhotos.map(photo => photo.obs_id)));
      if (!updateResponse?.success) {
        throw new Error(updateResponse?.error?.message ?? 'Rockd did not accept the update');
      }
      console.log('RockdModal update SUCCESS', updateResponse);
      const newCoverName = newCover ? getRockdImageName(newCover) : null;
      recordPhotos([
        ...rockdPhotos.filter(photo => !removedPhotos.includes(photo)),
        ...getPhotoRecord(updateResponse, newImages, newCoverName),
      ]);
      const uploads = getUploads(updateResponse, newImages);
      if (uploads.length < newImages.length) throw new Error('Rockd did not say where to send the new images');
      await uploadImages({doneStatus: 'updated', spotId: spot.properties.id, uploads});
    }
    catch (err) {
      showError('RockdModal update error', err);
    }
  };

  // Forget the check-in Rockd no longer has, so the Spot is sent as a new one
  const handleSendAsNew = () => {
    dispatch(editedSpotProperties({field: 'rockd_checkin_id', value: null}));
    dispatch(editedSpotProperties({field: 'rockd_image_ids', value: null}));
    dispatch(editedSpotProperties({field: 'rockd_photos', value: null}));
    dispatch(editedSpotProperties({field: 'rockd_synced_timestamp', value: null}));
    startNewCheckIn().catch(err => showError('RockdModal image lookup error', err));
  };

  // Once the check-in exists, carry on from it, since repeating the check-in would duplicate it in Rockd
  const handleSend = () => (
    getSpot().properties.rockd_checkin_id ? startCheckIn(coverImage) : handleCheckIn(coverImage)
  );

  // An image not on this device, as on one the project was downloaded to without its images, is got from StraboSpot
  // first. Those it doesn't have either are counted, to say they weren't sent.
  const getImagesOnDevice = async (images) => {
    const areImagesOnDevice = await Promise.all(images.map(image => doesDeviceDirExist(getLocalImageURI(image.id))));
    const imagesOnDevice = [];
    for (const [index, image] of images.entries()) {
      if (areImagesOnDevice[index]) imagesOnDevice.push(image);
      else {
        setCheckInStatus('downloading');
        if (await downloadImageAndSave(image.id)) imagesOnDevice.push(image);
      }
    }
    setImagesNotSentCount(images.length - imagesOnDevice.length);
    return imagesOnDevice;
  };

  const getSpot = () => store.getState().spot.spots[selectedSpot.properties.id] ?? selectedSpot;

  // Each photo comes back with the type and id to post its image to, matched by local_id (<image id>.jpg)
  const getUploads = (response, images) => (
    (response.success.data?.photos ?? [])
      .map(photo => ({...photo, image: images.find(image => getRockdImageName(image) === photo.local_id)}))
      .filter(upload => upload.image)
  );

  // Rockd holds these images once the check-in is accepted, even before their files arrive, so they are not sent again.
  // The record replaces the image ids kept before it.
  const recordPhotos = (rockdPhotos) => {
    dispatch(editedSpotProperties({field: 'rockd_photos', value: rockdPhotos}));
    dispatch(editedSpotProperties({field: 'rockd_image_ids', value: null}));
  };

  const showError = (logMessage, err) => {
    console.error(logMessage, err);
    setErrorMessage(toError(err).message);
    setCheckInStatus('error');
  };

  // Image files left unsent by an earlier send are sent first, then the check-in is updated with any edits since
  const startCheckIn = async (cover) => {
    const spot = getSpot();
    const pendingUploads = getPendingUploads(spot);
    if (!isEmpty(pendingUploads)) return resumeUploads(spot, pendingUploads);
    if (spot.properties.rockd_checkin_id) return handleUpdate(spot.properties.rockd_checkin_id, cover);
    return startNewCheckIn();
  };

  // Rockd already has these photos, only not their files. One whose image can't be had from the device or StraboSpot
  // stays in Rockd without its file, as it can't be sent, and is no longer waited on.
  const resumeUploads = async (spot, pendingUploads) => {
    const imagesOnDevice = await getImagesOnDevice(pendingUploads.map(upload => upload.image));
    const unavailableIds = pendingUploads.map(upload => upload.image.id)
      .filter(id => !imagesOnDevice.some(image => image.id === id));
    if (!isEmpty(unavailableIds)) setSpotUploadsDone(spot.properties.id, unavailableIds);
    const uploads = pendingUploads.filter(upload => !unavailableIds.includes(upload.image.id));
    if (await uploadImages({spotId: spot.properties.id, uploads})) await handleUpdate(spot.properties.rockd_checkin_id);
  };

  const selectCoverImage = (images) => {
    setAvailableImages(images);
    setCheckInStatus('selectingImage');
  };

  const setSpotUploadsDone = (spotId, imageIds) => {
    const rockdPhotos = store.getState().spot.spots[spotId]?.properties.rockd_photos;
    dispatch(editedSpotProperties({field: 'rockd_photos', spotId, value: withUploadsDone(rockdPhotos, imageIds)}));
  };

  const startNewCheckIn = async () => {
    setCheckInStatus('idle');
    setSelectedImageId(null);
    const imagesOnDevice = await getImagesOnDevice(selectedSpot.properties.images ?? []);
    if (isEmpty(imagesOnDevice)) handleCheckIn();
    else selectCoverImage(imagesOnDevice);
  };

  // Rockd takes one image per request. Each file sent is struck off the Spot's record, so a send cut off part way
  // carries on from where it stopped. With no doneStatus, the caller carries on, told whether every file went.
  const uploadImages = async ({doneStatus, spotId, uploads}) => {
    let sent = 0;
    try {
      setCheckInStatus('uploading');
      for (const {id, image, type} of uploads) {
        setUploadProgress({current: sent + 1, total: uploads.length});
        const uri = getLocalImageURI(image.id, getDisplayedVersion(image, imageFileVersions));
        const resizedImage = await resizeImageForUpload({...image, uri});
        const imageBase64 = await RNFS.readFile(resizedImage.uri.split('?')[0].replace('file://', ''), 'base64');
        const imageResponse = await postCheckinImageToRockd(type, id, imageBase64, macrostratToken);
        if (imageResponse?.error) throw new Error(imageResponse.error.message);
        setSpotUploadsDone(spotId, [image.id]);
        sent++;
      }
      if (!doneStatus) return true;
      // Rockd has everything from the Spot now, so later edits are what it doesn't have
      dispatch(syncedSpotToRockd(spotId));
      setCheckInStatus(doneStatus);
      return true;
    }
    catch (err) {
      showError('RockdModal image upload error', err);
      return false;
    }
    finally {
      await deleteTempImagesFolder();
    }
  };

  const renderCoverImagePicker = () => (
    <View style={{flex: 1, gap: 12}}>
      <Text style={{fontSize: 16, textAlign: 'center'}}>
        Select a main cover image for this check-in. The other images will be sent with it.
      </Text>
      <ScrollView contentContainerStyle={{flexDirection: 'row', flexWrap: 'wrap'}} style={{flex: 1}}>
        {availableImages.map(image => (
          <View key={image.id} style={{width: '50%'}}>
            <ListItem
              containerStyle={[commonStyles.listItem, {padding: 4}]}
              onPress={() => setSelectedImageId(image.id)}
            >
              <ListItem.CheckBox
                checked={image.id === selectedImageId}
                checkedIcon={<Icon color={BLUE} name={'radiobox-marked'} type={'material-community'}/>}
                onPress={() => setSelectedImageId(image.id)}
                uncheckedIcon={<Icon color={DARKGREY} name={'radiobox-blank'} type={'material-community'}/>}
              />
              <ImageThumbnail
                imageThumbnailURI={imageThumbnailURIs[image.id]}
                isImageThumbnailLoading={areImageThumbnailsLoading[image.id]}
                isThumbnailOnly={true}
                onImagePressed={() => setSelectedImageId(image.id)}
              />
            </ListItem>
          </View>
        ))}
      </ScrollView>
    </View>
  );

  return (
    <ModalWrapper
      actionTitle={isCheckinMissing ? 'Send as New Check-In' : 'Send Check-In'}
      closeModal={closeModal}
      disabled={isSelectingImage && !coverImage}
      headerImage={RockdLogo}
      imageStyle={{height: 100, width: 250, marginBottom: 20}}
      isChildrenFilled={isSelectingImage}
      isVisible={isVisible}
      onActionPressed={isCheckinMissing ? handleSendAsNew : handleSend}
      onBackdropPress={closeModal}
      overlayStyleOverride={{height: 'auto', maxHeight: '80%'}}
      showActionButton={isSelectingImage || isCheckinMissing}
      showCancelButton={false}
      showCloseButton={true}
    >
      {isSelectingImage ? renderCoverImagePicker() : (
        <View style={{alignItems: 'center', gap: 12}}>
          {macrostratToken ? (
            <>
              {checkInStatus !== 'idle' && (
                <LottieAnimations
                  doesLoop={isLoading}
                  type={isLoading ? 'uploading' : ['checkinMissing', 'error'].includes(checkInStatus) ? 'error'
                    : 'complete'}
                />
              )}
              <Text style={{fontSize: 16, textAlign: 'center'}}>
                {checkInStatus === 'error' ? errorMessage : statusMessage}
              </Text>
              {checkInStatus === 'error' && (
                <OutlineButton onPress={handleSend} title={'Retry'}/>
              )}
            </>
          ) : (
            <OutlineButton
              onPress={openMacrostratLogin}
              title={'Login to Rockd'}
            />
          )}
          {__DEV__ && (
            <OutlineButton
              onPress={() => dispatch(setMacrostratToken({token: null, expires: null}))}
              title={'[DEV] Clear Rockd Token'}
            />
          )}
        </View>
      )}
    </ModalWrapper>
  );
};

export default RockdModal;
