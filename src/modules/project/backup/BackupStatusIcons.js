import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, Platform, Text, TouchableOpacity, View} from 'react-native';

import {Icon} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import {BACKUP_ICON_NAMES, ICON_TYPE} from './backup.constants';
import backupStatusStyles from './backupStatus.styles';
import BackupStatusModal from './BackupStatusModal';
import {selectConflictCount, selectIsUploadPending} from '../../../services/files/syncConflicts.helpers';
import {isEmpty} from '../../../shared/helpers';
import * as themes from '../../../shared/styles.constants';
import homeStyles from '../../home/home.styles';
import {getImageUploadProgressText} from '../sync/ImageUploadProgress';
import SyncConflictModal from '../sync/SyncConflictModal';
import SyncModal from '../sync/SyncModal';
import useSyncModal from '../sync/useSyncModal';

const useBounceAnimation = (isActive) => {
  const bounceValue = useRef(new Animated.Value(0)).current;
  const animationRef = useRef(null);

  useEffect(() => {
    if (isActive) {
      animationRef.current = Animated.loop(
        Animated.sequence([
          Animated.timing(bounceValue, {
            duration: 300,
            easing: Easing.out(Easing.quad),
            toValue: -5,
            useNativeDriver: true,
          }),
          Animated.timing(bounceValue, {
            duration: 300,
            easing: Easing.in(Easing.quad),
            toValue: 0,
            useNativeDriver: true,
          }),
        ]),
      );
      animationRef.current.start();
    }
    else {
      animationRef.current?.stop();
      animationRef.current = null;
      // stopAnimation's callback fires after the native stop settles, so resetting to 0 here
      // avoids a residual offset that would leave the icon stuck slightly elevated.
      bounceValue.stopAnimation(() => bounceValue.setValue(0));
    }
  }, [isActive]);

  return bounceValue;
};

