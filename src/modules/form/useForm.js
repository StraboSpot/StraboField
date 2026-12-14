import {getErrorMessages, hasErrors, validateForm} from './form.helpers';
import {isEqual} from '../../shared/helpers';
import alert from '../../shared/ui/alert';

// Saving a form, which reports its errors in an alert. The rest of the form engine (labels, surveys, choices, relevance,
// validateForm) needs no alert and is imported from form.helpers.
const useForm = () => {
  /* Exported Functions */

  // Report the errors on a form and hand back the values a save should write: the failing fields rolled back to
  // what they were, the rest cleaned and kept. Throws when nothing should be saved at all, which is a value the
  // user has just typed and can still fix.
  const showErrors = (form, isLeavingPage) => {
    const errors = form.errors;
    const formName = form.status?.formName || [];
    // What a save writes is the cleaned values, not the text sitting in the fields
    let formValues = validateForm({formName: formName, values: form.values}).values;
    if (hasErrors(form)) {
      const errorMessages = getErrorMessages(form);
      // Each failing field goes back to what it was. A subkey'd field is skipped: this only reaches the top level.
      Object.keys(errors).filter(key => !key.includes('[0].')).forEach((key) => {
        if (form.initialValues[key]) formValues[key] = form.initialValues[key];
        else delete formValues[key];
      });
      // A value the user has just typed stops the save so they can fix it - the field is marked and, on most
      // forms, Save is held until it is. A value that was already wrong when the form opened is different: it is
      // not what they were doing, and refusing everything would leave a record that arrived with a bad value
      // impossible to edit at all, so it keeps its previous value and the rest of the form saves. Leaving the
      // page always takes that second path. A nested field is excluded from it because the roll-back above only
      // reaches the top level, so treating it as partial would write the bad value rather than hold it back.
      const isUnchangedBadValue = key => !key.includes('[0].')
        && isEqual(form.values[key], form.initialValues[key]);
      const isPartialSave = isLeavingPage || Object.keys(errors).every(isUnchangedBadValue);
      if (isPartialSave) {
        // Rolling those fields back can leave nothing else for this save to write, and a page can have saved
        // something of its own besides, so name what happened to these fields and claim nothing more than that
        const hasOtherChanges = !isEqual(formValues, form.initialValues);
        alert('Some Changes Not Saved', 'These fields have errors and were reset to their previous values.'
          + (hasOtherChanges ? ' Your other changes were saved.' : '') + '\n\n' + errorMessages.join('\n'));
      }
      else {
        alert('Error Saving', 'Errors found in the following fields. Your changes were not saved.'
          + ' Please fix them and try again.\n\n' + errorMessages.join('\n'));
      }
      if (!isPartialSave) throw Error('Found validation errors.');  // Stops the caller from saving anything
    }
    return formValues;
  };

  // Submit a form and report its errors the way showErrors does, returning both the errors and the values to save.
  // Formik rebinds innerRef on every commit, so the bag a save starts with is stale in two ways. Its errors are the
  // previous render's, which let a value typed and saved without leaving the field validate against errors from
  // before it was typed, so ask Formik for them directly. Its values are missing anything written in the same tick
  // as the save, as the compass does with its reading, so take a ref where the caller has one and re-read it after
  // submitting. Callers need the errors back because the isLeavingPage path alerts without throwing and saves the
  // valid fields, so only they can tell a whole save from a partial one.
  const submitAndShowErrors = async (formOrRef, isLeavingPage) => {
    const getForm = () => formOrRef.current || formOrRef;
    await getForm().submitForm();
    const form = getForm();
    const errors = await form.validateForm();
    return {errors: errors, values: showErrors({...form, errors: errors}, isLeavingPage)};
  };

  return {
    showErrors,
    submitAndShowErrors,
  };
};

export default useForm;
