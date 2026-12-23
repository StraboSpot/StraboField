import React, {useRef} from 'react';

import Sketch from './Sketch';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import UnsavedChangesModal from '../../shared/ui/modals/UnsavedChangesModal';
import useUnsavedChangesPrompt from '../../shared/ui/modals/useUnsavedChangesPrompt';
import useUnsavedEdit from '../home/useUnsavedEdit';

const SketchModal = ({image, saveImages, saveUpdatedImage, setIsSketchModalVisible}) => {
  /* Data Hooks */

  const {askAboutUnsavedChanges, promptProps} = useUnsavedChangesPrompt();

  /* Local State */

  const sketchRef = useRef(null);

  /* Side Effects */

  // Drawn on or not, since following the strokes would re-render the canvas, which cuts a stroke short
  useUnsavedEdit(true);

  /* Event Handlers */

  // Save closes the modal itself once the sketch is saved, which over an existing image first asks how to save it
  const handleClosePressed = async () => {
    if (sketchRef.current?.hasStrokes()) {
      const choice = await askAboutUnsavedChanges();
      if (choice === UNSAVED_CHANGES_CHOICES.SAVE) sketchRef.current?.save();
      if (choice !== UNSAVED_CHANGES_CHOICES.DISCARD) return;
    }
    setIsSketchModalVisible(false);
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={handleClosePressed}
      fullscreen
      headerTitle={'Sketch'}
      scrollEnabled={false}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton
    >
      <Sketch
        image={image}
        ref={sketchRef}
        saveImages={saveImages}
        saveUpdatedImage={saveUpdatedImage}
        setIsSketchModalVisible={setIsSketchModalVisible}
      />

      {/* Modal */}
      <UnsavedChangesModal
        {...promptProps}
        headerTitle={'Unsaved Changes'}
        message={'Your sketch hasn\'t been saved.'}
      />
    </ModalWrapper>
  );
};

export default SketchModal;
