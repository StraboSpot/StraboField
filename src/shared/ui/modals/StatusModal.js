import React, {useEffect, useState} from 'react';
import {Platform, Text, View} from 'react-native';

import ProgressBar from 'react-native-progress/Bar';
import {useDispatch, useSelector} from 'react-redux';

import ModalWrapper from './ModalWrapper';
import overlayStyles from './overlay.styles';
import {DOWNLOAD_STEP} from '../../../modules/connections/connections.constants';
import {setIsProjectLoadSelectionModalVisible, setIsStatusMessagesModalVisible} from '../../../modules/home/home.slice';
import DatasetPreferences from '../../../modules/project/datasets/DatasetPreferences';
import {getDownloadSummaryItems} from '../../../modules/project/load/download.helpers';
import LottieAnimations from '../../../utils/animations/LottieAnimations';
import {isEmpty} from '../../helpers';
import {MODAL_WIDTH_NARROW} from '../../styles.constants';
import OutlineButton from '../buttons/OutlineButton';
import {TransferChecklist, TransferSubsteps, TransferSummary} from '../TransferProgress';

// The steps of a project download, listed as a checklist while it runs
const DOWNLOAD_STEPS = [
  {key: DOWNLOAD_STEP.PROJECT, label: 'Get project'},
  {key: DOWNLOAD_STEP.DATASETS, label: 'Get datasets and Spots'},
];

const StatusModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const currentProjectId = useSelector(state => state.project.project?.id);
  const isModalLoading = useSelector(state => state.home.loading.modal);
  const isProjectLoad = useSelector(state => state.home.isProjectLoadStatus);
  const isProjectLoadSelectionModalVisible = useSelector(state => state.home.isProjectLoadSelectionModalVisible);
  const isStatusMessagesModalVisible = useSelector(state => state.home.isStatusMessagesModalVisible);
  const mapImportProgress = useSelector(state => state.home.mapImportProgress);
  const projectDownload = useSelector(state => state.home.projectDownload);
  const statusMessages = useSelector(state => state.home.statusMessages);

  /* Local State */

  const [isDatasetPreferencesSelected, setIsDatasetPreferencesSelected] = useState(false);

  /* Derived Variables */

  // A download says when it failed. The other flows' failure headlines ('Error ...', 'Upload Failed!') are matched,
  // without tripping on benign progress lines like 'Failed Images: 0/5'.
  const isError = projectDownload ? !!projectDownload.errorMessage
    : statusMessages.some(msg => /^(Error|Failed)|Failed!/i.test(msg));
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

  const getHeaderTitle = () => {
    if (isShowingDatasetPreferences) return 'Dataset Preferences';
    if (!projectDownload) return 'Status';
    if (projectDownload.errorMessage) return 'Download Failed';
    return projectDownload.result ? 'Download Complete' : 'Downloading';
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
      width: Platform.OS === 'web' ? 400 : MODAL_WIDTH_NARROW,
    };
  };

  /* Render Functions */

  // While it runs, a checklist of its steps, each dataset checked off under its own; once it ends, what it brought in, or why it failed, in their place. What
  // didn't stop it shows under either.
  const renderProjectDownload = () => {
    const {datasets, doneDatasetIds, doneStepKeys, errorMessage, isWaitingForSync, result, warnings} = projectDownload;
    return (
      <View style={{paddingHorizontal: 20}}>
        {errorMessage || result ? <LottieAnimations doesLoop={false} type={errorMessage ? 'error' : 'complete'}/> : (
          <TransferChecklist
            doneStepKeys={doneStepKeys}
            isWaitingForSync={isWaitingForSync}
            renderUnderStep={key => key === DOWNLOAD_STEP.DATASETS && datasets.length > 0 && (
              <TransferSubsteps doneKeys={doneDatasetIds} steps={datasets.map(({id, name}) => ({key: id, label: name}))}/>
            )}
            steps={DOWNLOAD_STEPS}
          />
        )}
        <TransferSummary items={result ? getDownloadSummaryItems(result) : []} warnings={warnings}/>
        {!!errorMessage && <Text style={overlayStyles.statusMessageText}>{errorMessage}</Text>}
      </View>
    );
  };

  /* View */

  return (
    <ModalWrapper
      actionTitle={'Ok'}
      closeModal={closeModal}
      headerTitle={getHeaderTitle()}
      isLoading={isModalLoading && !isShowingDatasetPreferences}
      isVisible={isStatusMessagesModalVisible && !isWaitingForWebProjectLoad}
      onActionPressed={closeModal}
      onCancelPress={closeModal}
      overlayStyleOverride={getOverlayStyle()}
      showActionButton={isShowingDatasetPreferences}
      showCancelButton={false}
      showCloseButton={!isModalLoading || isShowingDatasetPreferences}
    >
      {!isShowingDatasetPreferences && projectDownload && isShowingStatusMessages && renderProjectDownload()}
      {!isShowingDatasetPreferences && !projectDownload && (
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
