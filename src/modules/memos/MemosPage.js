import React from 'react';
import {Text, View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {getMemosAtSpot} from './memos.helpers';
import MemosList from './MemosList';
import commonStyles from '../../shared/common.styles';
import AddButton from '../../shared/ui/buttons/AddButton';
import {setActiveModal, setModalValues} from '../home/home.slice';
import PageHeader from '../page/PageHeader';
import {MODAL_KEYS} from '../page/pageKeys.constants';

const MemosPage = ({page}) => {
  console.log('Rendering MemosPage...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const {isReadOnly: isReadOnlyProject} = useSelector(state => state.project?.project);
  const memos = useSelector(state => state.project.project?.reports) || [];
  const spot = useSelector(state => state.spot.selectedSpot);

  /* Derived Variables */

  const memosUsingThisSpot = getMemosAtSpot(memos, spot.properties.id);
  // This page serves a sample too, so it names whichever is being read
  const spotLabel = spot.properties?.isSample ? 'Sample' : 'Spot';

  /* Logic Helpers */

  const addMemo = () => {
    dispatch(setModalValues({spots: [spot.properties.id]}));
    dispatch(setActiveModal({modal: MODAL_KEYS.NOTEBOOK.MEMOS}));
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      <PageHeader pageTitle={page.label}/>
      {!isReadOnlyProject && <AddButton onPress={addMemo} title={'Create New Memo with this ' + spotLabel}/>}
      <Text style={[commonStyles.listItemTitle, commonStyles.textBold, {paddingLeft: 10}]}>
        Memos referencing this {spotLabel}:
      </Text>
      <MemosList memosSubset={memosUsingThisSpot}/>
    </View>
  );
};

export default MemosPage;
