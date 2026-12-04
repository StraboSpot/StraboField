import React from 'react';
import {View} from 'react-native';

import {useDispatch} from 'react-redux';

import MemosList from './MemosList';
import AddButton from '../../shared/ui/buttons/AddButton';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {MODAL_KEYS} from '../page/pageKeys.constants';

const Memos = () => {
  console.log('Rendering Memos...');

  /* Data Hooks */

  const dispatch = useDispatch();

  /* Logic Helpers */

  const addMemo = () => {
    dispatch(setModalValues({}));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      <AddButton onPress={addMemo} title={'Create New Memo'}/>
      <MemosList/>
    </View>
  );
};

export default Memos;
