import React, {useState} from 'react';

import {ListItem} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import {MEMO_FORM_NAME} from './memos.constants';
import {replaceMemo} from './memos.helpers';
import commonStyles from '../../shared/common.styles';
import {isEmpty} from '../../shared/helpers';
import {PRIMARY_TEXT_COLOR} from '../../shared/styles.constants';
import useForm from '../form/useForm';
import {updatedProject} from '../project/projects.slice';
import useTags from '../tags/useTags';

const MemosListItem = ({
                         doShowTags,
                         isCheckedList,
                         isItemChecked,
                         memo,
                         onChecked,
                         onPress,
                       }) => {
  console.log('Rendering MemosListItem', memo.id, '...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const memos = useSelector(state => state.project.project?.reports) || [];
  const selectedSpots = useSelector(state => state.spot.intersectedSpotsForTagging);

  const {getLabel} = useForm();
  const {getTagsAtSpot} = useTags();

  /* Local State */

  const [selectedMemos, setSelectedMemos] = useState([]);

  /* Derived Variables */

  const memoTypeLabel = memo.report_type ? getLabel(memo.report_type, MEMO_FORM_NAME) : 'No Type';
  // A caller with its own onChecked is picking memos for something and says which are checked. Without one the
  // list is the Add Spots to Memo flow, which checks a memo as it writes the Spots into it and is done with it
  const isChecked = onChecked ? !!isItemChecked : selectedMemos.includes(memo.id);
  // A picker's box stays put; the Add Spots to Memo list turns it into a chevron once the Spots are written
  const isShowCheckBox = isCheckedList && (!!onChecked || !isChecked);

  /* Event Handlers */

  const handleCheckBoxPressed = () => onChecked ? onChecked(memo) : addSpotsToMemos();

  // A picker checks and unchecks from the row as well as the box. The Add Spots to Memo list instead opens a memo
  // it has already written the Spots into, and ignores a press on one it has not
  const handlePressed = () => {
    if (onChecked) handleCheckBoxPressed();
    else if (!isCheckedList || isChecked) onPress(memo);
  };

  /* Logic Helpers */

  const addSpotsToMemos = () => {
    setSelectedMemos(prevState => [...prevState, memo.id]);
    let memoSpotsIds = memo.spots || [];
    memoSpotsIds = [... new Set([...memoSpotsIds, ...selectedSpots.map(s=>s.properties.id)])];
    console.log('Add selected spot ids', memoSpotsIds, 'to memo', memo);
    const editedMemo = JSON.parse(JSON.stringify(memo));
    editedMemo.modified_timestamp = Date.now();
    editedMemo.spots = memoSpotsIds;
    dispatch(updatedProject({field: 'reports', value: replaceMemo(memos, editedMemo)}));
  };

  /* Render Functions */

  const renderCheckboxes = () => {
    return (
      <ListItem.CheckBox
        checked={isChecked}
        onPress={handleCheckBoxPressed}
      />
    );
  };

  const renderTags = () => {
    const tags = getTagsAtSpot(memo.id);
    const tagsString = tags.map(tag => tag.name).sort().join(', ');
    return !isEmpty(tagsString) && <ListItem.Subtitle>{tagsString}</ListItem.Subtitle>;
  };

  /* View */

  return (
    <ListItem
      containerStyle={commonStyles.listItem}
      keyExtractor={(item, index) => item?.id || index.toString()}
      onPress={handlePressed}
    >
      <ListItem.Content>
        <ListItem.Title style={[commonStyles.listItemTitle, {fontWeight: 'bold'}]}>{memoTypeLabel}</ListItem.Title>
        <ListItem.Subtitle style={[commonStyles.listItemSubtitle, {color: PRIMARY_TEXT_COLOR}]}>
          {memo?.subject || 'No Subject'}
        </ListItem.Subtitle>
        {doShowTags && memo && renderTags()}
      </ListItem.Content>
      {isShowCheckBox ? renderCheckboxes() : memo && <ListItem.Chevron/>}
    </ListItem>
  );
};

export default MemosListItem;
