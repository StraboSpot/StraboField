import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, Platform, TouchableOpacity, View} from 'react-native';

import {Icon} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import {BACKUP_ICON_NAMES, ICON_TYPE} from './backup.constants';
import backupStatusStyles from './backupStatus.styles';
import BackupStatusModal from './BackupStatusModal';
import {selectConflictCount, selectPendingUploadDatasetIds} from '../../../services/files/syncConflicts.helpers';
import * as themes from '../../../shared/styles.constants';
import homeStyles from '../../home/home.styles';
import SyncConflictModal from '../sync/SyncConflictModal';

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
  const isAutoSaving = useSelector(state => state.connections.isAutoSaving);
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const isLocalSaveNeeded = useSelector(state => state.connections.isLocalSaveNeeded);
  const isPendingImagesChanges = useSelector(state => state.connections.isPendingImagesChanges);
  const isProjectSyncNeeded = useSelector(state => state.connections.isProjectSyncNeeded);
  const isTransferringImages = useSelector(state => state.connections.isTransferringImages);
  const pendingUploadDatasetIds = useSelector(selectPendingUploadDatasetIds);
  const saveFrequency = useSelector(state => state.connections.backupFrequency?.save);

  const imagesBounce = useBounceAnimation(isTransferringImages);
  const saveBounce = useBounceAnimation(isAutoSaving);
  const syncBounce = useBounceAnimation(isAutoSyncing);

  /* Local State */

  const [isModalVisible, setIsModalVisible] = useState(false);

  /* Derived Variables */

  // Uploads and downloads save first even with auto save off, so a running save always shows. The web has no device to
  // save to.
  const isSaveVisible = Platform.OS !== 'web' && (isAutoSaving || (!!saveFrequency && isLocalSaveNeeded));
  const isUploadPending = isProjectSyncNeeded || pendingUploadDatasetIds.length > 0;
  const isImagesActive = isPendingImagesChanges || isTransferringImages;
  // Shown with auto sync off too: the changes still need syncing, just with Sync Now
  const isSyncVisible = isUploadPending || isAutoSyncing;
  // A distinct icon for when images are the only thing left to sync - if project/dataset
  // changes are pending or a sync is running, the upload icon above already covers it.
  const isImagesOnlyVisible = isImagesActive && !isUploadPending && !isAutoSyncing;
  // Conflicts persist across restart, so surface them regardless of sync frequency.
  const isConflictVisible = conflictCount > 0;

  /* View */

  if (!isSaveVisible && !isSyncVisible && !isImagesOnlyVisible && !isConflictVisible && !isModalVisible) return null;

  return (
    <>
      <BackupStatusModal isVisible={isModalVisible} onClose={() => setIsModalVisible(false)}/>
      <SyncConflictModal/>
      <TouchableOpacity onPress={() => setIsModalVisible(true)}>
        <View style={backupStatusStyles.backupStatusContainer}>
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
        </View>
      </TouchableOpacity>
      {/* Parts them from the connection and battery icons after them, which the web doesn't have */}
      {Platform.OS !== 'web' && (isSaveVisible || isSyncVisible || isImagesOnlyVisible || isConflictVisible)
        && <View style={homeStyles.statusBarDivider}/>}
    </>
  );
};

export default BackupStatusIcons;
