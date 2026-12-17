import React, {useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Text, View} from 'react-native';

import {Button, Icon} from '@rn-vui/base';
import ProgressBar from 'react-native-progress/Bar';
import {useDispatch, useSelector} from 'react-redux';

import {getSyncSummaryItems, SYNC_DIRECTION} from './sync.helpers';
import syncConflictStyles from './syncConflict.styles';
import SyncConflictChoices from './SyncConflictChoices';
import syncModalStyles from './syncModal.styles';
import {selectIsProjectMissingOnServer} from '../../../services/files/syncConflicts.helpers';
import useSync from '../../../services/network/useSync';
import commonStyles from '../../../shared/common.styles';
import {pluralize, toError} from '../../../shared/helpers';
import {
  MEDIUMGREY,
  POSITIVE_COLOR,
  PRIMARY_ACCENT_COLOR,
  SMALL_TEXT_SIZE,
  WARNING_COLOR,
} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import {store} from '../../../store/ConfigureStore';
import LottieAnimations from '../../../utils/animations/LottieAnimations';
import {SYNC_STATUS, SYNC_STEP} from '../../connections/connections.constants';
import {choseUploadProjectAgain, updatedProjectTransferProgress} from '../../connections/connections.slice';
import {clearedStatusMessages, setIsProgressModalVisible} from '../../home/home.slice';
import {BACKUP_ICON_NAMES, ICON_TYPE} from '../backup/backup.constants';
import {setIsImageTransferring} from '../projects.slice';

// The steps of a sync, listed as a checklist while it runs
const STEPS = [
  {key: SYNC_STEP.SEND, label: 'Send changes'},
  {key: SYNC_STEP.IMAGES, label: 'Upload images'},
  {key: SYNC_STEP.BRING_IN, label: 'Bring in changes'},
];

// The state of a step in the checklist, as its icon shows it and a screen reader says it
const STEP_STATE = {DONE: 'done', RUNNING: 'running', WAITING: 'waiting'};

// The icon of a step done or waiting. One running shows a spinner.
const STEP_ICONS = {
  [STEP_STATE.DONE]: {color: POSITIVE_COLOR, name: 'checkmark-circle'},
  [STEP_STATE.WAITING]: {color: MEDIUMGREY, name: 'ellipse-outline'},
};

// The arrow before a row of the summary, by the way it went
const DIRECTION_ICONS = {[SYNC_DIRECTION.RECEIVED]: 'arrow-down', [SYNC_DIRECTION.SENT]: 'arrow-up'};

// The header for each state. An error with a summary is a sync that ran to its end but left something unsent.
const getModalTitle = (syncState, hasSummary) => ({
  'complete': 'Sync Complete',
  'conflicts': 'Resolve Sync Conflicts',
  'error': hasSummary ? 'Sync Finished With Errors' : 'Sync Failed',
  'kept on device': 'Not Synced',
  'not started': 'Sync Project',
  'syncing': 'Syncing',
  'waiting': 'Syncing',
}[syncState]);

// What pressing Sync does, on the screen before it
const SYNC_DESCRIPTION_LINES = [
  'Sends the changes made on this device to the server.',
  'Brings in changes made on other devices.',
  'Asks you which copy to keep when something changed in both places.',
  'Images are synced too, even on cellular data.',
];

