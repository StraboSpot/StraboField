import React, {useState} from 'react';
import {FlatList} from 'react-native';

import Toast from 'react-native-toast-notifications';

import SampleModalForm from './SampleModalForm';
import SampleModalGeologicUnits from './SampleModalGeologicUnits';
import SampleModalImages from './SampleModalImages';
import useSampleModal from './useSampleModal';
import {SMALL_SCREEN} from '../../shared/styles.constants';
import Loading from '../../shared/ui/Loading';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import UnsavedChangesModal from '../../shared/ui/modals/UnsavedChangesModal';

const SampleModal = ({onPress, openSpotInNotebook, zoomToCurrentLocation}) => {
  /* Data Hooks */

  const {
    checkedTagsIds,
    confirmClose,
    formRef,
    handleTagChecked,
    isLoading,
    namePostfix,
    namePrefix,
    promptProps,
    sampleImages,
    saveSample,
    setIsFormDirty,
    setSampleImages,
    startingNumber,
    toastRef,
  } = useSampleModal({openSpotInNotebook, zoomToCurrentLocation});

  /* Local State */

  const [choicesViewKey, setChoicesViewKey] = useState(null);
  const [isFormInvalid, setIsFormInvalid] = useState(false);

  /* Event Handlers */

  const onCloseModalPressed = () => choicesViewKey ? setChoicesViewKey(null) : confirmClose();

  /* View */

  return (
    <ModalWrapper
      buttonTitleRight={choicesViewKey ? 'Done' : null}
      closeModal={onCloseModalPressed}
      disabled={isFormInvalid}
      isLoading={isLoading}
      onActionPressed={() => saveSample(formRef.current)}
      onFooterButtonPress={onPress}
      overlayStyleOverride={{height: '80%'}}
      showActionButton={!choicesViewKey}
      showCancelButton={false}
      showCloseButton
    >
      <FlatList
        ListHeaderComponent={
          <>
            <SampleModalForm
              choicesViewKey={choicesViewKey}
              formRef={formRef}
              namePostfix={namePostfix}
              namePrefix={namePrefix}
              setChoicesViewKey={setChoicesViewKey}
              setIsFormDirty={setIsFormDirty}
              setIsFormInvalid={setIsFormInvalid}
              startingNumber={startingNumber}
            />
            {!choicesViewKey && (
              <>
                <SampleModalImages sampleImages={sampleImages} setSampleImages={setSampleImages}/>
                <SampleModalGeologicUnits checkedTagsIds={checkedTagsIds} handleTagChecked={handleTagChecked}/>
              </>
            )}
          </>
        }
        bounces={false}
      />

      {SMALL_SCREEN && <Toast ref={toastRef}/>}
      <Loading isLoading={isLoading}/>

      {/* Secondary Modal */}
      <UnsavedChangesModal {...promptProps} headerTitle={'Unsaved Changes'}/>
    </ModalWrapper>
  );
};

export default SampleModal;
