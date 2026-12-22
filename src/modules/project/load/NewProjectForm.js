import React, {useRef, useState} from 'react';
import {FlatList, View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {useAutoSaveNow} from '../../../services/files/useAutoSave';
import {SECONDARY_BACKGROUND_COLOR} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import ActionButton from '../../../shared/ui/buttons/ActionButton';
import Form from '../../form/Form';
import FormikWrapper from '../../form/FormikWrapper';
import useForm from '../../form/useForm';
import {setIsProjectLoadSelectionModalVisible} from '../../home/home.slice';
import {MAIN_MENU_ITEMS} from '../../main-menu-panel/mainMenu.constants';
import {setMenuSelectionPage, setSidePanelVisible} from '../../main-menu-panel/mainMenuPanel.slice';
import {PROJECT_DESCRIPTION_FORM_NAME} from '../project.constants';
import useProject from '../useProject';

const initialValues = {
  start_date: new Date().toISOString(),
  gps_datum: 'WGS84 (Default)',
  // No magnetic_declination default: a new project starts with the field empty so it can be seeded from the
  // first GPS/centroid reading (or entered manually), rather than baking in a literal 0 that reads as a real value.
};

const NewProjectForm = ({openMainMenuPanel}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isProjectLoadSelectionModalVisible = useSelector(state => state.home.isProjectLoadSelectionModalVisible);

  const {submitAndShowErrors} = useForm();
  const {initializeNewProject} = useProject();
  const {autoSaveNow} = useAutoSaveNow();

  /* Local State */

  const formRef = useRef(null);

  const [isFormInvalid, setIsFormInvalid] = useState(false);

  /* Logic Helpers */

  const confirmNewProjectWithoutBackup = () => new Promise((resolve) => {
    alert('Backup Failed',
      'The current project could not be saved to the device. Starting a new project will replace it, and any'
      + ' changes not yet uploaded will be lost.',
      [
        {onPress: () => resolve(false), style: 'cancel', text: 'Cancel'},
        {onPress: () => resolve(true), style: 'destructive', text: 'Start Anyway'},
      ]);
  });

  const saveForm = async () => {
    try {
      const {values: formValues} = await submitAndShowErrors(formRef.current);
      // The open project is replaced, so it is saved to the device first
      const {hasFailed} = await autoSaveNow();
      if (hasFailed && !await confirmNewProjectWithoutBackup()) return;
      console.log('Saving form...');
      await initializeNewProject(formValues);
      console.log('New Project created', formValues.project_name);
      if (isProjectLoadSelectionModalVisible) dispatch(setIsProjectLoadSelectionModalVisible(false));
      dispatch(setSidePanelVisible({bool: false}));
      dispatch(setMenuSelectionPage({name: MAIN_MENU_ITEMS.MANAGE_PROJECT.DATASETS}));
      if (openMainMenuPanel) openMainMenuPanel();
    }
    catch (err) {
      console.error('Error submitting form', err);
    }
  };

  /* Render Functions */

  const renderFormFields = () => {
    console.log('Rendering form:', PROJECT_DESCRIPTION_FORM_NAME.join('.'), 'with values:', initialValues);
    return (
      <FormikWrapper
        enableReinitialize={false}
        formName={PROJECT_DESCRIPTION_FORM_NAME}
        initialValues={initialValues}
        innerRef={formRef}
        setIsFormInvalid={setIsFormInvalid}
      >
        {formProps => <Form {...formProps} formName={PROJECT_DESCRIPTION_FORM_NAME}/>}
      </FormikWrapper>
    );
  };

  /* View */

  return (
    <View style={{flex: 1, backgroundColor: SECONDARY_BACKGROUND_COLOR}}>
      {/* Pass the rendered element, not the function: a function prop is a new component type each
       render, which remounts Formik and wipes entered values (e.g. on a map tap that re-renders). */}
      <FlatList ListHeaderComponent={renderFormFields()}/>
      <ActionButton
        disabled={isFormInvalid}
        onPress={saveForm}
        title={'Save New Project'}
      />
    </View>
  );
};

export default NewProjectForm;
