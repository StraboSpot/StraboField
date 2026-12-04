import React from 'react';

import {useDispatch, useSelector} from 'react-redux';

import MemosList from './MemosList';
import AddButton from '../../shared/ui/buttons/AddButton';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {MODAL_KEYS} from '../page/pageKeys.constants';

const MemosListModal = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const selectedSpots = useSelector(state => state.spot.intersectedSpotsForTagging);

  /* Logic Helpers */

  const addMemo = () => {
    dispatch(setModalValues({spots: selectedSpots.map(s => s.properties.id)}));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* View */

  return (
    <ModalWrapper
      showActionButton={false}
      showCancelButton={false}
      showCloseButton={true}
    >
      <AddButton onPress={addMemo} title={'Create New Memo'}/>
      <MemosList isCheckedList/>
    </ModalWrapper>
  );
};

export default MemosListModal;
