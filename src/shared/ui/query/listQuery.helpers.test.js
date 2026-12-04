import {FILTER_READINGS} from './listQuery.constants';
import {getActivePredicates, getScopeText} from './listQuery.helpers';

describe('getActivePredicates', () => {
  const isNotes = () => 'notes';
  const isPhoto = () => 'photo';
  const predicates = {NOTES: isNotes, PHOTO: isPhoto};

  it('gives the tests of the active filters only', () => {
    expect(getActivePredicates(predicates, ['PHOTO', 'MAP_EXTENT'])).toEqual([isPhoto]);
  });

  it('gives none with no filter active', () => {
    expect(getActivePredicates(predicates, [])).toEqual([]);
  });
});

describe('getScopeText', () => {
  const filterDefinitions = {
    DESCRIPTION: {label: 'Descriptions', reading: FILTER_READINGS.WITH, singular: 'a Description'},
    IMAGE_BASEMAPS: {label: 'On Image Basemaps'},
    NOTES: {label: 'Notes', reading: FILTER_READINGS.WITH},
    SKETCH: {label: 'Sketches', reading: FILTER_READINGS.THAT_IS, singular: 'a Sketch'},
  };

  it('is empty with no filter', () => {
    expect(getScopeText([], filterDefinitions)).toBe('');
  });

  it('counts the filters once more than one is active', () => {
    expect(getScopeText(['NOTES', 'SKETCH'], filterDefinitions)).toBe('in 2 filters');
  });

  it('keeps the preposition a label carries', () => {
    expect(getScopeText(['IMAGE_BASEMAPS'], filterDefinitions)).toBe('on Image Basemaps');
  });

  it('reads a "with" filter in the singular only when one is listed and it has a singular', () => {
    expect(getScopeText(['DESCRIPTION'], filterDefinitions, 1)).toBe('with a Description');
    expect(getScopeText(['DESCRIPTION'], filterDefinitions, 2)).toBe('with Descriptions');
    expect(getScopeText(['NOTES'], filterDefinitions, 1)).toBe('with Notes');
  });

  it('reads a "that is" filter as what the item is', () => {
    expect(getScopeText(['SKETCH'], filterDefinitions, 1)).toBe('that is a Sketch');
    expect(getScopeText(['SKETCH'], filterDefinitions, 3)).toBe('that are Sketches');
  });
});
