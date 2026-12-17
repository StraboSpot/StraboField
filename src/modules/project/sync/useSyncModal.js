import {useState} from 'react';
import {Platform} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import alert from '../../../shared/ui/alert';
import {MODAL_TRANSITION_DELAY} from '../../../shared/ui/modals/modal.constants';
import {requestedSyncNow} from '../../connections/connections.slice';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';

// Shared sync flow. Owns the SyncModal's visibility/auto-start state and the ways into a sync, so the Backup & Sync
// page and every other place that offers a sync behave identically.
// Render <SyncModal autoStart={isSyncAutoStart} closeModal={closeSyncModal} isVisible={isSyncModalVisible}/> in the
// consumer.
const useSyncModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const encodedLogin = useSelector(state => state.user.encoded_login);
  const isConnectionAvailable = useIsConnectionAvailable();

  /* Local State */

  const [isSyncAutoStart, setIsSyncAutoStart] = useState(false);
  const [isSyncModalVisible, setIsSyncModalVisible] = useState(false);
  const [isSyncPending, setIsSyncPending] = useState(false);

  /* Derived Variables */

  const isSyncAvailable = !!encodedLogin && isConnectionAvailable;

  /* Internal Functions */

  const alertSyncUnavailable = () => alert('Sync Unavailable',
    'You must be connected to the Internet and logged in to sync with the server.');

  const startSync = () => {
    setIsSyncPending(false);
    setIsSyncAutoStart(true);
    setIsSyncModalVisible(true);
  };

  /* Exported Functions */

  const closeSyncModal = () => {
    setIsSyncModalVisible(false);
    setIsSyncAutoStart(false);
  };

  // Open the sync modal on its confirmation screen (no auto-start, which closing it clears). Used by the Sync button.
  const openSyncModal = () => setIsSyncModalVisible(true);

  // Start an auto-running sync from an alert's button, once the alert's fade finishes: presenting during the dismiss
  // drops the new modal on iOS. The web keeps it to its own sync cycle, as Sync Now there does, which shows in the
  // status icons.
  const startSyncAfterAlert = () => {
    if (!isSyncAvailable) return alertSyncUnavailable();
    if (Platform.OS === 'web') return dispatch(requestedSyncNow());
    setTimeout(startSync, MODAL_TRANSITION_DELAY);
  };

  // Sync Now in the Backup & Sync Status modal: that modal closes, and the sync modal opens and starts once it is gone.
  // iOS drops a modal presented while another dismisses, so there it waits out the dismiss, timed as the home screen's
  // modal queue does it, as onDismiss isn't always delivered. isSyncPending keeps a host that shows only while there is
  // something to show (the home-screen icons) mounted until then.
  const startSyncFromStatusModal = (closeStatusModal) => {
    if (!isSyncAvailable) return alertSyncUnavailable();
    closeStatusModal();
    if (Platform.OS !== 'ios') return startSync();
    setIsSyncPending(true);
    setTimeout(startSync, MODAL_TRANSITION_DELAY);
  };

  return {
    closeSyncModal,
    isSyncAutoStart,
    isSyncAvailable,
    isSyncModalVisible,
    isSyncPending,
    openSyncModal,
    startSyncAfterAlert,
    startSyncFromStatusModal,
  };
};

export default useSyncModal;