const BackupStatusIcons = () => {
  /* Data Hooks */

  const conflictCount = useSelector(selectConflictCount);
  const imageUploadProgress = useSelector(state => state.connections.imageUploadProgress);
  const isAutoSaving = useSelector(state => state.connections.isAutoSaving);
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const isLocalSaveNeeded = useSelector(state => state.connections.isLocalSaveNeeded);
  const isPendingImagesChanges = useSelector(state => state.connections.isPendingImagesChanges);
  const isTransferringImages = useSelector(state => state.connections.isTransferringImages);
  const isProjectOpen = useSelector(state => !isEmpty(state.project.project));
  const isUploadPending = useSelector(selectIsUploadPending);
  const saveFrequency = useSelector(state => state.connections.backupFrequency?.save);

  const imagesBounce = useBounceAnimation(isTransferringImages);
  const saveBounce = useBounceAnimation(isAutoSaving);
  const syncBounce = useBounceAnimation(isAutoSyncing);
  const {closeSyncModal, isSyncAutoStart, isSyncModalVisible, isSyncPending, startSyncFromStatusModal} = useSyncModal();

  /* Local State */

  const [isModalVisible, setIsModalVisible] = useState(false);

  /* Derived Variables */

  // Conflicts persist across restart, so surface them regardless of sync frequency.
  const isConflictVisible = conflictCount > 0;
  const isImagesActive = isPendingImagesChanges || isTransferringImages;
  // A distinct icon for when images are the only thing left to sync - if project/dataset
  // changes are pending or a sync is running, the upload icon above already covers it.
  const isImagesOnlyVisible = isImagesActive && !isUploadPending && !isAutoSyncing;
  // Kept while a modal it opened is up or about to be, as when a project is closed with one of them showing
  const isModalShown = isModalVisible || isSyncPending || isSyncModalVisible;
  // Uploads and downloads save first even with auto save off, so a running save always shows. The web has no device to
  // save to.
  const isSaveVisible = Platform.OS !== 'web' && (isAutoSaving || (!!saveFrequency && isLocalSaveNeeded));
  // Shown with auto sync off too: the changes still need syncing, just with Sync Now
  const isSyncVisible = isUploadPending || isAutoSyncing;
  // With nothing waiting here, a quiet icon still stands in their place on a device, so Backup & Sync Status and its
  // Sync Now are a tap away to bring in what others sent. It says only that nothing waits here: with auto sync off,
  // nothing asks the server whether it has anything new. The web brings in what others sent every 30 seconds, so it
  // shows nothing then.
  const isUpToDate = !isSaveVisible && !isSyncVisible && !isImagesOnlyVisible && !isConflictVisible;
  const isUpToDateVisible = isUpToDate && Platform.OS !== 'web';

  // With no project open there is nothing to save or sync, and on the web nothing to show while nothing waits
  const isNothingToShow = !isProjectOpen || (isUpToDate && !isUpToDateVisible);
  if (isNothingToShow && !isModalShown) return null;

  /* View */

  return (
    <>
      <BackupStatusModal
        isVisible={isModalVisible}
        onClose={() => setIsModalVisible(false)}
        onSyncNow={startSyncFromStatusModal}
      />
      <SyncConflictModal/>
      {/* Mounted only while showing: hidden, its hooks would still re-render it on every Spot edit and sync */}
      {isSyncModalVisible && (
        <SyncModal autoStart={isSyncAutoStart} closeModal={closeSyncModal} isVisible={isSyncModalVisible}/>
      )}
      <TouchableOpacity accessibilityLabel={'Backup & Sync Status'} onPress={() => setIsModalVisible(true)}>
        <View style={backupStatusStyles.backupStatusContainer}>
          {isUpToDateVisible && (
            <View style={backupStatusStyles.saveAlertIconContainer}>
              <Icon color={themes.MEDIUMGREY} name={BACKUP_ICON_NAMES.UP_TO_DATE} size={24} type={ICON_TYPE}/>
            </View>
          )}
          {isConflictVisible && (
            <View style={backupStatusStyles.saveAlertIconContainer}>
              <Icon
                color={themes.WARNING_COLOR}
                name={BACKUP_ICON_NAMES.CONFLICT}
                size={24}
                type={ICON_TYPE}
              />
            </View>
          )}
          {isSaveVisible && (
            <Animated.View style={[
              backupStatusStyles.saveAlertIconContainer,
              {transform: [{translateY: saveBounce}]}]}
            >
              <Icon
                color={themes.PRIMARY_ACCENT_COLOR}
                name={BACKUP_ICON_NAMES.SAVE_ALERT}
                size={24}
                type={ICON_TYPE}
              />
            </Animated.View>
          )}
          {isSyncVisible && (
            <Animated.View style={[
              backupStatusStyles.saveAlertIconContainer,
              {transform: [{translateY: syncBounce}]}]}
            >
              <Icon
                color={themes.PRIMARY_ACCENT_COLOR}
                name={BACKUP_ICON_NAMES.SYNC}
                size={24}
                type={ICON_TYPE}
              />
            </Animated.View>
          )}
          {isImagesOnlyVisible && (
            <Animated.View style={[
              backupStatusStyles.saveAlertIconContainer,
              {transform: [{translateY: imagesBounce}]}]}
            >
              <Icon
                color={themes.PRIMARY_ACCENT_COLOR}
                name={BACKUP_ICON_NAMES.IMAGE}
                size={24}
                type={ICON_TYPE}
              />
            </Animated.View>
          )}
          {/* How much of a sync's images have gone up, so it shows without opening anything. A phone has room for the
           percent only. */}
          {imageUploadProgress && (
            <Text style={backupStatusStyles.imageUploadProgressText}>
              {themes.SMALL_SCREEN ? `${imageUploadProgress.percent}%` : getImageUploadProgressText(imageUploadProgress)}
            </Text>
          )}
        </View>
      </TouchableOpacity>
      {/* Parts them from the connection and battery icons after them, which the web doesn't have */}
      {Platform.OS !== 'web' && <View style={homeStyles.statusBarDivider}/>}
    </>
  );
};

export default BackupStatusIcons;
