import React, {useEffect, useRef, useState} from 'react';
import {Text, View} from 'react-native';

import {activateKeepAwake, deactivateKeepAwake} from '@sayem314/react-native-keep-awake';
import ProgressBar from 'react-native-progress/Bar';
import {useDispatch, useSelector} from 'react-redux';

import SyncConflictChoices from './SyncConflictChoices';
import uploadModalStyles from './uploadModal.styles';
import useUpload from '../../../services/files/useUpload';
import useUploadImages from '../../../services/files/useUploadImages';
import commonStyles from '../../../shared/common.styles';
import {LARGE_TEXT_SIZE} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import ClearButton from '../../../shared/ui/buttons/ClearButton';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import Spacer from '../../../shared/ui/Spacer';
import LottieAnimations from '../../../utils/animations/LottieAnimations';
import {setPendingImagesChanges, updatedProjectTransferProgress} from '../../connections/connections.slice';
import {clearedStatusMessages, setIsProgressModalVisible} from '../../home/home.slice';
import {setIsImageTransferring} from '../projects.slice';

const UploadModal = ({afterUploadActionTitle, autoStart, closeModal, isVisible, onAfterUploadActionPressed}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const conflictCount = useSelector(state => state.connections.conflictedDatasetIds.length);
  const endpoint = useSelector(state => state.connections.databaseEndpoint);
  const isImageTransferring = useSelector(state => state.project.isImageTransferring);
  const projectName = useSelector(state => state.project.project?.description?.project_name);
  const projectTransferProgress = useSelector(state => state.connections.projectTransferProgress);

  const {
    backupStatusMessage,
    checkServerDatasets,
    endManualUpload,
    startManualUpload,
    uploadDatasets,
    uploadProject,
    uploadStatusMessage,
  } = useUpload();
  const {
    currentImage,
    currentImageStatus,
    imageUploadStatusMessage,
    totalImages,
    initializeImageUpload,
    resetState,
  } = useUploadImages();

  /* Local State */

  // Lets the auto-start effect below call the latest initiateUpload without depending on it (it's defined later).
  const initiateUploadRef = useRef(() => {});

  const [datasetUploadSuccess, setDatasetUploadStatus] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [imageUploadStatus, setImageUploadStatus] = useState({});
  const [modalTitle, setModalTitle] = useState('Upload Project');
  const [projectUploadSuccess, setProjectUploadStatus] = useState(false);
  const [uploadImageSuccess, setUploadImageSuccess] = useState(false);
  const [uploadState, setUploadState] = useState('not started');

  /* Derived Variables */

  // A caller can offer a next step once everything is up, e.g. going on to the uploaded sample on strabospot.org
  const isAfterUploadActionShown = uploadState === 'complete' && !!onAfterUploadActionPressed;

  // The upload starts again by itself once the last conflict is decided, but can find a sync running and not start.
  // Upload is offered then, and only then: with conflicts left it would just show them again.
  const isUploadResumable = uploadState === 'conflicts' && conflictCount === 0;

  /* Side Effects */

  useEffect(() => {
    console.log('uploadState', uploadState);
    console.log('Current Image', currentImage);
    console.log('Is Image Transferring', isImageTransferring);
  }, [uploadState, currentImage]);

  // When opened via the auto-save status modal's "Upload to Server" button, skip the confirmation screen and start
  // the upload immediately so the modal shows live upload status.
  useEffect(() => {
    if (isVisible && autoStart && uploadState === 'not started') initiateUploadRef.current();
  }, [isVisible, autoStart]);

  /* Event Handlers */

  const handleActionPressed = async () => {
    if (isAfterUploadActionShown) {
      handleClosePress();
      onAfterUploadActionPressed();
    }
    else if (uploadState === 'not started' || uploadState === 'conflicts') await initiateUpload();
    else if (uploadState === 'complete' || uploadState === 'error') handleClosePress();
  };

  const handleClosePress = () => {
    setModalTitle('Upload Project');
    setUploadState('not started');
    setProjectUploadStatus(false);
    setDatasetUploadStatus(false);
    setUploadImageSuccess(false);
    resetState();
    closeModal();
  };

  /* Logic Helpers */

  const initiateUpload = async () => {
    // Tracked app-wide, not in this modal's state: closing the modal resets that while the upload keeps running
    const busyMessage = startManualUpload();
    if (busyMessage) return alert('Upload In Progress', busyMessage);
    try {
      dispatch(clearedStatusMessages());
      isImageTransferring && dispatch(setIsImageTransferring(false));
      dispatch(updatedProjectTransferProgress(0));
      activateKeepAwake();
      setModalTitle('Uploading');
      setUploadState('uploading');
      // Nothing goes up while a dataset is in conflict. The user chooses which copy to keep for each here, and the
      // upload starts over once the last is decided, ending this one first so that Keep Device can upload.
      const {conflictIds, pullIds} = await checkServerDatasets();
      if (conflictIds.length) {
        setModalTitle('Resolve Sync Conflicts');
        setUploadState('conflicts');
        return;
      }
      setProjectUploadStatus(await uploadProject());
      setDatasetUploadStatus(await uploadDatasets(pullIds));
      const imageStatus = await initializeImageUpload();
      // Images stay pending only if some failed, so the status icon clears after a successful upload
      dispatch(setPendingImagesChanges((imageStatus?.failed || 0) > 0));
      setUploadImageSuccess(true);
      dispatch(setIsProgressModalVisible(false));
      dispatch(setIsImageTransferring(false));
      showImageUploadResult(imageStatus);
    }
    catch (err) {
      console.error('Error uploading', err);
      setErrorMessage(err.toString());
      setUploadState('error');
    }
    finally {
      endManualUpload();
      // Release the wake lock on every path, including when the user backs out and the upload finishes unseen.
      deactivateKeepAwake();
    }
  };

  initiateUploadRef.current = initiateUpload;

  // A failed image counts as an error too, or the upload would end on "All Uploaded!" with the image missing online
  const showImageUploadResult = (imageStatus) => {
    setImageUploadStatus(imageStatus);
    const {failed = 0, imagesNotFound = 0} = imageStatus;
    const errors = [];
    // The server still lacks a failed image, so the next upload sends it again
    if (failed > 0) errors.push(`${failed} image${failed === 1 ? '' : 's'} failed to upload. Upload again to retry.`);
    if (imagesNotFound > 0) errors.push(`There are ${imagesNotFound} images needed that were not found on this device.`);
    if (errors.length > 0) {
      setUploadState('error');
      setModalTitle('Uploaded With Errors!');
      setErrorMessage(errors.join('\n\n'));
    }
    else {
      setUploadState('complete');
      setModalTitle('All Uploaded!');
    }
  };

  const uploadImagesOnly = async () => {
    const busyMessage = startManualUpload();
    if (busyMessage) return alert('Upload In Progress', busyMessage);
    try {
      dispatch(clearedStatusMessages());
      activateKeepAwake();
      setModalTitle('Uploading');
      setUploadState('uploading');
      const imageStatus = await initializeImageUpload();
      dispatch(setPendingImagesChanges((imageStatus?.failed || 0) > 0));
      showImageUploadResult(imageStatus);
    }
    catch (err) {
      console.error('Error uploading', err);
      alert('Upload Failed!', err.toString());
      // Reset through handleClosePress: closing alone would leave uploadState at 'uploading', which hides both
      // the close button and the back button if the modal is reopened.
      handleClosePress();
    }
    finally {
      endManualUpload();
      deactivateKeepAwake();
    }
  };

  /* Render Functions */

  const renderErrorView = () => {
    return (
      <View style={{padding: 20}}>
        <LottieAnimations
          doesLoop={false}
          type={'error'}
        />
        {!!backupStatusMessage && (
          <Text style={[uploadModalStyles.messageText, {marginTop: 24}]}>{backupStatusMessage}</Text>
        )}
        <Text style={{marginTop: 24, textAlign: 'center'}}>{errorMessage}</Text>
      </View>
    );
  };

  const renderImageUploadingProgress = () => {
    return (
      <View>
        <View style={{padding: 10}}>
          {currentImage !== '' && <Text style={{fontWeight: 'bold'}}>Uploading image {currentImage}</Text>}
          <Text style={{textAlign: 'center', margin: 5}}>Success: {currentImageStatus.success} / {totalImages}</Text>
          <Text style={{textAlign: 'center'}}>Failed {currentImageStatus.failed} / {totalImages}</Text>
        </View>
        <Text style={{textAlign: 'center', paddingBottom: 5}}>Uploading images</Text>
        <ProgressBar
          borderRadius={20}
          height={15}
          progress={projectTransferProgress}
          width={250}
        />
        <Text style={{textAlign: 'center'}}>{`${(projectTransferProgress * 100).toFixed(0)}%`}</Text>
      </View>
    );
  };

  const renderImageUploadStatusText = () => {
    if (uploadState !== 'complete' && uploadState !== 'error') return;
    // Nothing is counted when no image needed uploading
    const {failed = 0, success = 0} = imageUploadStatus;
    return (
      <View style={uploadModalStyles.imageTotalUploadContainer}>
        {success + failed === 0 ? <Text>No images needed uploading</Text>
          : (
            <>
              <Text>Images uploaded successfully: {success}</Text>
              {failed > 0 && <Text>Images failed: {failed}</Text>}
            </>
          )}
      </View>
    );
  };

  const renderInitialUploadView = () => (
    <View>
      <Text style={[overlayStyles.contentText, {paddingTop: 20, fontSize: LARGE_TEXT_SIZE}]}>{projectName}</Text>
      {endpoint.isSelected ? <Text style={commonStyles.importantText}>Uploading to: {endpoint.endpoint}</Text>
        : <Text style={overlayStyles.contentText}>Uploading to: StraboSpot Server</Text>}
      <Spacer/>
      <Text style={[overlayStyles.contentText, {textAlign: 'left', padding: 10}]}>
        - Geologic units, tags, memos and templates will be merged into the project already on the server.{'\n'}
        - Datasets changed only on this device replace their copy on the server.{'\n'}
        - Datasets changed only on the server are not uploaded, so the server keeps its copy.{'\n'}
        - If a dataset changed on the server as well as on this device, you choose which copy to keep before anything
        is uploaded.{'\n'}
        - Read Only datasets will not be affected unless they were removed from Read Only status and modified.
      </Text>
      {__DEV__ && <ClearButton onPress={uploadImagesOnly} title={'Upload Images Only (Dev Mode)'}/>}
    </View>
  );

  const renderUploadAnimation = () => {
    return (
      <LottieAnimations
        animationStyle={{height: 50, width: 50}}
        doesLoop={true}
        type={'uploadingCloud'}
      />
    );
  };

  const renderUploadCompleteAnimation = () => {
    return (
      <LottieAnimations
        animationStyle={{height: 50, width: 50}}
        doesLoop={false}
        type={'complete'}
      />
    );
  };

  const renderUploadProgress = () => {
    return (
      <View>
        <View style={uploadModalStyles.messageContainer}>
          {!!backupStatusMessage && <Text style={uploadModalStyles.messageText}>{backupStatusMessage}</Text>}
          <Text style={uploadModalStyles.messageText}>{imageUploadStatusMessage || uploadStatusMessage}</Text>
        </View>
        <View style={[uploadModalStyles.statusContainer]}>
          <View style={uploadModalStyles.gridItem}>
            <View style={{flex: 1}}>
              <Text>Project: </Text>
            </View>
            {projectUploadSuccess ? renderUploadCompleteAnimation() : renderUploadAnimation()}
          </View>
          <View style={uploadModalStyles.gridItem}>
            <View style={{flex: 1}}>
              <Text>Datasets: </Text>
            </View>
            {projectUploadSuccess ? datasetUploadSuccess ? renderUploadCompleteAnimation() : renderUploadAnimation() : null}
          </View>
          <View style={uploadModalStyles.gridItem}>
            <View style={{flex: 1}}>
              <Text>Images:</Text>
            </View>
            {datasetUploadSuccess ? uploadImageSuccess ? renderUploadCompleteAnimation() : renderUploadAnimation() : null}
          </View>
          {isImageTransferring ? renderImageUploadingProgress() : renderImageUploadStatusText()}
        </View>
      </View>
    );
  };

  /* View */

  return (
    <ModalWrapper
      actionTitle={isAfterUploadActionShown ? afterUploadActionTitle
        : uploadState === 'complete' || uploadState === 'error' ? 'OK' : 'Upload'}
      cancelTitle={isAfterUploadActionShown ? 'OK' : undefined}
      closeModal={handleClosePress}
      headerTitle={modalTitle}
      isLoading={uploadState === 'uploading'}
      isVisible={isVisible}
      onActionPressed={handleActionPressed}
      onCancelPress={handleClosePress}
      overlayStyleOverride={{height: 'auto'}}
      showActionButton={uploadState === 'not started' || uploadState === 'error' || uploadState === 'complete'
        || isUploadResumable}
      showCancelButton={uploadState === 'not started' || uploadState === 'conflicts' || isAfterUploadActionShown}
      showCloseButton
    >
      {uploadState === 'not started' ? renderInitialUploadView()
        : uploadState === 'conflicts' ? <SyncConflictChoices onLastResolved={initiateUpload}/>
          : uploadState !== 'error' ? renderUploadProgress()
            : renderErrorView()}
    </ModalWrapper>
  );
};

export default UploadModal;
