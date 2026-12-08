import React from 'react';

import {useDispatch, useSelector} from 'react-redux';

import SyncConflictChoices from './SyncConflictChoices';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import {setIsSyncConflictModalVisible} from '../../home/home.slice';

const SyncConflictModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isVisible = useSelector(state => state.home.isSyncConflictModalVisible);

  /* Event Handlers */

  const handleClose = () => dispatch(setIsSyncConflictModalVisible(false));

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
      <SyncConflictChoices onLastResolved={handleClose}/>
    </ModalWrapper>
  );
};

export default SyncConflictModal;
