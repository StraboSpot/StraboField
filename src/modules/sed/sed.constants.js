import sedDiagenesis from '../../assets/forms/sed/diagenesis.json';
import sedFossils from '../../assets/forms/sed/fossils.json';
import sedInterpretationsArchitecture from '../../assets/forms/sed/interpretations-architecture.json';
import sedInterpretationsEnvironment from '../../assets/forms/sed/interpretations-environment.json';
import sedInterpretationsProcess from '../../assets/forms/sed/interpretations-process.json';
import sedInterpretationsSurfaces from '../../assets/forms/sed/interpretations-surfaces.json';
import sedLithologiesComposition from '../../assets/forms/sed/lithologies-composition.json';
import sedLithologiesLithology from '../../assets/forms/sed/lithologies-lithology.json';
import sedLithologiesStratification from '../../assets/forms/sed/lithologies-stratification.json';
import sedLithologiesTexture from '../../assets/forms/sed/lithologies-texture.json';
import sedStructuresBeddingPlane from '../../assets/forms/sed/structures-bedding-plane.json';
import sedStructuresBioturbation from '../../assets/forms/sed/structures-bioturbation.json';
import sedStructuresPedogenic from '../../assets/forms/sed/structures-pedogenic.json';
import sedStructuresPhysical from '../../assets/forms/sed/structures-physical.json';
import {toTitleCase} from '../../shared/helpers';

export const ROCK_SECOND_ORDER_TYPE_FIELDS = [
  'siliciclastic_type',
  'dunham_classification',
  'evaporite_type',
  'organic_coal_lithologies',
  'volcaniclastic_type',
  'phosphorite_type',
];

// The Sedimentary Rocks form's fields (the Lithology tab's), without the label every save fills in
export const SED_ROCK_FIELDS = sedLithologiesLithology.survey
  .filter(field => field.name && field.name !== 'label' && !field.type.includes('group'))
  .map(field => field.name);

// The fields only the Composition, Texture and Stratification tabs show, which the Sedimentary Rocks form leaves out
export const LITHOLOGY_OTHER_TAB_FIELDS = [
  ...sedLithologiesComposition.survey, ...sedLithologiesTexture.survey, ...sedLithologiesStratification.survey,
].filter(field => field.name && !field.type.includes('group') && !SED_ROCK_FIELDS.includes(field.name))
  .map(field => field.name);

// The Composition fields a sed rock's title can use, in tab order, stopping before Notes
const compositionSurvey = sedLithologiesComposition.survey;
export const ROCK_COMPOSITION_TITLE_FIELDS = compositionSurvey
  .slice(0, compositionSurvey.findIndex(field => field.name === 'notes'))
  .filter(field => field.name && !field.type.includes('group'))
  .map(field => field.name);

// The text field shown once 'other' is selected, keyed by the field it is selected in. A select_multiple asks for it
// with selected(${field}, 'other') and a select_one with ${field} = 'other'.
const getOtherTextFields = survey => survey.reduce((acc, field) => {
  const selectFieldName = field.type === 'text' && field.relevant?.match(/\$\{(\w+)\}.*'other'/)?.[1];
  return selectFieldName ? {...acc, [selectFieldName]: field.name} : acc;
}, {});

// Across both tabs a sed rock's title reads from
export const ROCK_OTHER_TEXT_FIELDS = getOtherTextFields([...sedLithologiesLithology.survey, ...compositionSurvey]);

export const FOSSIL_OTHER_TEXT_FIELDS = getOtherTextFields(sedFossils.survey);

// The fields a fossil's title can use, in form order: the Body group's choices, then two of the Trace group's
const fossilsSurvey = sedFossils.survey;
export const FOSSIL_BODY_TITLE_FIELDS = fossilsSurvey
  .slice(fossilsSurvey.findIndex(field => field.label === 'Body'),
    fossilsSurvey.findIndex(field => field.label === 'Trace'))
  .filter(field => field.type.startsWith('select'))
  .map(field => field.name);
export const FOSSIL_TRACE_TITLE_FIELDS = ['diversity', 'descriptive'];

