import React, {useState} from 'react';
import {FlatList, Text, View} from 'react-native';

import {useSelector} from 'react-redux';

import MemoComments from './MemoComments';
import MemoForm from './MemoForm';
import MemoImages from './MemoImages';
import MemoMetadata from './MemoMetadata';
import MemoSpots from './MemoSpots';
import MemoTags from './MemoTags';
import useMemoModal from './useMemoModal';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import WarningModal from '../../shared/ui/modals/WarningModal';

const MemoModal = ({openSpotInNotebook}) => {
  /* Data Hooks */

  const {isReadOnly: isReadOnlyProject} = useSelector(state => state.project?.project);
  const {straboUserId} = useSelector(state => state.user);

  const {
    checkIsSafeDelete,
    checkedSpotsIds,
    checkedTagsIds,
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
  } = useMemoModal({openSpotInNotebook: openSpotInNotebook});

  /* Local State */

  const [errorMessage, setErrorMessage] = useState('');
  const [isDeleteMemoModalVisible, setIsDeleteMemoModalVisible] = useState(false);
  const [isFormInvalid, setIsFormInvalid] = useState(false);

  /* Derived Variables */

  // A new memo can arrive with values already set (the Spot it was created from), so only a saved memo has an id
  const isNewMemo = !initialValues.id;
  // Someone else's memo is theirs to edit, so it opens to read. A memo with no author recorded predates the
  // stamping and belongs to nobody in particular, so it stays editable
  const isReadOnly = isReadOnlyProject
    || (!!initialValues?.straboUserId && initialValues.straboUserId !== straboUserId);

  /* Event Handlers */

  const handleDeletePressed = () => {
    setErrorMessage(checkIsSafeDelete());
    setIsDeleteMemoModalVisible(true);
  };

  /* View */

  return (
    <>
      <ModalWrapper
        actionTitle={isNewMemo ? 'Save' : hasUnsavedChanges ? 'Update' : 'Done'}
        closeModal={confirmCloseModal}
        disabled={isFormInvalid}
        headerTitle={isReadOnly ? 'View Memo' : isNewMemo ? 'Create New Memo' : 'Update Memo'}
        onActionPressed={isNewMemo || hasUnsavedChanges ? handleSavePressed : confirmCloseModal}
        onDeletePress={handleDeletePressed}
        overlayStyleOverride={{width: '80%'}}
        showActionButton={!isReadOnly}
        showCancelButton={false}
        showCloseButton
        showDeleteButton={!isNewMemo && !isReadOnly}
      >
        <FlatList
          ListHeaderComponent={
            // Each section is rendered once. A second MemoForm would mount its own Formik and take
            // formRef, so the save would read whichever instance rendered last rather than the one
            // being typed into
            <>
              <MemoForm
                initialValues={initialValues}
                isReadOnly={isReadOnly}
                onDirtyChange={setIsFormDirty}
                ref={formRef}
                setIsFormInvalid={setIsFormInvalid}
              />
              {!isNewMemo && (
                <MemoMetadata
                  createdBy={initialValues.created_by}
                  createdTimestamp={initialValues.created_timestamp}
                  modifiedTimestamp={initialValues.modified_timestamp}
                />
              )}
              <MemoImages
                isReadOnly={isReadOnly}
                setUpdatedImages={setUpdatedImages}
                updatedImages={updatedImages}
              />
              <View style={{paddingTop: 10}}/>
              <MemoSpots
                checkedSpotsIds={checkedSpotsIds}
                handleChecked={handleSpotChecked}
                handleSpotPressed={handleSpotPressed}
                isReadOnly={isReadOnly}
              />
              <View style={{paddingTop: 10}}/>
              <MemoSpots
                checkedSpotsIds={checkedSpotsIds}
                handleChecked={handleSampleChecked}
                handleSpotPressed={handleSpotPressed}
                isReadOnly={isReadOnly}
                isSamples
              />
              <View style={{paddingTop: 10}}/>
              <MemoTags
                checkedTagsIds={checkedTagsIds}
                handleTagChecked={handleTagChecked}
                handleTagPressed={handleTagPressed}
                isReadOnly={isReadOnly}
              />
              <View style={{paddingTop: 10}}/>
              <MemoComments
                comments={comments}
                isReadOnlyProject={isReadOnlyProject}
                onSaveComment={handleSaveComment}
              />
            </>
          }
          bounces={false}
        />

        {/* Modal */}
        <WarningModal
          cancelTitle={errorMessage ? 'Ok' : 'Cancel'}
          isVisible={isDeleteMemoModalVisible}
          onCancelPress={() => setIsDeleteMemoModalVisible(false)}
          onConfirmPress={deleteMemo}
          overlayStyleOverride={{height: '30%'}}
          showCancelButton={true}
          showConfirmButton={isDeleteMemoModalVisible && !errorMessage}
          title={'Delete Memo?'}
        >
          {errorMessage ? <Text>Unable to delete memo.{'\n'}{errorMessage}</Text>
            : <Text>Are you sure you want to delete this memo?</Text>}
        </WarningModal>
      </ModalWrapper>

    </>
  );
};

export default MemoModal;
