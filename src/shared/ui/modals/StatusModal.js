import React, {useEffect, useState} from 'react';
import {Platform, Text, View} from 'react-native';

import ProgressBar from 'react-native-progress/Bar';
import {useDispatch, useSelector} from 'react-redux';

import ModalWrapper from './ModalWrapper';
import overlayStyles from './overlay.styles';
import {setIsProjectLoadSelectionModalVisible, setIsStatusMessagesModalVisible} from '../../../modules/home/home.slice';
import DatasetPreferences from '../../../modules/project/datasets/DatasetPreferences';
import LottieAnimations from '../../../utils/animations/LottieAnimations';
import {isEmpty} from '../../helpers';
import OutlineButton from '../buttons/OutlineButton';

const StatusModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const currentProjectId = useSelector(state => state.project.project?.id);
  const isModalLoading = useSelector(state => state.home.loading.modal);
  const isProjectLoad = useSelector(state => state.home.isProjectLoadStatus);
  const isProjectLoadSelectionModalVisible = useSelector(state => state.home.isProjectLoadSelectionModalVisible);
  const isStatusMessagesModalVisible = useSelector(state => state.home.isStatusMessagesModalVisible);
  const mapImportProgress = useSelector(state => state.home.mapImportProgress);
  const statusMessages = useSelector(state => state.home.statusMessages);

  /* Local State */

  const [isDatasetPreferencesSelected, setIsDatasetPreferencesSelected] = useState(false);

  /* Derived Variables */

  // Match the actual failure headlines the flows emit ('Error ...', 'Download/Upload Failed!') without tripping on
  // benign progress lines like 'Failed Images: 0/5'.
  const isError = statusMessages.some(msg => /^(Error|Failed)|Failed!/i.test(msg));
  // Web is entered with the project already chosen, so the download's status lines are never the point there — the
  // dataset preferences are. They wait for the load to finish, as the project they list arrives only at its end, and a
  // failed load shows its error instead. Deriving this instead of storing it keeps it true while the modal animates
  // closed, where resetting it used to flash the status view for a frame.
  const isWebProjectLoad = Platform.OS === 'web' && isProjectLoad;
  const isShowingDatasetPreferences = isDatasetPreferencesSelected || (isWebProjectLoad && !isModalLoading && !isError);
  const isShowingStatusMessages = !isWebProjectLoad || isError;
  // A web project load has nothing to show until it ends: its first one runs behind the loading splash screen, and only
  // one with the app already on screen, such as after a hot reload, would show the spinner
  const isWaitingForWebProjectLoad = isWebProjectLoad && isModalLoading;
  // A non-empty label means an offline-map import phase (unzipping or moving tiles) is running, so show the bar.
  const isImportingMaps = isModalLoading && !isEmpty(mapImportProgress?.label);

  /* Side Effects */

  // A project has been opened, so there is no longer one to choose
  useEffect(() => {
    if (isProjectLoadSelectionModalVisible && !isEmpty(currentProjectId)) {
      dispatch(setIsProjectLoadSelectionModalVisible(false));
    }
  }, [currentProjectId, dispatch, isProjectLoadSelectionModalVisible]);

  useEffect(() => {
    setIsDatasetPreferencesSelected(false);
  }, [isStatusMessagesModalVisible, isProjectLoad]);

  /* Logic Helpers */

  const closeModal = () => {
    // Reset dataset preferences view before closing
    setIsDatasetPreferencesSelected(false);

    // Close the modal first
    dispatch(setIsStatusMessagesModalVisible(false));
  };

  const getOverlayStyle = () => {
    // When showing dataset preferences, make modal larger
    if (isShowingDatasetPreferences) {
      return {
        maxHeight: '60%',
        width: Platform.OS === 'web' ? 600 : '60%',
      };
    }
    // When loading or showing status messages, use smaller width
    return {
      height: 'auto',
      width: Platform.OS === 'web' ? 400 : '40%',
    };
  };

  /* View */

  return (
    <ModalWrapper
      actionTitle={'Ok'}
      closeModal={closeModal}
      headerTitle={isShowingDatasetPreferences ? 'Dataset Preferences' : 'Status'}
      isLoading={isModalLoading && !isShowingDatasetPreferences}
      isVisible={isStatusMessagesModalVisible && !isWaitingForWebProjectLoad}
      onActionPressed={closeModal}
      onCancelPress={closeModal}
      overlayStyleOverride={getOverlayStyle()}
      showActionButton={isShowingDatasetPreferences}
      showCancelButton={false}
      showCloseButton={!isModalLoading || isShowingDatasetPreferences}
    >
      {!isShowingDatasetPreferences && (
        <View>
          <LottieAnimations
            doesLoop={isModalLoading}
            type={isModalLoading ? 'loadingFile' : isError ? 'error' : 'complete'}
          />
          {isImportingMaps && (
            <View style={overlayStyles.overlayContent}>
              <ProgressBar progress={mapImportProgress.progress} width={200}/>
              <Text style={overlayStyles.statusMessageText}>
                {mapImportProgress.label} — {Math.round(mapImportProgress.progress * 100)}%
              </Text>
            </View>
          )}
          {isShowingStatusMessages && (
            <Text style={overlayStyles.statusMessageText}>{statusMessages.join('\n')}</Text>
          )}
        </View>
      )}
      {!isModalLoading && !isError && isProjectLoad && !isShowingDatasetPreferences && (
        <OutlineButton onPress={() => setIsDatasetPreferencesSelected(true)} title={'Show Datasets'}/>
      )}
      {isShowingDatasetPreferences && isProjectLoad && <DatasetPreferences/>}
    </ModalWrapper>
  );
};

export default StatusModal;