// The Diagenesis form's sections in form order, each with the fields under its heading
const diagenesisSurvey = sedDiagenesis.survey;
export const DIAGENESIS_SECTIONS = diagenesisSurvey
  .map((field, i) => field.type === 'begin_group' && {
    label: field.label,
    fieldNames: diagenesisSurvey
      .slice(i + 1, diagenesisSurvey.findIndex((endField, j) => j > i && endField.type === 'end_group'))
      .map(sectionField => sectionField.name),
  })
  .filter(Boolean);

// Names the overlay form's fields in its error messages, as they aren't in a survey to be named by
export const IMAGE_OVERLAY_FIELD_LABELS = {
  id: 'Image to Use as Overlay',
  image_height: 'Height',
  image_opacity: 'Opacity',
  image_width: 'Width',
};

// An image overlay's width and height are only ever saved together, and each is worked out from the other, so
// they are kept as a pair - width first, so the two are always read the same way round
export const IMAGE_OVERLAY_SIZE_KEYS = ['image_width', 'image_height'];

// The interval characters whose lithologies have to be filled in
export const LITHOLOGY_INTERVAL_CHARACTERS = ['bed', 'bed_mixed_lit', 'interbedded', 'package_succe'];

export const LITHOLOGY_SUBPAGES = {
  LITHOLOGY: 'lithology',
  COMPOSITION: 'composition',
  TEXTURE: 'texture',
  STRATIFICATION: 'stratification',
};

// A feature's subpage tabs in tab order, each named as SubpageTabs names it and with the fields it asks for. Every
// tab shows the same Notes field, so a note is data on none of them.
const getSubpageTabs = subpageForms => subpageForms.map(([subpageKey, form]) => ({
  label: toTitleCase(subpageKey.replace(/_/g, ' ')),
  fieldNames: form.survey
    .filter(field => !field.type.includes('group') && !['label', 'notes'].includes(field.name))
    .map(field => field.name),
}));

export const STRUCTURE_SUBPAGES = {
  BEDDING_PLANE: 'bedding_plane',
  BIOTURBATION: 'bioturbation',
  PEDOGENIC: 'pedogenic',
  PHYSICAL: 'physical',
};

export const STRUCTURE_TABS = getSubpageTabs([
  [STRUCTURE_SUBPAGES.BEDDING_PLANE, sedStructuresBeddingPlane],
  [STRUCTURE_SUBPAGES.BIOTURBATION, sedStructuresBioturbation],
  [STRUCTURE_SUBPAGES.PEDOGENIC, sedStructuresPedogenic],
  [STRUCTURE_SUBPAGES.PHYSICAL, sedStructuresPhysical],
]);

export const INTERPRETATIONS_SUBPAGES = {
  ARCHITECTURE: 'architecture',
  ENVIRONMENT: 'environment',
  PROCESS: 'process',
  SURFACES: 'surfaces',
};

export const INTERPRETATIONS_TABS = getSubpageTabs([
  [INTERPRETATIONS_SUBPAGES.ARCHITECTURE, sedInterpretationsArchitecture],
  [INTERPRETATIONS_SUBPAGES.ENVIRONMENT, sedInterpretationsEnvironment],
  [INTERPRETATIONS_SUBPAGES.PROCESS, sedInterpretationsProcess],
  [INTERPRETATIONS_SUBPAGES.SURFACES, sedInterpretationsSurfaces],
]);

export const INTERVAL_FIELDS = ['character', 'interval_thickness', 'thickness_units'];

export const LITHOLOGIES_FIELDS = [
  'primary_lithology', 'siliciclastic_type', 'mud_silt_grain_size', 'sand_grain_size',
  'congl_grain_size', 'breccia_grain_size', 'dunham_classification', 'relative_resistance_weather',
];

export const BEDDING_FIELDS = [
  'interbed_proportion_change', 'interbed_proportion', 'lithology_at_bottom_contact',
  'lithology_at_top_contact', 'thickness_of_individual_beds', 'avg_thickness', 'max_thickness',
  'min_thickness',
];

export const X_INTERVAL = 10;  // Horizontal spacing between grain sizes/weathering tick marks

export const Y_MULTIPLIER = 20;  // 1 m interval thickness = 20 pixels
