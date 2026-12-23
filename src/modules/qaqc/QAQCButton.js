import React, {useState} from 'react';
import {Text, View} from 'react-native';

import {useToast} from 'react-native-toast-notifications';
import {useSelector} from 'react-redux';

import {runQAQC} from './qaqc_funcs';
import {selectConflictCount} from '../../services/files/syncConflicts.helpers';
import useDownload from '../../services/files/useDownload';
import useSync from '../../services/network/useSync';
import {toError} from '../../shared/helpers';
import {MODAL_WIDTH_NARROW} from '../../shared/styles.constants';
import ActionButton from '../../shared/ui/buttons/ActionButton';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import {store} from '../../store/ConfigureStore';
import {SYNC_STATUS} from '../connections/connections.constants';

// QA/QC runs on the server's copy, so it can only check a project with nothing left to decide
const CONFLICTS_MESSAGE = 'Resolve the sync conflicts in Backup & Sync Status first.';

// Run QAQC and its confirmation, which syncs the project first. RunQAQC renders it only when QAQC can run, so the
// sync and download hooks it needs aren't mounted otherwise.
const QAQCButton = ({dataset}) => {
  /* Data Hooks */

  const encodedLogin = useSelector(state => state.user.encoded_login);
  const project = useSelector(state => state.project.project);

  const {initializeDownload} = useDownload();
  const {syncProjectNow} = useSync();
  const toast = useToast();

  /* Local State */

  const [isQAQCModalVisible, setIsQAQCModalVisible] = useState(false);

  /* Event Handlers */

  const handleQAQCPressed = () => setIsQAQCModalVisible(true);

  const handleSyncAndRunPressed = async () => {
    setIsQAQCModalVisible(false);
    const toastId = toast.show(`Syncing project: ${project.description.project_name}`,
      {type: 'warning', animationType: 'slide-in', duration: 20000, placement: 'top'});
    const showError = message => toast.update(toastId, message, {type: 'error', duration: 5000});
    if (selectConflictCount(store.getState()) > 0) return showError(CONFLICTS_MESSAGE);
    try {
      const result = await syncProjectNow();
      if (result.status === SYNC_STATUS.BUSY) return showError(result.busyMessage);
      // QA/QC downloads the project over this device's copy, so it doesn't run by itself later as other syncs do
      if (result.status === SYNC_STATUS.UNSAVED_EDITS) {
        return showError('Save or discard your unsaved changes, then run QAQC again.');
      }
      if (result.status === SYNC_STATUS.KEPT_ON_DEVICE) {
        return showError('This project is kept on this device only, so there is no copy on the server to check.');
      }
      // The sync can find conflicts of its own, the project gone from the server among them, and changes it couldn't
      // send aren't on the server to check
      if (selectConflictCount(store.getState()) > 0) return showError(CONFLICTS_MESSAGE);
      if (result.status === SYNC_STATUS.PROJECT_CHANGED) {
        return showError('Another project was opened during the sync.');
      }
      if (result.hasUnsentDatasets) {
        return showError('Some changes weren\'t sent because the server changed during the sync. Try again.');
      }
    }
    catch (err) {
      console.error('Failed to sync before QA/QC.', err);
      return showError(`Sync failed: ${toError(err).message}`);
    }
    try {
      await runQAQC(dataset, project.id, encodedLogin, toast, toastId);
      await initializeDownload(project, encodedLogin);
    }
    catch (err) {
      console.error('Failed to run QAQC.', err);
      showError('Failed to run QAQC.');
    }
  };

  /* View */

  return (
    <View style={{paddingBottom: 10}}>
      <ActionButton
        onPress={handleQAQCPressed}
        title={'Run QAQC'}
      />
      {isQAQCModalVisible && (
        <ModalWrapper
          actionTitle={'Sync and Run'}
          cancelTitle={'Cancel'}
          headerTitle={'QAQC Confirmation'}
          isVisible={isQAQCModalVisible}
          onActionPressed={handleSyncAndRunPressed}
          onCancelPress={() => setIsQAQCModalVisible(false)}
          overlayStyleOverride={{height: 'auto', width: MODAL_WIDTH_NARROW}}
        >
          <Text style={{textAlign: 'center'}}>{'The project is synced first, so QAQC checks the latest changes.'}</Text>
        </ModalWrapper>
      )}
    </View>
  );
};

export default QAQCButton;
