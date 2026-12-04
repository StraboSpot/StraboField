import React from 'react';
import {View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import MemosList from './MemosList';
import AddButton from '../../shared/ui/buttons/AddButton';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {MODAL_KEYS} from '../page/pageKeys.constants';

const Memos = () => {
  console.log('Rendering Memos...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const {isReadOnly: isReadOnlyProject} = useSelector(state => state.project?.project);

  /* Logic Helpers */

  const addMemo = () => {
    dispatch(setModalValues({}));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      {!isReadOnlyProject && <AddButton onPress={addMemo} title={'Create New Memo'}/>}
      <MemosList/>
    </View>
  );
};

export default Memos;
