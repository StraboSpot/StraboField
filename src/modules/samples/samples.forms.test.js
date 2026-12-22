import React from 'react';
import {TextInput} from 'react-native';

import ReactTestRenderer, {act} from 'react-test-renderer';

import {SAMPLE_FORM_NAME} from './samples.constants';
import Form from '../form/Form';
import FormikWrapper from '../form/FormikWrapper';

const render = async (initialValues) => {
  let tree;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <FormikWrapper formName={SAMPLE_FORM_NAME} initialValues={initialValues}>
        {formProps => <Form {...formProps} formName={SAMPLE_FORM_NAME} renderInline/>}
      </FormikWrapper>,
    );
  });
  return tree;
};

// The names of the fields on screen, in the order they are drawn
const getFieldNames = tree => tree.root
  .findAll(node => typeof node.type === 'function' && /InputField$/.test(node.type.name))
  .map(node => node.props.name);

describe('sample form other sampling purpose', () => {
  it('is a multiline field directly below the main sampling purpose when that is Other', async () => {
    const tree = await render({main_sampling_purpose: 'other'});
    const names = getFieldNames(tree);

    expect(names[names.indexOf('main_sampling_purpose') + 1]).toBe('other_sampling_purpose');
    const input = tree.root.findAllByType(TextInput).find(node => node.props.testID === 'other_sampling_purpose');
    expect(input.props.multiline).toBe(true);
  });

  it('is hidden for any other purpose', async () => {
    const tree = await render({main_sampling_purpose: 'fabric___micro'});

    expect(getFieldNames(tree)).toContain('main_sampling_purpose');
    expect(getFieldNames(tree)).not.toContain('other_sampling_purpose');
  });
});
