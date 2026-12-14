import moment from 'moment';

import {LABEL_DICTIONARY} from './form.constants';
import * as forms from '../../assets/forms';
import {isEmpty} from '../../shared/helpers';

// Compiled skip-logic and required-logic functions, keyed by the XLSForm string they came from. The strings are
// fixed by the survey JSON — 548 distinct ones across every form — so this is bounded and never needs clearing.
const compiledLogic = new Map();

/* Internal Functions */

// Rewrite an XLSForm logic string as the body of a JS function of the form's values
const convertXLSFormLogicToJS = (logic) => {
  logic = logic.replace(/not/g, '!');
  logic = logic.replace(/selected\(\${(.*?)}, /g, 'values?.$1?.includes(');
  logic = logic.replace(/\$/g, '');
  logic = logic.replace(/{/g, 'values?.');
  logic = logic.replace(/}/g, '');
  logic = logic.replace(/''/g, 'undefined');
  logic = logic.replace(/ = /g, ' == ');
  logic = logic.replace(/ or /g, ' || ');
  logic = logic.replace(/ and /g, ' && ');
  return logic;
};

// The lowest value an XLSForm constraint string allows, and whether that bound is inclusive, or undefined where it
// sets no minimum. The inclusive form is matched first and the exclusive form only if there is none, since '>='
// also contains '>'.
const getConstraintMinimum = (constraint) => {
  const inclusiveMatch = constraint.match(/>=\s(-?\d*)/i);
  const exclusiveMatch = inclusiveMatch ? null : constraint.match(/>\s(-?\d*)/i);
  const match = inclusiveMatch || exclusiveMatch;
  return match && {isInclusive: !!inclusiveMatch, min: parseFloat(match[1])};
};

// A dictionary's own entry only, so a name such as constructor finds nothing rather than what every object has
const getOwnEntry = (dictionary, name) => (
  dictionary && Object.prototype.hasOwnProperty.call(dictionary, name) ? dictionary[name] : undefined);

// Whether a value is a date or time as the forms save one, an ISO string. A number is ruled out before parsing:
// Date.parse reads it as text, and Hermes accepts some long ones that new Date, taking them as milliseconds, finds
// out of range, so toISOString throws.
const isIsoDateString = value => typeof value === 'string' && !isNaN(Date.parse(value))
  && new Date(value).toISOString() === value;

/* Exported Functions */

// The choices of the form named [category, name]
export const getChoices = ([category, name]) => forms.default[category]?.[name]?.choices || [];

// The choices of the pick list field named key in a form's survey and choices
export const getChoicesByKey = (survey, choices, key) => {
  const field = survey.find(f => f.name === key);
  if (field) {
    const choicesListName = field.type?.split(' ')[1];
    return choices.filter(choice => choice.list_name === choicesListName);
  }
  else return {};
};

// Check a value against an XLSForm constraint string such as '. >= 0 and . <= 360'. An inclusive bound is matched
// first and the exclusive form only if there is none, since '<=' also contains '<'. A failing minimum overwrites a
// failing maximum.
export const getConstraintError = (field, value) => {
  let error;
  if (!field.constraint) return error;

  const maxInclusive = field.constraint.match(/<=\s(-?\d*)/i);
  const maxExclusive = maxInclusive ? null : field.constraint.match(/<\s(-?\d*)/i);
  if (maxInclusive || maxExclusive) {
    const max = parseFloat((maxInclusive || maxExclusive)[1]);
    const isWithinMax = maxInclusive ? value <= max : value < max;
    if (!isEmpty(max) && !isWithinMax) error = field.constraint_message || 'Value over max of ' + max;
  }

  const minimum = getConstraintMinimum(field.constraint);
  if (minimum) {
    const isWithinMin = minimum.isInclusive ? value >= minimum.min : value > minimum.min;
    if (!isEmpty(minimum.min) && !isWithinMin) {
      error = field.constraint_message || 'Value below min of ' + minimum.min;
    }
  }

  return error;
};

// A form's errors as lines naming each field by its label, the way the save alerts and the unsaved changes prompt
// list them. A field outside the survey is named from the form's own fieldLabels (see FormikWrapper), and one from
// another tab of the same record by its own form's label in the category. A subkey'd field is keyed by its path,
// e.g. associated_orientation[0].plunge, and is labeled by both halves.
export const getErrorMessages = (form) => {
  const [category, name] = form.status?.formName || [];
  const getFieldLabel = key => form.status?.fieldLabels?.[key] || LABEL_DICTIONARY[category]?.[name]?.[key]
    || getLabel(key, [category]);
  return Object.entries(form.errors || {}).map(([key, value]) => {
    if (!key.includes('[0].')) return getFieldLabel(key) + ': ' + value;
    const [subkey, fieldName] = key.split('[0].');
    return getFieldLabel(subkey) + ' ' + getFieldLabel(fieldName) + ': ' + value;
  });
};

// Get the fields relevant to a given group, including the group field itself
export const getGroupFields = (survey, groupKey) => {
  let inGroup = false;
  return survey.reduce((acc, f) => {
    if (f.name === groupKey) inGroup = true;
    if (inGroup && f.type !== 'end_group') return [...acc, f];
    else if (f.type === 'end_group') inGroup = false;
    return acc;
  }, []);
};

// Get a label for a given key with the option of giving a form category, form name and field name
export const getLabel = (key, [category, name] = [], fieldName) => {
  if (key) {
    let dictionary = {};
    if (category && name) dictionary = LABEL_DICTIONARY[category][name];
    else if (category) {
      dictionary = Object.values(LABEL_DICTIONARY[category]).reduce((acc, form) => ({...acc, ...form}), {});
    }
    if (dictionary && dictionary[key.toString()]) return dictionary[key.toString()];
    else if (fieldName?.includes('date') && isIsoDateString(key)) return moment(key).format('MM/DD/YYYY');
    else if (fieldName?.includes('time') && isIsoDateString(key)) return moment(key).format('h:mm:ss a');
    else return key.toString().replace(/_/g, ' ');
  }
  else return 'Unknown';
};

// Get a labels as string for given keys with the option of giving a form category, form name and field name
export const getLabels = (keys, [category, name], fieldName) => {
  if (!Array.isArray(keys)) keys = [keys];
  return keys.map(val => getLabel(val, [category, name], fieldName)).join(', ');
};

// Compile an XLSForm logic string into a function of the form's values, reusing the compiled one if it has been
// seen before. Validating a form asks whether each field is relevant twice, so without this a single save of a
// large survey compiles the same few hundred strings over and over.
export const getLogicFunction = (logic) => {
  let evaluate = compiledLogic.get(logic);
  if (!evaluate) {
    // eslint-disable-next-line no-new-func -- required for dynamic evaluation of XLSForm logic strings
    evaluate = new Function('values', 'return ' + convertXLSFormLogicToJS(logic));
    compiledLogic.set(logic, evaluate);
  }
  return evaluate;
};

// Get the fields relevant to a given field, meaning the field itself and any fields related by skip-logic
export const getRelevantFields = (survey, key) => {
  let relevantKeys = [key];
  return survey.reduce((acc, f) => {
    if (relevantKeys.includes(f.name) || !isEmpty(relevantKeys.filter(k => f.relevant?.includes('${' + k + '}')))) {
      relevantKeys = [...relevantKeys, f.name];
      return [...acc, f];
    }
    else return acc;
  }, []);
};

// The surveys of a tabbed record's other tabs - the part of the record the tab named here edits without showing
export const getSiblingSurvey = ([category, name], subpageKeys) => subpageKeys.filter(k => k !== name)
  .flatMap(k => getSurvey([category, k]));

// The survey of the form named [category, name]
export const getSurvey = ([category, name]) => forms.default[category]?.[name]?.survey || [];

export const hasErrors = formCurrent => !isEmpty(formCurrent.errors);

// Whether a field's survey leaves room for a negative value. Only a constraint can rule one out, by setting a
// minimum of 0 or more; a field with no constraint has to be assumed to take them. Written as !(min >= 0) rather
// than min < 0 so that a minimum which did not parse falls the same permissive way.
export const isNegativeAllowed = (field) => {
  const minimum = field.constraint && getConstraintMinimum(field.constraint);
  return !minimum || !(minimum.min >= 0);
};

// Determine if the field should be shown or not by looking at the relevant key-value pair
export const isRelevant = (field, values) => {
  if (isEmpty(field.relevant)) return true;
  return getLogicFunction(field.relevant)(values);
};

export const isRequired = (field, values) => {
  if (field.required === 'true' || field.required === true) return true;
  else if (field.required === 'false' || field.required === false || isEmpty(field.required)) return false;
  else return getLogicFunction(field.required)(values);
};

// Check the values against a form's survey, returning both the errors found and the values to save: strings
// trimmed, numbers converted from the text they were typed as, and the fields left empty or made irrelevant by a
// choice dropped. Nothing is written back into the values given, so a form can be validated while it is being
// typed in without half-typed text being rewritten under the cursor - a decimal entered as '0.' would otherwise
// become 0 before the digits after the point could be typed.
// A survey given in place of a formName checks fields the form on screen does not show, which is how a tabbed
// form checks the other tabs of the record it is one tab of.
export const validateForm = ({formName, survey, values}) => {
  const errors = {};
  const cleanedValues = {...values};

  (survey || getSurvey(formName)).forEach((fieldModel) => {
    const key = fieldModel.name;
    if (cleanedValues[key] && typeof cleanedValues[key] === 'string') cleanedValues[key] = cleanedValues[key].trim();
    if (isEmpty(cleanedValues[key]) || !isRelevant(fieldModel, cleanedValues)) delete cleanedValues[key];
    if (isEmpty(cleanedValues[key]) && isRelevant(fieldModel, cleanedValues) && isRequired(fieldModel, cleanedValues)) {
      errors[key] = 'Required';
    }
    // Checked with isEmpty rather than truthiness so a value of 0 still has its constraints applied
    else if (!isEmpty(cleanedValues[key])) {
      if (fieldModel.type === 'integer') {
        cleanedValues[key] = isNaN(parseInt(cleanedValues[key], 10)) ? undefined : parseInt(cleanedValues[key], 10);
      }
      else if (fieldModel.type === 'decimal') {
        cleanedValues[key] = isNaN(parseFloat(cleanedValues[key])) ? undefined : parseFloat(cleanedValues[key]);
      }
      // A date range in the wrong order is one mistake across two fields, so mark both rather than only the
      // one the survey happens to define it on - whichever of them was just edited has to be able to say so.
      // Compared by calendar day, not raw timestamp: the fields are picked and shown as dates (MM/DD/YYYY) but
      // stored with the time-of-day they were set, so an equal start and end day would otherwise fail on the clock.
      if (key === 'end_date' && !isEmpty(cleanedValues.start_date)
        && moment(cleanedValues.start_date).isAfter(moment(cleanedValues.end_date), 'day')) {
        errors.start_date = fieldModel.constraint_message;
        errors[key] = fieldModel.constraint_message;
      }
      const constraintError = getConstraintError(fieldModel, cleanedValues[key]);
      if (constraintError) errors[key] = constraintError;
    }
  });
  return {errors: errors, values: cleanedValues};
};

/* Labels For Any Form */

// For a field or value whose form is known only by its name, or not at all, such as one in a sync conflict

// The field and choice labels of each form by the form's name, and every form's in one for a name whose form is not
// known. Where two forms share a name or label one alike, the first goes, as measurement_bulk's forms repeat
// measurement's.
const FORM_LABELS_BY_NAME = Object.assign({}, ...Object.values(LABEL_DICTIONARY).reverse());
const ALL_FORM_LABELS = Object.assign({}, ...Object.values(FORM_LABELS_BY_NAME).reverse());

// The labels of the choices of each pick list field in a form: field name → choice name → label
const getChoiceLabelsOfForm = ({choices = [], survey = []}) => Object.fromEntries(survey
  .filter(field => field.type?.startsWith('select_'))
  .map(field => [field.name,
    Object.fromEntries(getChoicesByKey(survey, choices, field.name).map(choice => [choice.name, choice.label]))]));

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

// The label of a value picked in the field named fieldName (fault is labeled fault, shear_zone shear zone), from the
// form named formName where it is known and picks it there, else from any form where that field is a pick list with
// that choice. Undefined for a value of a field no form picks from, which holds typed text however it reads.
export const getChoiceLabel = (fieldName, value, formName) => (
  getOwnEntry(getOwnEntry(getOwnEntry(CHOICE_LABELS_BY_FORM, formName), fieldName), String(value))
  ?? getOwnEntry(getOwnEntry(ALL_CHOICE_LABELS, fieldName), String(value)));

// The label of a field name from the form named formName where it is known (a measurement's type, planar_orientation,
// is its form's name) and labels it, else from any form. Undefined where no form labels it. Forms label some names
// differently: feature_type is Planar or Linear Feature Type by the form.
export const getFormLabel = (name, formName) => (
  getOwnEntry(getOwnEntry(FORM_LABELS_BY_NAME, formName), name) ?? getOwnEntry(ALL_FORM_LABELS, name));
