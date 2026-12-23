import React from 'react';
import {Text} from 'react-native';

import ModalWrapper from './ModalWrapper';
import overlayStyles from './overlay.styles';
import {UNSAVED_CHANGES_CHOICES} from './unsavedChanges.constants';
import {MAX_CONTENT_WIDTH} from '../../styles.constants';

// Asks what to do with unsaved changes before something else runs, with the same three choices wherever it is shown.
// The caller says what the changes are, and gets the rest from useUnsavedChangesPrompt's promptProps. A tap on the
// backdrop doesn't answer it: on web the second click of a double click on the map lands there as the prompt opens.
const UnsavedChangesModal = ({headerTitle, isSaveDisabled, isVisible, message, onChoose, onDismiss}) => {
  const keepEditing = () => onChoose(UNSAVED_CHANGES_CHOICES.KEEP_EDITING);

  return (
    <ModalWrapper
      actionTitle={'Save'}
      cancelTitle={'Keep Editing'}
      closeModal={keepEditing}
      deleteTitle={'Discard'}
      disabled={isSaveDisabled}
      headerTitle={headerTitle}
      isContentSized
      isVisible={isVisible}
      onActionPressed={() => onChoose(UNSAVED_CHANGES_CHOICES.SAVE)}
      onCancelPress={keepEditing}
      onDeletePress={() => onChoose(UNSAVED_CHANGES_CHOICES.DISCARD)}
      onDismiss={onDismiss}
      // Wider than a standard modal so the three buttons fit on one row
      overlayStyleOverride={{height: 'auto', maxWidth: '95%', width: MAX_CONTENT_WIDTH}}
      showDeleteButton
    >
      <Text style={[overlayStyles.statusMessageText, {paddingVertical: 40}]}>{message}</Text>
    </ModalWrapper>
  );
};

export default UnsavedChangesModal;
