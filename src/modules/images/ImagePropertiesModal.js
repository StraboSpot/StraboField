import React, {forwardRef, useImperativeHandle, useRef, useState} from 'react';
import {FlatList, Platform, useWindowDimensions, Text, View} from 'react-native';

import imageStyles from './image.styles';
import {IMAGE_PROPERTIES_FORM_NAME} from './images.constants';
import {SMALL_SCREEN} from '../../shared/styles.constants';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import UnsavedChangesModal from '../../shared/ui/modals/UnsavedChangesModal';
import SwitchWrapper from '../../shared/ui/SwitchWrapper';
import Form from '../form/Form';
import formStyles from '../form/form.styles';
import FormikWrapper from '../form/FormikWrapper';
import useConfirmClose from '../form/useConfirmClose';
import useForm from '../form/useForm';
import useUnsavedEdit from '../home/useUnsavedEdit';

// The ref's confirmClose is for the image viewer, whose own close stays in reach while this shows as a view over it
const ImagePropertiesModal = forwardRef(({
                                           closeModal,
                                           image,
                                           isReadOnly,
                                           isVisible,
                                           saveUpdatedImage,
                                           setImageToView,
                                         }, ref) => {
  /* Data Hooks */

  const {submitAndShowErrors} = useForm();
  const {height: windowHeight} = useWindowDimensions();

  /* Local State */

  const formRef = useRef(null);

  const [isAnnotated, setIsAnnotated] = useState(image.annotated);
  const [isFormDirty, setIsFormDirty] = useState(false);
  const [isFormInvalid, setIsFormInvalid] = useState(false);

  /* Derived Variables */

  const isAnnotatedChanged = !!isAnnotated !== !!image.annotated;

  /* Side Effects */

  useUnsavedEdit(isFormDirty || isAnnotatedChanged);

  /* Logic Helpers */

  const saveFormAndGo = async () => {
    try {
      let {values: formValues} = await submitAndShowErrors(formRef.current);
      if (isAnnotated) formValues = {...formValues, annotated: isAnnotated};
      else if (formValues.annotated) delete formValues.annotated;
      setImageToView(formValues);
      saveUpdatedImage(formValues);
      closeModal();
    }
    catch (err) {
      console.error('Error submitting form', err);
    }
  };

  const {confirmClose, promptProps} = useConfirmClose({
    closeModal: closeModal,
    formRef: formRef,
    hasOtherChanges: isAnnotatedChanged,
    message: 'Your changes to this image\'s properties haven\'t been saved.',
    saveAndClose: () => saveFormAndGo(),
  });

  useImperativeHandle(ref, () => ({confirmClose}));

  /* Render Functions */

  const renderForm = isInline => (
    <FormikWrapper
      formName={IMAGE_PROPERTIES_FORM_NAME}
      initialValues={image}
      innerRef={formRef}
      setIsFormDirty={setIsFormDirty}
      setIsFormInvalid={setIsFormInvalid}
    >
      {formProps => (
        <Form
          {...formProps}
          formName={IMAGE_PROPERTIES_FORM_NAME}
          isReadOnly={isReadOnly}
          renderInline={isInline}
        />
      )}
    </FormikWrapper>
  );

  const renderBasemapSwitch = () => (
    <View style={imageStyles.imageBasemapSwitchRow}>
      <View style={imageStyles.imageBasemapSwitchControl}>
        <SwitchWrapper disabled={isReadOnly} onValueChange={setIsAnnotated} value={isAnnotated}/>
      </View>
      <View style={[formStyles.fieldLabelContainer, imageStyles.imageBasemapSwitchLabelContainer]}>
        <Text style={[formStyles.fieldLabel, imageStyles.imageBasemapSwitchLabel]}>Use as Image Basemap?</Text>
      </View>
    </View>
  );

  /* View */

  return (
    <ModalWrapper
      closeModal={confirmClose}
      disabled={isFormInvalid}
      // On large-screen native (iPad) render as a plain view overlay instead of the rn-vui Overlay,
      // whose built-in KeyboardAvoidingView pushes the whole modal up when the keyboard opens (hiding
      // the top/focused field). Without it, the modal stays put and the form's keyboard-aware FlatList
      // scrolls the focused field above the keyboard. Small screens keep their full-screen modal path.
      doesRenderAsView={Platform.OS !== 'web' && !SMALL_SCREEN}
      headerTitle={'Image Properties'}
      isVisible={isVisible}
      onActionPressed={saveFormAndGo}
      overlayStyleOverride={{height: windowHeight * 0.9}}
      showActionButton={!isReadOnly}
      showCancelButton={false}
      showCloseButton
    >
      {/* Web has no scroll container of its own, so wrap the form in a bounded, scrollable FlatList.
       On native, render the fields inline so ModalWrapper's keyboard-aware FlatList is the single
       scroll container — nesting FlatLists breaks iOS scroll-to-focused-input (the focused field
       scrolls out of view instead of just above the keyboard). */}
      {Platform.OS === 'web' ? (
        <View style={{flex: 1, minHeight: 0, overflow: 'hidden'}}>
          <FlatList
            ListFooterComponent={renderBasemapSwitch()}
            ListHeaderComponent={renderForm(false)}
            bounces={false}
            contentContainerStyle={{paddingBottom: 8}}
            style={{flex: 1, minHeight: 0}}
          />
        </View>
      ) : (
        <>
          {renderForm(true)}
          {renderBasemapSwitch()}
        </>
      )}

      {/* Modal */}
      <UnsavedChangesModal {...promptProps} headerTitle={'Unsaved Changes'}/>
    </ModalWrapper>
  );
});

export default ImagePropertiesModal;
