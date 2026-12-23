import {useState} from 'react';

import useForm from './useForm';
import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import useUnsavedChangesPrompt from '../../shared/ui/modals/useUnsavedChangesPrompt';

// Closes a modal or panel holding a form, asking first when there are unsaved changes. It renders UnsavedChangesModal
// with promptProps. hasOtherChanges covers what it saves besides the form, and saveAndClose is its own Save.
// confirmClose resolves whether it closed, going by what saveAndClose resolves for a Save.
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
      if (choice === UNSAVED_CHANGES_CHOICES.KEEP_EDITING) return false;
      if (choice === UNSAVED_CHANGES_CHOICES.SAVE) return !!await saveAndClose(form);
    }
    closeModal();
    return true;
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
