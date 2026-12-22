import tephraBasic from '../../assets/forms/tephra/basic.json';
import {isRequired} from '../form/form.helpers';

// A tephra layer needs a typical thickness, or else both a minimum and a maximum. The rules sit on Minimum and
// Maximum only, each depending on Typical: rules that refer back to each other are refused as a loop by
// KoboToolbox, where the form is edited.
describe('tephra basic thickness', () => {
  const fields = Object.fromEntries(tephraBasic.survey.map(field => [field.name, field]));
  // The thicknesses the form would still ask for: required, and left empty
  const getMissing = values => ['thickness_typical', 'thickness_minimum', 'thickness_maximum']
    .filter(name => isRequired(fields[name], values) && values[name] === undefined);

  it.each([
    ['nothing', {}, ['thickness_minimum', 'thickness_maximum']],
    ['only a minimum', {thickness_minimum: 1}, ['thickness_maximum']],
    ['only a maximum', {thickness_maximum: 3}, ['thickness_minimum']],
    ['a minimum and a maximum', {thickness_minimum: 1, thickness_maximum: 3}, []],
    ['a typical thickness', {thickness_typical: 2}, []],
    ['a typical thickness and a maximum', {thickness_typical: 2, thickness_maximum: 3}, []],
  ])('with %s, asks for %j', (_given, values, missing) => {
    expect(getMissing(values)).toEqual(missing);
  });

  it('has no rule on Typical, so no rule refers back to the one depending on it', () => {
    expect(fields.thickness_typical.required).toBe('false');
  });
});
