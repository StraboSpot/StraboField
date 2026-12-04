import {useEffect, useRef, useState} from 'react';

import {useDispatch, useSelector} from 'react-redux';

import {getNewUUID, getTimestampFromId, isEmpty, isEqual} from '../../shared/helpers';
import alert from '../../shared/ui/alert';
import useForm from '../form/useForm';
import {setActiveModal, setModalValues} from '../home/home.slice';
import {MAIN_MENU_ITEMS, SIDE_PANEL_VIEWS} from '../main-menu-panel/mainMenu.constants';
import {setMenuSelectionPage, setSidePanelVisible} from '../main-menu-panel/mainMenuPanel.slice';
import {PAGE_KEYS} from '../page/pageKeys.constants';
import {setSelectedTag, updatedProject} from '../project/projects.slice';
import {TAG_TYPES} from '../tags/tags.constants';

const useMemoModal = ({openSpotInNotebook}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const memo = useSelector(state => state.home.modalValues);
  const memos = useSelector(state => state.project.project?.reports) || [];
  const {name: userName, straboUserId} = useSelector(state => state.user);

  const {submitAndShowErrors} = useForm();

  /* Local State */

  const formRef = useRef(null);

  const memoSpots = memo?.spots ? JSON.parse(JSON.stringify(memo?.spots)) : [];
  const [checkedSpotsIds, setCheckedSpotsIds] = useState(memoSpots);

  const memoTags = memo?.tags ? JSON.parse(JSON.stringify(memo?.tags)) : [];
  const [checkedTagsIds, setCheckedTagsIds] = useState(memoTags);

  const memoImages = memo?.images ? JSON.parse(JSON.stringify(memo?.images)) : [];
  const [updatedImages, setUpdatedImages] = useState(memoImages);

  const memoComments = memo?.comments ? JSON.parse(JSON.stringify(memo?.comments)) : [];
  const [comments, setComments] = useState(memoComments);

  const [isFormDirty, setIsFormDirty] = useState(false);

  /* Derived Variables */

  // Whether there is anything to save, so a memo only opened to read offers Done rather than Update
  const hasUnsavedChanges = isFormDirty
    || !isEqual(memoImages, updatedImages)
    || !isEqual(memoSpots, checkedSpotsIds)
    || !isEqual(memoTags, checkedTagsIds);

  const initialValues = isEmpty(memo) ? {} : memo;

  /* Side Effects */

  // Clear the values on the way out so the next memo doesn't open on top of this one's. The Memos page and this modal
  // share the 'memos' key, so leftover values would otherwise show a saved memo's title, buttons and checked Spots
  // when the modal reopens to create a new one.
  useEffect(() => {
    console.log('UE useMemoModal []');
    return () => dispatch(setModalValues({}));
  }, []);

  /* Internal Functions */

  // A legacy sample is data inside its Spot rather than a Spot of its own, so a memo has nothing to reference it
  // by. Add Data to Sample in the notebook footer is what gives it one, so offer to go there
  const alertConvertSample = (sample, parentSpot) => {
    alert(
      'Add Data to Sample First',
      `${sample.sample_id_name || 'This sample'} can't be added to a memo until it holds its own data. `
      + 'Continue to the sample, press Add Data to Sample at the bottom of the notebook, then add it here.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Open Sample', onPress: () => checkMemoChanged('Sample', () => goToSample(sample, parentSpot))},
      ],
      {cancelable: false},
    );
  };

  const alertLeaveMemo = (itemText, cont) => {
    alert(
      'Leave Memo',
      'Are you sure you want to close this memo and open the selected ' + itemText + '?',
      [{text: 'No', style: 'cancel'}, {text: 'Yes', onPress: cont}],
      {cancelable: false},
    );
  };

  const checkMemoChanged = (itemText, go) => {
    const isImageObjChanged = !isEqual(memoImages, updatedImages);
    const isSpotsObjChanged = !isEqual(memoSpots, checkedSpotsIds);
    const isTagsObjChanged = !isEqual(memoTags, checkedTagsIds);
    if (isFormDirty || isImageObjChanged || isSpotsObjChanged || isTagsObjChanged) {
      alert(
        'Unsaved Changes',
        'Would you like to save your memo before ' + (itemText ? 'navigating to this ' + itemText : 'continuing') + '?',
        [{
          text: 'No',
          style: 'cancel',
          onPress: go,
        },
          {
            text: 'Yes',
            onPress: async () => {
              if (await saveMemo()) go();
            },
          },
        ],
        {cancelable: false},
      );
    }
    else go();
  };

  const closeModal = () => dispatch(setActiveModal({modal: null}));

  // The memo asks about the record just tapped, so it calls it what the user sees rather than Spot for both
  const getSpotLabel = spot => spot.properties?.isSample ? 'Sample' : 'Spot';

  // A legacy sample is read on its Spot's Samples page, which is also where the footer offers to give it a Spot
  const goToSample = (sample, parentSpot) => {
    closeModal();
    openSpotInNotebook(parentSpot, PAGE_KEYS.SAMPLES, [sample]);
  };

  const goToSpot = (spot) => {
    console.log('Going to Spot', spot);
    closeModal();
    openSpotInNotebook(spot);
  };

  const goToTag = (tag) => {
    closeModal();
    dispatch(setSidePanelVisible({bool: true, view: SIDE_PANEL_VIEWS.TAG_DETAIL}));
    dispatch(setSelectedTag(tag));
    if (tag.type === TAG_TYPES.GEOLOGIC_UNIT) {
      dispatch(setMenuSelectionPage({name: MAIN_MENU_ITEMS.PROJECT_DATA.GEOLOGIC_UNITS}));
    }
    else dispatch(setMenuSelectionPage({name: MAIN_MENU_ITEMS.PROJECT_DATA.TAGS}));
  };

  const handleSpotPressedCont = spot => checkMemoChanged(getSpotLabel(spot), () => goToSpot(spot));

  const handleTagPressedCont = tag => checkMemoChanged('Tag', () => goToTag(tag));

  // Reports whether the memo was saved. A save refused for a field in error has already alerted about it, so the
  // caller stays where it is for that field to be fixed rather than carrying on and losing the edit.
  const saveMemo = async () => {
    try {
      console.log('Saving memo ...');
      let {values: editedMemo} = await submitAndShowErrors(formRef.current);
      if (!editedMemo.id) editedMemo.id = getNewUUID();
      // Stamped once, on the first save - an edit by anyone else leaves the original author in place
      if (!editedMemo.straboUserId || !editedMemo.created_by) {
        editedMemo.straboUserId = straboUserId;
        editedMemo.created_by = userName;
      }
      // A memo made before created_timestamp existed has its creation time in its old numeric id
      if (!editedMemo.created_timestamp) {
        editedMemo.created_timestamp = getTimestampFromId(editedMemo.id) || Date.now();
      }
      editedMemo.modified_timestamp = Date.now();
      editedMemo.comments = comments;
      editedMemo.images = updatedImages;
      editedMemo.spots = checkedSpotsIds;
      editedMemo.tags = checkedTagsIds;
      const updatedMemos = [...memos];
      // Saving an edit must leave the memo where it is, so write it back into its own place in the list
      const i = updatedMemos.findIndex(m => m.id === editedMemo.id);
      if (i === -1) updatedMemos.push({...editedMemo});
      else updatedMemos.splice(i, 1, {...editedMemo});
      dispatch(updatedProject({field: 'reports', value: updatedMemos}));
      return true;
    }
    catch (err) {
      console.error('Error saving memo data', err);
      return false;
    }
  };

  /* Exported Functions */

  const checkIsSafeDelete = () => {
    if (!isEmpty(updatedImages)) return 'Remove all images from this memo before deleting.';
  };

  const confirmCloseModal = () => checkMemoChanged(null, closeModal);

  const deleteMemo = () => {
    closeModal();
    const updatedMemos = memos.filter(m => m.id !== memo.id);
    dispatch(updatedProject({field: 'reports', value: updatedMemos}));
  };

  // The picker lists every sample, so the ones a memo cannot hold yet are visible rather than quietly missing
  const handleSampleChecked = (sample, parentSpot) => {
    if (sample.properties?.isSample) handleSpotChecked(sample.properties.id);
    else alertConvertSample(sample, parentSpot);
  };

  const handleSaveComment = (text) => {
    const newComment = {
      created_timestamp: Date.now(),
      id: getNewUUID(),
      name: userName,
      straboUserId: straboUserId,
      text: text,
    };
    const newComments = [...comments, newComment];
    setComments(newComments);
    if (memo?.id) {
      const updatedMemos = memos.map(
        m => m.id === memo.id ? {...m, comments: newComments, modified_timestamp: Date.now()} : m);
      dispatch(updatedProject({field: 'reports', value: updatedMemos}));
    }
  };

  const handleSavePressed = async () => {
    if (await saveMemo()) closeModal();
  };

  const handleSpotChecked = (spotId) => {
    console.log('Spot', spotId, checkedSpotsIds);
    if (checkedSpotsIds.find(id => id === spotId)) setCheckedSpotsIds(checkedSpotsIds.filter(id => id !== spotId));
    else setCheckedSpotsIds([...checkedSpotsIds, spotId]);
  };

  const handleSpotPressed = spot => alertLeaveMemo(getSpotLabel(spot), () => handleSpotPressedCont(spot));

  const handleTagChecked = (tagId) => {
    console.log('Tag', tagId, checkedTagsIds);
    if (checkedTagsIds.find(id => id === tagId)) setCheckedTagsIds(checkedTagsIds.filter(id => id !== tagId));
    else setCheckedTagsIds([...checkedTagsIds, tagId]);
  };

  const handleTagPressed = tag => alertLeaveMemo('Tag', () => handleTagPressedCont(tag));

  return {
    checkedSpotsIds,
    checkedTagsIds,
    checkIsSafeDelete,
    comments,
    confirmCloseModal,
    deleteMemo,
    formRef,
    handleSampleChecked,
    handleSaveComment,
    handleSavePressed,
    handleSpotChecked,
    handleSpotPressed,
    handleTagChecked,
    handleTagPressed,
    hasUnsavedChanges,
    initialValues,
    setIsFormDirty,
    setUpdatedImages,
    updatedImages,
  };
};

export default useMemoModal;