const SyncModal = ({
  afterSyncActionSpotId,
  afterSyncActionTitle,
  autoStart,
  closeModal,
  isVisible,
  onAfterSyncActionPressed,
}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const datasetConflictCount = useSelector(state => state.connections.conflictedDatasetIds.length);
  const endpoint = useSelector(state => state.connections.databaseEndpoint);
  const isAfterSyncActionSpotUnsent = useSelector(
    state => state.project.sampleSpotIdsToUpload.includes(afterSyncActionSpotId));
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const isImageTransferring = useSelector(state => state.project.isImageTransferring);
  const isProjectMissingOnServer = useSelector(selectIsProjectMissingOnServer);
  const projectName = useSelector(state => state.project.project?.description?.project_name);
  const projectTransferProgress = useSelector(state => state.connections.projectTransferProgress);
  const spotConflictCount = useSelector(state => state.connections.conflictedSpots.length);

  const {backupStatusMessage, currentImageStatus, resetImageUploadState, syncProjectNow, totalImages} = useSync();

  /* Local State */

  // Lets the effects below call the latest initiateSync without depending on it (it's defined later).
  const initiateSyncRef = useRef(() => {});

  // The steps (SYNC_STEP) the running sync has ended
  const [doneStepKeys, setDoneStepKeys] = useState([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [summaryItems, setSummaryItems] = useState([]);
  // 'waiting' is for a sync already running when this one was asked for
  const [syncState, setSyncState] = useState('not started');

  /* Derived Variables */

  // A caller can offer a next step once the sync is done, e.g. going on to the uploaded sample on strabospot.org. It
  // waits for the Spot it needs on the server (afterSyncActionSpotId), which a conflict can keep from going up.
  const isAfterSyncActionShown = syncState === 'complete' && !!onAfterSyncActionPressed && !isAfterSyncActionSpotUnsent;

  const isEnded = syncState === 'complete' || syncState === 'error' || syncState === 'kept on device';

  // A dataset in conflict whole, or a project the server no longer has, stops the sync, which starts again by itself
  // once the last is decided, but can find another sync running and not start. Sync is offered then: with one left it
  // would just show it again. Spots left in conflict don't stop a sync, so it is offered with them.
  const isSyncResumable = syncState === 'conflicts' && datasetConflictCount === 0 && !isProjectMissingOnServer;

  /* Side Effects */

  // When opened from somewhere that asked for a sync (Sync Now, Get IGSN), skip the confirmation screen and start the
  // sync immediately so the modal shows live sync status.
  useEffect(() => {
    if (isVisible && autoStart && syncState === 'not started') initiateSyncRef.current();
  }, [isVisible, autoStart]);

  // A sync already running when this one was asked for is let finish, then this one runs
  useEffect(() => {
    if (syncState === 'waiting' && !isAutoSyncing) initiateSyncRef.current();
  }, [syncState, isAutoSyncing]);

  /* Event Handlers */

  const handleActionPressed = async () => {
    if (isAfterSyncActionShown) {
      handleClosePress();
      onAfterSyncActionPressed();
    }
    else if (syncState === 'not started' || syncState === 'conflicts') await initiateSync();
    else if (isEnded) handleClosePress();
  };

  // A choice made on the conflict screen and not yet sent goes up with a sync the screen asks for as it closes
  const handleClosePress = () => {
    setSyncState('not started');
    setDoneStepKeys([]);
    setSummaryItems([]);
    resetImageUploadState();
    closeModal();
  };

  const handleResolveConflictsPressed = () => setSyncState('conflicts');

  // Changes the choice to keep it on this device only, and sends it all now
  const handleUploadAgainPressed = () => {
    dispatch(choseUploadProjectAgain());
    initiateSync();
  };

  /* Logic Helpers */

  // Done once the sync says so; running if it is the first step not yet done, as the steps run in order
  const getStepState = (key) => {
    if (doneStepKeys.includes(key)) return STEP_STATE.DONE;
    const runningStep = STEPS.find(step => !doneStepKeys.includes(step.key));
    return syncState !== 'waiting' && runningStep?.key === key ? STEP_STATE.RUNNING : STEP_STATE.WAITING;
  };

  const initiateSync = async () => {
    setDoneStepKeys([]);
    setSummaryItems([]);
    if (store.getState().connections.isAutoSyncing) return setSyncState('waiting');
    setSyncState('syncing');
    try {
      dispatch(clearedStatusMessages());
      isImageTransferring && dispatch(setIsImageTransferring(false));
      dispatch(updatedProjectTransferProgress(0));
      // Nothing goes up while a dataset is in conflict whole. The user chooses which copy to keep for each here, and
      // the sync starts over once the last is decided, ending this one first so that Keep Device can upload.
      const result = await syncProjectNow({onStepDone: stepKey => setDoneStepKeys(keys => [...keys, stepKey])});
      // Another sync modal's sync leaves this one on its Sync button, to try again
      if (result.status === SYNC_STATUS.BUSY) {
        setSyncState('not started');
        return alert('Sync In Progress', result.busyMessage);
      }
      if (result.status === SYNC_STATUS.CONFLICTS || result.status === SYNC_STATUS.MISSING_ON_SERVER) {
        return handleResolveConflictsPressed();
      }
      if (result.status === SYNC_STATUS.KEPT_ON_DEVICE) return setSyncState('kept on device');
      if (result.status === SYNC_STATUS.PROJECT_CHANGED) throw Error('Another project was opened during the sync.');
      dispatch(setIsProgressModalVisible(false));
      showSyncResult(result);
    }
    catch (err) {
      console.error('Error syncing', err);
      setErrorMessage(toError(err).message);
      setSyncState('error');
    }
  };

  initiateSyncRef.current = initiateSync;

  // What the sync did, then anything that didn't make it to the server, which is an error, as with auto sync off
  // nothing sends it until asked. Images not on the device can't be sent by another sync, so only the rest say to
  // retry.
  const showSyncResult = (result) => {
    const {hasUnsentDatasets, imageError, imageStatus = {}} = result;
    const {failed = 0, imagesNotFound = 0} = imageStatus;
    setSummaryItems(getSyncSummaryItems(result));
    const retryableErrors = [];
    if (imageError) retryableErrors.push(`Images couldn't be uploaded: ${toError(imageError).message}`);
    if (failed > 0) retryableErrors.push(`${pluralize(failed, 'image')} failed to upload.`);
    if (hasUnsentDatasets) retryableErrors.push('Some changes weren\'t sent, as the server changed during the sync.');
    const errors = retryableErrors.length ? [...retryableErrors, 'Sync again to retry.'] : [];
    if (imagesNotFound > 0) {
      errors.push(`${pluralize(imagesNotFound, 'image')} ${imagesNotFound === 1 ? 'isn\'t' : 'aren\'t'} on this device,`
        + ' so ' + (imagesNotFound === 1 ? 'it' : 'they') + ' couldn\'t be uploaded.');
    }
    setErrorMessage(errors.join('\n\n'));
    setSyncState(errors.length > 0 ? 'error' : 'complete');
  };

  /* Render Functions */

  // A backup that couldn't be saved first is the one thing about it worth saying
  const renderBackupWarning = () => !!backupStatusMessage && (
    <Text style={syncModalStyles.messageText}>{backupStatusMessage}</Text>
  );

  const renderErrorView = () => {
    return (
      <View style={{padding: 20}}>
        <LottieAnimations
          doesLoop={false}
          type={'error'}
        />
        {renderSummary()}
        {renderBackupWarning()}
        <Text style={{marginTop: 24, textAlign: 'center'}}>{errorMessage}</Text>
        {renderSpotConflicts()}
      </View>
    );
  };

  // A line of the result, after an icon when there is one ({color, name, type})
  const renderIconRow = ({icon, text}) => (
    <View key={text} style={syncModalStyles.summaryRow}>
      {icon && <Icon {...icon} size={18}/>}
      <Text style={syncModalStyles.summaryText}>{text}</Text>
    </View>
  );

  const renderImageUploadingProgress = () => {
    const {failed, success} = currentImageStatus;
    return (
      <View style={syncModalStyles.imageUploadingProgressContainer}>
        <Text>{`${success + failed} of ${totalImages}`}</Text>
        <ProgressBar
          borderRadius={20}
          height={15}
          progress={projectTransferProgress}
          style={{marginVertical: 5}}
          width={250}
        />
        {failed > 0 && <Text>{`Failed: ${failed}`}</Text>}
      </View>
    );
  };

  const renderInitialSyncView = () => (
    <View>
      <Text style={[overlayStyles.contentText, syncModalStyles.projectText]}>
        {'Project: '}<Text style={{fontWeight: 'bold'}}>{projectName}</Text>
      </Text>
      {endpoint.isSelected && <Text style={commonStyles.importantText}>Syncing with: {endpoint.endpoint}</Text>}
      <View style={syncModalStyles.descriptionContainer}>
        {SYNC_DESCRIPTION_LINES.map(line => (
          <Text key={line} style={[overlayStyles.contentText, syncModalStyles.descriptionText]}>
            {'• ' + line}
          </Text>
        ))}
      </View>
    </View>
  );

  // Chosen when the server no longer had it, which Upload It Again changes
  const renderKeptOnDeviceView = () => (
    <View style={{alignItems: 'center', padding: 10}}>
      <Text style={[overlayStyles.contentText, {paddingTop: 10}]}>
        This project is kept on this device only, so it isn't synced. It's no longer on the server.
      </Text>
      <Button
        buttonStyle={{borderRadius: 8, marginTop: 8, paddingHorizontal: 12}}
        onPress={handleUploadAgainPressed}
        title={'Upload It Again'}
        titleStyle={{fontSize: SMALL_TEXT_SIZE}}
        type={'outline'}
      />
    </View>
  );

  // Spots changed here and on the server wait for the user whatever the sync, so they are chosen between here rather
  // than in another modal
  const renderSpotConflicts = () => {
    if (!isEnded || spotConflictCount === 0) return;
    return (
      <View style={{alignItems: 'center', paddingTop: 16}}>
        {renderIconRow({
          // As the status bar marks a conflict
          icon: {color: WARNING_COLOR, name: BACKUP_ICON_NAMES.CONFLICT, type: ICON_TYPE},
          text: `${pluralize(spotConflictCount, 'Spot')} changed here and on the server.`,
        })}
        <Button
          buttonStyle={[syncConflictStyles.resolveConflictsButton, {marginTop: 8}]}
          onPress={handleResolveConflictsPressed}
          title={'Resolve Conflicts'}
          titleStyle={syncConflictStyles.resolveConflictsTitle}
          type={'outline'}
        />
      </View>
    );
  };

  // A step of the checklist with an icon for its state: a check once done, a spinner while running, a hollow circle
  // until then. None runs while waiting for another sync. The image upload's progress shows under its own step.
  const renderStep = ({key, label}) => {
    const stepState = getStepState(key);
    return (
      <View key={key}>
        <View accessibilityLabel={`${label}: ${stepState}`} style={syncModalStyles.stepRow}>
          <View style={syncModalStyles.stepIcon}>
            {stepState === STEP_STATE.RUNNING ? <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
              : <Icon {...STEP_ICONS[stepState]} size={22} type={'ionicon'}/>}
          </View>
          <Text style={stepState === STEP_STATE.WAITING && syncModalStyles.waitingStepText}>{label}</Text>
        </View>
        {key === SYNC_STEP.IMAGES && isImageTransferring && renderImageUploadingProgress()}
      </View>
    );
  };

  // What the sync did, a row each with an arrow for the way it went
  const renderSummary = () => summaryItems.length > 0 && (
    <View style={syncModalStyles.summaryContainer}>
      {summaryItems.map(({direction, text}) => renderIconRow({
        icon: direction && {color: PRIMARY_ACCENT_COLOR, name: DIRECTION_ICONS[direction], type: 'ionicon'},
        text: text,
      }))}
    </View>
  );

  // While it runs, a checklist of its steps; once it ends, what it did in their place
  const renderSyncProgress = () => (
    <View>
      {isEnded ? (
        <>
          <LottieAnimations doesLoop={false} type={'complete'}/>
          {renderSummary()}
        </>
      ) : (
        <View style={syncModalStyles.stepsContainer}>
          {syncState === 'waiting' && (
            <Text style={syncModalStyles.messageText}>Waiting for the sync already running...</Text>
          )}
          {STEPS.map(renderStep)}
        </View>
      )}
      {renderBackupWarning()}
      {renderSpotConflicts()}
    </View>
  );

  /* View */

  return (
    <ModalWrapper
      actionTitle={isAfterSyncActionShown ? afterSyncActionTitle : isEnded ? 'OK' : 'Sync'}
      cancelTitle={isAfterSyncActionShown ? 'OK' : undefined}
      closeModal={handleClosePress}
      headerTitle={getModalTitle(syncState, summaryItems.length > 0)}
      isLoading={syncState === 'syncing' || syncState === 'waiting'}
      isVisible={isVisible}
      onActionPressed={handleActionPressed}
      onCancelPress={handleClosePress}
      overlayStyleOverride={{height: 'auto'}}
      showActionButton={syncState === 'not started' || isEnded || isSyncResumable}
      showCancelButton={syncState === 'not started' || syncState === 'conflicts' || isAfterSyncActionShown}
      showCloseButton
    >
      {syncState === 'not started' ? renderInitialSyncView()
        : syncState === 'conflicts' ? (
            // The sync started again once the last is decided sends whatever the choices changed
            <SyncConflictChoices onLastResolved={() => initiateSync()}/>
          )
          : syncState === 'kept on device' ? renderKeptOnDeviceView()
            : syncState !== 'error' ? renderSyncProgress()
              : renderErrorView()}
    </ModalWrapper>
  );
};

export default SyncModal;
