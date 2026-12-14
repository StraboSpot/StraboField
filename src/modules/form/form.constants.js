import * as forms from '../../assets/forms';

// Create a dictionary with the labels for each field name and
// each choice value across all forms organized by form
export const LABEL_DICTIONARY = Object.keys(forms.default).reduce((acc, key) => {
  const res = Object.keys(forms.default[key]).reduce((acc1, key1) => {
    const surveyLabels1 = forms.default[key][key1].survey && Object.assign({},
      ...forms.default[key][key1].survey.map(item => ({[item.name]: item.label})));
    const choicesLabels1 = forms.default[key][key1].choices && Object.assign({},
      ...forms.default[key][key1].choices.map(item => ({[item.name]: item.label})));
    return {...acc1, [key1]: {...surveyLabels1, ...choicesLabels1}};
  }, {});
  return {...acc, [key]: res};
}, {});

// A dictionary's own entry only, so a name such as constructor finds nothing rather than what every object has
const getOwnEntry = (dictionary, name) => (
  dictionary && Object.prototype.hasOwnProperty.call(dictionary, name) ? dictionary[name] : undefined);

// The field and choice labels of each form by the form's name, and every form's in one for a name whose form is not
// known. Where two forms share a name or label one alike, the first goes, as measurement_bulk's forms repeat
// measurement's.
const FORM_LABELS_BY_NAME = Object.assign({}, ...Object.values(LABEL_DICTIONARY).reverse());
const ALL_FORM_LABELS = Object.assign({}, ...Object.values(FORM_LABELS_BY_NAME).reverse());

// The labels of the choices of each pick list field in a form: field name → choice name → label
const getChoiceLabelsOfForm = (form) => {
  const labelsByList = {};
  (form.choices ?? []).forEach((choice) => {
    labelsByList[choice.list_name] = {...labelsByList[choice.list_name], [choice.name]: choice.label};
  });
  return Object.fromEntries((form.survey ?? []).filter(field => field.type?.startsWith('select_'))
    .map(field => [field.name, labelsByList[field.type.split(' ')[1]] ?? {}]));
};

// Those of each form by its name, and every form's in one, each field and choice going by the first form to have it
const FORM_ENTRIES = Object.values(forms.default).flatMap(categoryForms => Object.entries(categoryForms));
const CHOICE_LABELS_BY_FORM = Object.fromEntries([...FORM_ENTRIES].reverse()
  .map(([formName, form]) => [formName, getChoiceLabelsOfForm(form)]));
const ALL_CHOICE_LABELS = FORM_ENTRIES.reduce((acc, [, form]) => {
  Object.entries(getChoiceLabelsOfForm(form)).forEach(([fieldName, labels]) => {
    acc[fieldName] = {...labels, ...acc[fieldName]};
  });
  return acc;
}, {});

// The label of a field name, such as one in a sync conflict, from the form named formName where it is known (a
// measurement's type, planar_orientation, is its form's name) and labels it, else from any form. Undefined where no
// form labels it. Forms label some names differently: feature_type is Planar or Linear Feature Type by the form.
export const getFormLabel = (name, formName) => (
  getOwnEntry(getOwnEntry(FORM_LABELS_BY_NAME, formName), name) ?? getOwnEntry(ALL_FORM_LABELS, name));

// The label of a value picked in the field named fieldName (fault is labeled fault, shear_zone shear zone), from the form
// named formName where it is known and picks it there, else from any form where that field is a pick list with that
// choice. Undefined for a value of a field no form picks from, which holds typed text however it reads.
export const getChoiceLabel = (fieldName, value, formName) => (
  getOwnEntry(getOwnEntry(getOwnEntry(CHOICE_LABELS_BY_FORM, formName), fieldName), String(value))
  ?? getOwnEntry(getOwnEntry(ALL_CHOICE_LABELS, fieldName), String(value)));

// console.log('LABEL_DICTIONARY', LABEL_DICTIONARY);
