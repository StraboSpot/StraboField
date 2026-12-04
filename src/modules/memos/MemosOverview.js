import React from 'react';
import {FlatList} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {getMemosAtSpot, getMemosToList} from './memos.helpers';
import MemosListItem from './MemosListItem';
import FlatListItemSeparator from '../../shared/ui/FlatListItemSeparator';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {setNotebookPageVisible} from '../notebook-panel/notebook.slice';
import {MODAL_KEYS} from '../page/pageKeys.constants';

const MemosOverview = ({page}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const memos = useSelector(state => state.project.project?.reports) || [];
  const spot = useSelector(state => state.spot.selectedSpot);
  const {owner_straboUserId} = useSelector(state => state.project.project) || {};
  const {straboUserId} = useSelector(state => state.user);

  /* Derived Variables */

  const memosToList = getMemosToList(
    getMemosAtSpot(memos, spot.properties.id), straboUserId, owner_straboUserId);

  /* Event Handlers */

  const onMemoPressed = (memo) => {
    dispatch(setModalValues(memo));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* View */

  return (
    <FlatList
      ItemSeparatorComponent={FlatListItemSeparator}
      ListEmptyComponent={
        <ListEmptyText onPress={() => dispatch(setNotebookPageVisible(page.key))} text={'No Memos'}/>
      }
      data={memosToList}
      keyExtractor={memo => memo.id}
      renderItem={({item}) => (
        <MemosListItem
          doShowTags={true}
          memo={item}
          onPress={() => onMemoPressed(item)}
        />
      )}
    />
  );
};

export default MemosOverview;
