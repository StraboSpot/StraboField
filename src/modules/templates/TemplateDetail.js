import React, {useContext, useRef, useState} from 'react';
import {Text} from 'react-native';

import {ListItem} from '@rn-vui/base';
import {useDispatch} from 'react-redux';

import TemplateNameField from './TemplateNameField';
import {MEASUREMENT_TEMPLATE_KEY, MEASUREMENT_TEMPLATE_TYPES, TEMPLATE_FIELD_LABELS} from './templates.constants';
import {getTemplateFormValues, getTemplateSurvey, validateTemplateName} from './templates.helpers';
import useTemplates from './useTemplates';
import commonStyles from '../../shared/common.styles';
import DeleteButton from '../../shared/ui/buttons/DeleteButton';
import SaveAndCancelButtons from '../../shared/ui/buttons/SaveAndCancelButtons';
import DeleteConformationDialogBox from '../../shared/ui/modals/DeleteConformationDialogBox';
import Form from '../form/Form';
import {getSurvey, validateForm} from '../form/form.helpers';
import FormFlatList from '../form/FormFlatList';
import FormikWrapper from '../form/FormikWrapper';
import TextInputField from '../form/inputs/TextInputField';
import {LeavePageContext, useUnsavedFormChanges} from '../notebook-panel/LeavePageContext';
import {PET_PAGES, SED_PAGES} from '../page/page.constants';
import {IGNEOUS_ROCK_CLASSES} from '../petrology/rocks/rocks.constants';
import {deletedTemplate} from '../project/projects.slice';

const TemplateDetail = ({goBack, template, templateType}) => {
  /* Data Hooks */

  const {confirmLeavePage, hasUnsavedPageChanges} = useContext(LeavePageContext);
  const dispatch = useDispatch();

  // Asks the gate Templates provides. The name is in the same form as the values, so a rename alone asks too.
  const formRef = useRef(null);
  const {saveTemplate} = useTemplates();
  const {isFormDirty, isFormInvalid, markSaved, setIsFormDirty, setIsFormInvalid} = useUnsavedFormChanges({
    formRef: formRef,
    getMessage: () => 'Your changes to this template haven\'t been saved.',
    save: () => saveTemplateForm(),
  });

  /* Local State */

  const [isDeleteConfirmModalVisible, setIsDeleteConfirmModalVisible] = useState(false);

  /* Derived Variables */

  // Igneous rocks are a pet page split in two by rock class, so their template types are the classes themselves
  const isPet = PET_PAGES.some(p => p.key === templateType)
    || Object.values(IGNEOUS_ROCK_CLASSES).includes(templateType);
  const isSed = SED_PAGES.some(p => p.key === templateType);
  const groupKey = isPet ? 'pet' : isSed ? 'sed' : 'general';
  const isNotes = templateType === 'notes';
  // A measurement template names its own orientation in values.type and, as in TemplatesPicker, uses the bulk edit
  // survey, which has no label or reading. Every other kind is named by its page. A note has no survey to check.
  const formName = isNotes ? undefined
    : template.values.type ? ['measurement_bulk', template.values.type] : [groupKey, templateType];
  const templateKey = MEASUREMENT_TEMPLATE_TYPES.includes(templateType) ? MEASUREMENT_TEMPLATE_KEY : templateType;

  /* Event Handlers */

  const handleCancelPressed = async () => {
    if (hasUnsavedPageChanges() && !await confirmLeavePage()) return;
    goBack();
  };

  const handleDeletePressed = () => setIsDeleteConfirmModalVisible(true);

  /* Logic Helpers */

  const deleteTemplate = () => {
    dispatch(deletedTemplate({key: templateKey, template: template}));
    goBack();
    setIsDeleteConfirmModalVisible(false);
  };

  const saveTemplateAndGo = async () => {
    if (await saveTemplateForm()) goBack();
  };

  // Resolves whether it saved, for the gate as well as Save
  async function saveTemplateForm() {
    try {
      await saveTemplate(formRef.current, templateKey, template);
      markSaved();
      return true;
    }
    catch (err) {
      return false;
    }
  }

  const validateTemplate = values => ({...(formName ? validateForm({formName: formName, values: values}).errors : {}),
    ...validateTemplateName(values)});

  /* Render Functions */

  const renderDeleteConfirmationModal = () => {
    return (
      <DeleteConformationDialogBox
        headerTitle={'Confirm Delete!'}
        isVisible={isDeleteConfirmModalVisible}
        onActionPressed={deleteTemplate}
        onCancelPress={() => setIsDeleteConfirmModalVisible(false)}
      >
        <Text style={{textAlign: 'center'}}>Are you sure you want to delete Template {template.name}?</Text>
      </DeleteConformationDialogBox>
    );
  };

  // The name takes the focus while a new template still needs one
  const renderNoteField = () => {
    return (
      <ListItem containerStyle={commonStyles.listItemFormField}>
        <ListItem.Content>
          <TextInputField appearance={'multiline'} autoFocus={!!template.name} customHeight={300} name={'note'}/>
        </ListItem.Content>
      </ListItem>
    );
  };

  // FormFlatList is the single scroll container, so Form renders its fields inline rather than in its own list
  const renderTemplateFields = () => {
    return (
      <FormFlatList>
        <FormikWrapper
          fieldLabels={TEMPLATE_FIELD_LABELS}
          formName={formName}
          initialValues={getTemplateFormValues(template)}
          innerRef={formRef}
          setIsFormDirty={setIsFormDirty}
          setIsFormInvalid={setIsFormInvalid}
          validate={validateTemplate}
        >
          {formProps => (
            <>
              <TemplateNameField/>
              {isNotes ? renderNoteField() : (
                <Form
                  {...formProps}
                  formName={formName}
                  renderInline={true}
                  surveyFragment={getTemplateSurvey(getSurvey(formName))}
                />
              )}
            </>
          )}
        </FormikWrapper>
        {template?.id && <DeleteButton onPress={handleDeletePressed} title={'Delete Template'}/>}
      </FormFlatList>
    );
  };

  /* View */

  return (
    <>
      {/* Nothing changed means nothing to save */}
      <SaveAndCancelButtons
        cancel={handleCancelPressed}
        getIsDisabled={isFormInvalid || !isFormDirty}
        save={saveTemplateAndGo}
      />
      {renderTemplateFields()}

      {/* Child Modal */}
      {isDeleteConfirmModalVisible && renderDeleteConfirmationModal()}
    </>
  );
};

export default TemplateDetail;
