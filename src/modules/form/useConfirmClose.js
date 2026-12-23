import {useState} from 'react';

import useForm from './useForm';
import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import useUnsavedChangesPrompt from '../../shared/ui/modals/useUnsavedChangesPrompt';

// Closes a modal that holds a form, asking first when there are unsaved changes. The modal renders UnsavedChangesModal
// with promptProps. hasOtherChanges covers what the modal saves besides the form, and saveAndClose is its own Save.
const useConfirmClose = ({closeModal, formRef, hasOtherChanges = false, message, saveAndClose}) => {
  /* Data Hooks */

  const {getErrorMessages} = useForm();
  const {askAboutUnsavedChanges, promptProps} = useUnsavedChangesPrompt();

  /* Local State */

  const [saveHeldReasons, setSaveHeldReasons] = useState([]);

  /* Derived Variables */

  const isSaveHeld = saveHeldReasons.length > 0;

  /* Exported Functions */

  const confirmClose = async () => {
    // Taken before asking, as the form can start over behind the prompt
    const form = formRef.current;
    if (form?.dirty || hasOtherChanges) {
      setSaveHeldReasons(form ? getErrorMessages(form) : []);
      const choice = await askAboutUnsavedChanges();
      if (choice === UNSAVED_CHANGES_CHOICES.KEEP_EDITING) return;
      if (choice === UNSAVED_CHANGES_CHOICES.SAVE) {
        await saveAndClose(form);
        return;
      }
    }
    closeModal();
  };

  return {
    confirmClose,
    promptProps: {
      ...promptProps,
      isSaveDisabled: isSaveHeld,
      message: message + (isSaveHeld ? '\n\nTo save, first fix:\n' + saveHeldReasons.join('\n') : ''),
    },
  };
};

export default useConfirmClose;
