import React from 'react';
import {Platform, Text, View} from 'react-native';

import {Button, Icon} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import AutoSaveCountdown from './AutoSaveCountdown';
import {BACKUP_ICON_NAMES, ICON_TYPE} from './backup.constants';
import {
  isDatasetInConflict,
  selectConflictCount,
  selectConflictedSpots,
  selectIsProjectKeptOnDevice,
  selectIsProjectMissingOnServer,
  selectIsUploadPending,
  selectPendingUploadDatasetIds,
} from '../../../services/files/syncConflicts.helpers';
import commonStyles from '../../../shared/common.styles';
import {pluralize} from '../../../shared/helpers';
import {
  MODAL_WIDTH_NARROW,
  PRIMARY_ACCENT_COLOR,
  SMALL_TEXT_SIZE,
  WARNING_COLOR,
} from '../../../shared/styles.constants';
import {MODAL_TRANSITION_DELAY} from '../../../shared/ui/modals/modal.constants';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import SectionDivider from '../../../shared/ui/SectionDivider';
import {requestedSyncNow, setNextAutoSaveTime} from '../../connections/connections.slice';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {setIsSyncConflictModalVisible} from '../../home/home.slice';
import {selectHasUnsavedEdits} from '../../home/useUnsavedEdit';
import AutoSyncCountdown from '../sync/AutoSyncCountdown';
import ImageUploadProgress from '../sync/ImageUploadProgress';
import syncConflictStyles from '../sync/syncConflict.styles';

