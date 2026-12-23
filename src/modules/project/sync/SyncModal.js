import React, {useEffect, useRef, useState} from 'react';
import {Text, View} from 'react-native';

import {Button} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import ImageUploadProgress from './ImageUploadProgress';
import {getSyncSummaryItems, joinWithAnd} from './sync.helpers';
import syncConflictStyles from './syncConflict.styles';
import SyncConflictChoices from './SyncConflictChoices';
import syncModalStyles from './syncModal.styles';
import {selectConflictedSpots, selectIsProjectMissingOnServer} from '../../../services/files/syncConflicts.helpers';
import useSync from '../../../services/network/useSync';
import commonStyles from '../../../shared/common.styles';
import {isEmpty, pluralize, toError} from '../../../shared/helpers';
import {MODAL_WIDTH_NARROW, MODAL_WIDTH_WIDE, SMALL_TEXT_SIZE, WARNING_COLOR} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import {IconRow, TransferChecklist, TransferSummary} from '../../../shared/ui/TransferProgress';
import {store} from '../../../store/ConfigureStore';
import LottieAnimations from '../../../utils/animations/LottieAnimations';
import {SYNC_STATUS, SYNC_STEP} from '../../connections/connections.constants';
import {choseUploadProjectAgain, setSyncAfterEditsRequested} from '../../connections/connections.slice';
import {clearedStatusMessages, setIsProgressModalVisible} from '../../home/home.slice';
import {BACKUP_ICON_NAMES, ICON_TYPE} from '../backup/backup.constants';
import {setIsImageTransferring} from '../projects.slice';

// The steps of a sync, listed as a checklist while it runs
const SYNC_STEPS = [
  {key: SYNC_STEP.SEND, label: 'Send changes'},
  {key: SYNC_STEP.IMAGES, label: 'Upload images'},
  {key: SYNC_STEP.BRING_IN, label: 'Bring in changes'},
];

// The header for each state. An error with a summary is a sync that ran to its end but left something unsent.
const getModalTitle = (syncState, hasSummary) => ({
  'complete': 'Sync Complete',
  'conflicts': 'Resolve Sync Conflicts',
  'error': hasSummary ? 'Sync Finished With Errors' : 'Sync Failed',
  'kept on device': 'Not Synced',
  'not started': 'Sync Project',
  'syncing': 'Syncing',
  'unsaved edits': 'Waiting to Sync',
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
  const datasetDeleteConflictCount = useSelector(state => state.connections.conflictedDatasetDeletes.length);
  const datasetNameConflictCount = useSelector(state => state.connections.conflictedDatasetNames.length);
  const endpoint = useSelector(state => state.connections.databaseEndpoint);
  const isAfterSyncActionSpotUnsent = useSelector(
    state => state.project.sampleSpotIdsToUpload.includes(afterSyncActionSpotId));
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const isImageTransferring = useSelector(state => state.project.isImageTransferring);
  const isProjectMissingOnServer = useSelector(selectIsProjectMissingOnServer);
  const projectName = useSelector(state => state.project.project?.description?.project_name);
  const projectPartConflictCount = useSelector(state => state.connections.conflictedProjectParts.length);
  const spotConflictCount = useSelector(state => selectConflictedSpots(state).length);

  const {backupStatusMessage, syncProjectNow} = useSync();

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

  const isEnded = ['complete', 'error', 'kept on device', 'unsaved edits'].includes(syncState);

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
    closeModal();
  };

  const handleResolveConflictsPressed = () => setSyncState('conflicts');

  // Changes the choice to keep it on this device only, and sends it all now
  const handleUploadAgainPressed = () => {
    dispatch(choseUploadProjectAgain());
    initiateSync();
  };

  /* Logic Helpers */

  const initiateSync = async () => {
    setDoneStepKeys([]);
    setSummaryItems([]);
    if (store.getState().connections.isAutoSyncing) return setSyncState('waiting');
    setSyncState('syncing');
    try {
      dispatch(clearedStatusMessages());
      isImageTransferring && dispatch(setIsImageTransferring(false));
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
      // The changes are behind this modal, so auto sync runs the sync once they are saved or discarded
      if (result.status === SYNC_STATUS.UNSAVED_EDITS) {
        dispatch(setSyncAfterEditsRequested(true));
        return setSyncState('unsaved edits');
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
    setSummaryItems(getSyncSummaryItems(result, store.getState().project.datasets));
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
        <TransferSummary items={summaryItems}/>
        {renderBackupWarning()}
        <Text style={{marginTop: 24, textAlign: 'center'}}>{errorMessage}</Text>
        {renderChangeConflicts()}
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

  // Spots, deleted datasets, dataset names and parts of the project changed here and on the server wait for the user
  // whatever the sync, so they are chosen between here rather than in another modal: "2 Spots and 1 part of the project
  // changed here and on the server."
  const renderChangeConflicts = () => {
    const conflictTexts = [
      spotConflictCount && pluralize(spotConflictCount, 'Spot'),
      datasetDeleteConflictCount && pluralize(datasetDeleteConflictCount, 'deleted dataset'),
      datasetNameConflictCount && pluralize(datasetNameConflictCount, 'dataset name'),
      projectPartConflictCount && `${projectPartConflictCount} ${projectPartConflictCount === 1 ? 'part' : 'parts'} of`
        + ' the project',
    ].filter(Boolean);
    if (!isEnded || isEmpty(conflictTexts)) return;
    return (
      <View style={{alignItems: 'center', paddingTop: 16}}>
        <IconRow
          // As the status bar marks a conflict
          icon={{color: WARNING_COLOR, name: BACKUP_ICON_NAMES.CONFLICT, type: ICON_TYPE}}
          text={`${joinWithAnd(conflictTexts)} changed here and on the server.`}
        />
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

  // While it runs, a checklist of its steps, with the image upload's progress under its own step; once it ends, what it
  // did in their place
  const renderSyncProgress = () => (
    <View style={{paddingHorizontal: 20}}>
      {isEnded ? (
        <>
          <LottieAnimations doesLoop={false} type={'complete'}/>
          <TransferSummary items={summaryItems}/>
        </>
      ) : (
        <TransferChecklist
          doneStepKeys={doneStepKeys}
          isWaitingForSync={syncState === 'waiting'}
          renderUnderStep={key => key === SYNC_STEP.IMAGES && (
            <ImageUploadProgress style={syncModalStyles.imageUploadingProgressContainer}/>
          )}
          steps={SYNC_STEPS}
        />
      )}
      {renderBackupWarning()}
      {renderChangeConflicts()}
    </View>
  );

  const renderUnsavedEditsView = () => (
    <Text style={[overlayStyles.contentText, {padding: 10}]}>
      You have unsaved changes. The sync will start once you save or discard them.
    </Text>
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
      overlayStyleOverride={{height: 'auto', width: syncState === 'conflicts' ? MODAL_WIDTH_WIDE : MODAL_WIDTH_NARROW}}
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
            : syncState === 'unsaved edits' ? renderUnsavedEditsView()
              : syncState !== 'error' ? renderSyncProgress()
                : renderErrorView()}
    </ModalWrapper>
  );
};

export default SyncModal;
