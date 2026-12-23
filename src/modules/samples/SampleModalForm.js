import React from 'react';
import {View} from 'react-native';

import {ButtonGroup} from '@rn-vui/base';

import {
  SAMPLE_FIRST_KEYS,
  SAMPLE_FORM_NAME,
  SAMPLE_IGSN_KEY,
  SAMPLE_INPLACENESS_KEY,
  SAMPLE_ORIENTED_KEY,
  SAMPLE_TYPE_KEY,
} from './samples.constants';
import {PRIMARY_ACCENT_COLOR, PRIMARY_TEXT_COLOR, SMALL_TEXT_SIZE} from '../../shared/styles.constants';
import Form from '../form/Form';
import {getChoices, getRelevantFields, getSurvey} from '../form/form.helpers';
import FormikWrapper from '../form/FormikWrapper';
import FormSlider from '../form/FormSlider';
import MainButtons from '../form/MainButtons';

const SampleModalForm = ({
                           choicesViewKey,
                           formRef,
                           namePostfix,
                           namePrefix,
                           setChoicesViewKey,
                           setIsFormDirty,
                           setIsFormInvalid,
                           startingNumber,
                         }) => {
  /* Derived Variables */

  const choices = getChoices(SAMPLE_FORM_NAME);
  const survey = getSurvey(SAMPLE_FORM_NAME);
  const firstKeysFields = SAMPLE_FIRST_KEYS.map(k => survey.find(f => f.name === k));

  /* Event Handlers */

  const onOrientedButtonPress = (i) => {
    const currentValue = formRef.current?.values[SAMPLE_ORIENTED_KEY];
    if (i === 0) formRef.current?.setFieldValue(SAMPLE_ORIENTED_KEY, currentValue === 'yes' ? undefined : 'yes');
    else formRef.current?.setFieldValue(SAMPLE_ORIENTED_KEY, currentValue === 'no' ? undefined : 'no');
  };

  /* Logic Helpers */

  const formatNumber = num => num < 10 ? '0' + num : num;

  const getSelectedOrientedIndex = () => {
    const value = formRef.current?.values[SAMPLE_ORIENTED_KEY];
    if (value === 'yes') return 0;
    if (value === 'no') return 1;
    return undefined;
  };

  /* Render Functions */

  const renderForm = formProps => (
    <>
      <MainButtons
        formName={SAMPLE_FORM_NAME}
        formProps={formProps}
        mainKeys={SAMPLE_TYPE_KEY}
        setChoicesViewKey={setChoicesViewKey}
      />
      <Form {...formProps} formName={SAMPLE_FORM_NAME} surveyFragment={firstKeysFields}/>
      <FormSlider
        choices={choices}
        fieldKey={SAMPLE_INPLACENESS_KEY}
        formProps={formProps}
        labels={['In Place', 'Float']}
        survey={survey}
      />
      <ButtonGroup
        buttonStyle={{padding: 5}}
        buttons={['Oriented', 'Unoriented']}
        containerStyle={{borderRadius: 10, height: 40}}
        onPress={onOrientedButtonPress}
        selectedButtonStyle={{backgroundColor: PRIMARY_ACCENT_COLOR}}
        selectedIndex={getSelectedOrientedIndex()}
        textStyle={{color: PRIMARY_TEXT_COLOR, fontSize: SMALL_TEXT_SIZE}}
      />
    </>
  );

  const renderSubform = formProps => (
    <Form
      {...formProps}
      formName={SAMPLE_FORM_NAME}
      getIsDisabled={fieldName => fieldName === SAMPLE_IGSN_KEY}
      surveyFragment={getRelevantFields(survey, choicesViewKey)}
    />
  );

  /* View */

  return (
    <FormikWrapper
      enableReinitialize
      formName={SAMPLE_FORM_NAME}
      initialValues={{
        inplaceness_of_sample: '5___definitely',
        material_type: 'intact_rock',
        sample_id_name: namePrefix + (namePostfix || formatNumber(startingNumber)),
        sample_type: 'individual_sample',
      }}
      innerRef={formRef}
      setIsFormDirty={setIsFormDirty}
      setIsFormInvalid={setIsFormInvalid}
    >
      {formProps => (
        // No flex here: this sits in the modal's scrolling body alongside the images and geologic units
        // sections, so it must size to its content. `flex: 1` collapses it to the leftover space and its
        // fields overflow onto the sections below.
        <View>
          {choicesViewKey ? renderSubform(formProps) : renderForm(formProps)}
        </View>
      )}
    </FormikWrapper>
  );
};

export default SampleModalForm;
