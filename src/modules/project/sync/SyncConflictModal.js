import React from 'react';

import {useDispatch, useSelector} from 'react-redux';

import SyncConflictChoices from './SyncConflictChoices';
import {MODAL_WIDTH_WIDE} from '../../../shared/styles.constants';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import {requestedSyncNow} from '../../connections/connections.slice';
import {setIsSyncConflictModalVisible} from '../../home/home.slice';

const SyncConflictModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isVisible = useSelector(state => state.home.isSyncConflictModalVisible);

  /* Event Handlers */

  const handleClose = () => dispatch(setIsSyncConflictModalVisible(false));

  // Finishes the sync the conflicts held up, as Sync Now does, once the choices are made. With auto sync off as well,
  // and offline it waits like any other change.
  const handleLastResolved = (isSyncNeeded) => {
    handleClose();
    if (isSyncNeeded) dispatch(requestedSyncNow());
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={handleClose}
      headerTitle={'Resolve Sync Conflicts'}
      isVisible={isVisible}
      onBackdropPress={handleClose}
      overlayStyleOverride={{height: 'auto', width: MODAL_WIDTH_WIDE}}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton
    >
      <SyncConflictChoices onLastResolved={handleLastResolved}/>
    </ModalWrapper>
  );
};

export default SyncConflictModal;