// onSyncNow, given this modal's onClose, closes it and opens the sync modal (useSyncModal's startSyncFromStatusModal)
const BackupStatusModal = ({isVisible, onClose, onSyncNow}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const conflictCount = useSelector(selectConflictCount);
  const conflictedDatasetDeletes = useSelector(state => state.connections.conflictedDatasetDeletes);
  const conflictedDatasetIds = useSelector(state => state.connections.conflictedDatasetIds);
  const conflictedDatasetNames = useSelector(state => state.connections.conflictedDatasetNames);
  const conflictedProjectPartCount = useSelector(state => state.connections.conflictedProjectParts.length);
  const conflictedSpots = useSelector(selectConflictedSpots);
  const datasets = useSelector(state => state.project.datasets);
  const hasUnsavedEdits = useSelector(selectHasUnsavedEdits);
  const incomingChanges = useSelector(state => state.connections.incomingChanges);
  const isAutoSaving = useSelector(state => state.connections.isAutoSaving);
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const isImageUploading = useSelector(state => !!state.connections.imageUploadProgress);
  const isLocalSaveNeeded = useSelector(state => state.connections.isLocalSaveNeeded);
  const isPendingImagesChanges = useSelector(state => state.connections.isPendingImagesChanges);
  const isProjectKeptOnDevice = useSelector(selectIsProjectKeptOnDevice);
  const isProjectMissingOnServer = useSelector(selectIsProjectMissingOnServer);
  const isTransferringImages = useSelector(state => state.connections.isTransferringImages);
  const isUploadPending = useSelector(selectIsUploadPending);
  const isWifiOnlyForImages = useSelector(state => state.connections.isWifiOnlyForImages);
  const pendingUploadDatasetIds = useSelector(selectPendingUploadDatasetIds);
  const project = useSelector(state => state.project.project);

  const isOnline = useIsConnectionAvailable();

  /* Derived Variables */

  // Each dataset in conflict whole, then each with Spots in conflict and how many. A dataset in conflict whole is kept
  // whole, its Spots with it, so it is listed once.
  const spotConflictCounts = conflictedSpots
    .filter(({datasetId}) => !isDatasetInConflict(conflictedDatasetIds, datasetId))
    .reduce((counts, {datasetId}) => ({...counts, [datasetId]: (counts[datasetId] || 0) + 1}), {});
  const conflictDescriptions = [
    ...(isProjectMissingOnServer ? ['Project: no longer on the server'] : []),
    ...(conflictedProjectPartCount ? ['Project: ' + pluralize(conflictedProjectPartCount, 'change')] : []),
    ...conflictedDatasetIds.map(id => datasets[id]?.name).filter(Boolean).map(name => 'Dataset: ' + name),
    ...conflictedDatasetDeletes.map(({name}) => `Dataset: ${name}, deleted here`),
    ...conflictedDatasetNames.filter(({datasetId}) => datasets[datasetId]
      && !isDatasetInConflict(conflictedDatasetIds, datasetId))
      .map(({datasetId}) => `Dataset: ${datasets[datasetId].name}, name`),
    ...Object.entries(spotConflictCounts).filter(([id]) => datasets[id])
      .map(([id, count]) => `Dataset: ${datasets[id].name}, ${pluralize(count, 'Spot')}`),
  ];
  const projectName = project?.description?.project_name || 'Current Project';
  // What a check between syncs found on the server: the datasets changed there, or with none, the project's own record
  const incomingDatasetNames = incomingChanges?.datasetNames || [];
  const incomingDescriptions = incomingDatasetNames.length ? incomingDatasetNames.map(name => 'Dataset: ' + name)
    : incomingChanges ? ['Project: ' + projectName] : [];
  const isConflictPending = conflictCount > 0;
  const isImagesPending = isPendingImagesChanges || isTransferringImages;
  const isImagesOnlyPending = isImagesPending && !isUploadPending && !isAutoSyncing;
  // Uploads and downloads save first even with auto save off, so a running save counts too
  const isSavePending = isAutoSaving || isLocalSaveNeeded;
  const isSyncPending = isUploadPending || isImagesPending;
  // The web has no device to save to and no images waiting, and sends each change a moment after it is made rather than
  // on a timer, so it shows only the sync and its conflicts
  const isWeb = Platform.OS === 'web';
  const pendingDatasetNames = pendingUploadDatasetIds.map(id => datasets[id]?.name).filter(Boolean);

  /* Event Handlers */

  // iOS drops a modal presented while another dismisses, so there the conflicts wait out this one's dismiss, timed as
  // the home screen's modal queue does it, as onDismiss isn't always delivered
  const handleResolveConflicts = () => {
    onClose();
    const showConflicts = () => dispatch(setIsSyncConflictModalVisible(true));
    if (Platform.OS === 'ios') setTimeout(showConflicts, MODAL_TRANSITION_DELAY);
    else showConflicts();
  };

  // On a device the sync shows in the sync modal, as from the Sync button. The web keeps it to its own sync cycle,
  // which also reports the save to the dialog waiting for it, retries and times its pulls.
  const handleSyncNow = () => {
    if (!isWeb) return onSyncNow(onClose);
    dispatch(requestedSyncNow());
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={onClose}
      headerTitle={'Backup & Sync Status'}
      isVisible={isVisible}
      onBackdropPress={onClose}
      overlayStyleOverride={{height: 'auto', width: MODAL_WIDTH_NARROW}}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton
    >
      {/* Both sections always show, saying when auto save or auto sync is off or has nothing to do */}
      {!isWeb && (
        <View>
          <SectionDivider
            dividerText={isAutoSaving ? 'Saving to Device…'
              : isLocalSaveNeeded ? 'Pending Device Save'
                : 'No Changes to Save'}
            leftIcon={<Icon name={BACKUP_ICON_NAMES.SAVE} size={18} type={ICON_TYPE}/>}
            subtitle={'All datasets · Excludes images & offline maps'}
          />
          <View style={{alignItems: 'center', flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 5}}>
            <Icon color={PRIMARY_ACCENT_COLOR} name={BACKUP_ICON_NAMES.CLOCK} size={20} type={ICON_TYPE}/>
            <View style={{flex: 1, paddingLeft: 6}}>
              <AutoSaveCountdown/>
            </View>
            {/* Works with auto save off too: the auto save timer runs a time set for now, then schedules nothing */}
            {!isAutoSaving && isLocalSaveNeeded && (
              <Button
                buttonStyle={{borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6}}
                onPress={() => dispatch(setNextAutoSaveTime(Date.now()))}
                title={'Save Now'}
                titleStyle={{color: PRIMARY_ACCENT_COLOR, fontSize: SMALL_TEXT_SIZE}}
                type={'outline'}
              />
            )}
          </View>
          {isSavePending ? (
            <>
              <Text style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
                {'Project: ' + projectName}
              </Text>
              <Text style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
                {'Datasets: All will be saved'}
              </Text>
            </>
          ) : (
            <Text style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
              {'No changes since the last save'}
            </Text>
          )}
        </View>
      )}
      <View>
        <SectionDivider
          dividerText={isAutoSyncing ? 'Syncing with Server…'
            : isImagesOnlyPending ? 'Pending Image Upload'
              : 'Pending Server Sync'}
          leftIcon={(
            <Icon
              name={isImagesOnlyPending ? BACKUP_ICON_NAMES.IMAGE : BACKUP_ICON_NAMES.SYNC}
              size={18}
              type={ICON_TYPE}
            />
          )}
          subtitle={isProjectKeptOnDevice ? 'Kept on this device only · Not synced'
            : isImagesOnlyPending ? 'Images only'
              : isSyncPending ? (isWeb ? 'Sent a moment after each change' : 'Changed datasets only')
                : incomingChanges ? 'No local changes · Changes on the server to bring in'
                  : 'No local changes · Will check server for updates'}
        />
        <View style={{alignItems: 'center', flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 5}}>
          {/* The web has no countdown to show, only that a sync is waiting */}
          {(!isWeb || hasUnsavedEdits) && (
            <>
              <Icon color={PRIMARY_ACCENT_COLOR} name={BACKUP_ICON_NAMES.CLOCK} size={20} type={ICON_TYPE}/>
              <View style={{flex: 1, paddingLeft: 6}}>
                <AutoSyncCountdown/>
              </View>
            </>
          )}
          {!isAutoSyncing && isOnline && (
            <Button
              buttonStyle={{borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6}}
              onPress={handleSyncNow}
              title={'Sync Now'}
              titleStyle={{color: PRIMARY_ACCENT_COLOR, fontSize: SMALL_TEXT_SIZE}}
              type={'outline'}
            />
          )}
        </View>
        {isUploadPending && (
          <Text style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
            {'Project: ' + projectName}
          </Text>
        )}
        {pendingDatasetNames.map(name => (
          <Text key={name} style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
            {'Dataset: ' + name}
          </Text>
        ))}
        {/* An auto sync's images show as they go up, as the Sync button's do in the sync modal */}
        {isImageUploading ? (
          <View style={{paddingHorizontal: 10, paddingVertical: 8}}>
            <Text style={[commonStyles.listItemTitle, {paddingBottom: 4}]}>{'Images: Uploading'}</Text>
            <ImageUploadProgress/>
          </View>
        ) : isSyncPending ? (!isWeb && (
          <Text style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
            {'Images: ' + (isImagesPending ? 'Pending upload' + (isWifiOnlyForImages ? ' (Wi-Fi only)' : '')
              : 'None pending upload')}
          </Text>
        )) : (
          <Text style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
            {'No local changes to upload'}
          </Text>
        )}
        {incomingDescriptions.length > 0 && (
          <>
            <Text style={[commonStyles.listItemTitle, {fontWeight: 'bold', paddingHorizontal: 10, paddingTop: 8}]}>
              {'On the server, to bring in:'}
            </Text>
            {incomingDescriptions.map(description => (
              <Text key={description} style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
                {description}
              </Text>
            ))}
          </>
        )}
      </View>
      {isConflictPending && (
        <View>
          <SectionDivider
            dividerText={'Sync Conflicts'}
            leftIcon={<Icon color={WARNING_COLOR} name={BACKUP_ICON_NAMES.CONFLICT} size={18} type={ICON_TYPE}/>}
            subtitle={'Waiting for your choice'}
          />
          {conflictDescriptions.map(description => (
            <Text key={description} style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 8}]}>
              {description}
            </Text>
          ))}
          {/* A running sync can still find more, and a dataset's choice can't go to the server until it ends */}
          <View style={{alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8}}>
            <Button
              buttonStyle={[syncConflictStyles.resolveConflictsButton, {paddingVertical: 6}]}
              disabled={isAutoSyncing}
              onPress={handleResolveConflicts}
              title={'Resolve Conflicts'}
              titleStyle={syncConflictStyles.resolveConflictsTitle}
              type={'outline'}
            />
            {isAutoSyncing && (
              <Text style={[commonStyles.noValueText, {fontSize: SMALL_TEXT_SIZE, paddingTop: 4}]}>
                {'Available when the sync finishes.'}
              </Text>
            )}
          </View>
        </View>
      )}
      {!isWeb && (
        <Text style={[commonStyles.noValueText, {fontSize: SMALL_TEXT_SIZE, paddingHorizontal: 10, paddingTop: 10}]}>
          {'Auto-saves are stored locally on this device and are not uploaded to the server.'}
        </Text>
      )}
    </ModalWrapper>
  );
};

export default BackupStatusModal;
