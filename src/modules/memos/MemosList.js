import React from 'react';
import {FlatList, View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {getMemosToList} from './memos.helpers';
import MemosListItem from './MemosListItem';
import FlatListItemSeparator from '../../shared/ui/FlatListItemSeparator';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {MODAL_KEYS} from '../page/pageKeys.constants';

const MemosList = ({checkedItems, isCheckedList, isPreSorted, memosSubset, onChecked}) => {
  console.log('Rendering MemosList...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const memos = useSelector(state => state.project.project?.reports) || [];
  const {owner_straboUserId} = useSelector(state => state.project.project) || {};
  const {straboUserId} = useSelector(state => state.user);

  /* Derived Variables */

  // A caller that put its own order on the memos keeps it - sorting by edit time would reshuffle a list being
  // checked through, since checking a memo edits it
  const memosToListSorted = isPreSorted ? memosSubset
    : getMemosToList(memosSubset ?? memos, straboUserId, owner_straboUserId);

  /* Event Handlers */

  const onShowMemo = (memo) => {
    dispatch(setModalValues(memo));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      <FlatList
        ItemSeparatorComponent={FlatListItemSeparator}
        ListEmptyComponent={<ListEmptyText text={'No Memos Found'}/>}
        data={memosToListSorted}
        keyExtractor={memo => memo.id}
        renderItem={({item}) => (
          <MemosListItem
            doShowTags={true}
            isCheckedList={isCheckedList}
            isItemChecked={checkedItems?.some(id => id.toString() === item.id.toString())}
            memo={item}
            onChecked={onChecked}
            onPress={() => onShowMemo(item)}
          />
        )}
      />
    </View>
  );
};

export default MemosList;
