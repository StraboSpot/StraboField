import React, {useRef} from 'react';

import {useDispatch, useSelector} from 'react-redux';

import SyncConflictChoices from './SyncConflictChoices';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import {setManualSyncRequested, setNextAutoSyncTime} from '../../connections/connections.slice';
import {setIsSyncConflictModalVisible} from '../../home/home.slice';

const SyncConflictModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isVisible = useSelector(state => state.home.isSyncConflictModalVisible);

  /* Local State */

  // A choice for a Spot changes only this device, so it still has to go up
  const isSpotChosen = useRef(false);

  /* Event Handlers */

  // Finishes the sync the conflicts held up, as Sync Now does, once the choices are made. With auto sync off as well,
  // and offline it waits like any other change.
  const handleClose = () => {
    dispatch(setIsSyncConflictModalVisible(false));
    if (!isSpotChosen.current) return;
    isSpotChosen.current = false;
    dispatch(setManualSyncRequested(true));
    dispatch(setNextAutoSyncTime(Date.now()));
  };

  const handleSpotsChosen = () => {
    isSpotChosen.current = true;
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={handleClose}
      headerTitle={'Resolve Sync Conflicts'}
      isVisible={isVisible}
      onBackdropPress={handleClose}
      overlayStyleOverride={{height: 'auto'}}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton
    >
      <SyncConflictChoices onLastResolved={handleClose} onSpotsChosen={handleSpotsChosen}/>
    </ModalWrapper>
  );
};

export default SyncConflictModal;
