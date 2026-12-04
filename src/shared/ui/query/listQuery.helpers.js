import {FILTER_READINGS} from './listQuery.constants';

// The tests of the filters that are active, from predicates keyed by filter
export const getActivePredicates = (predicates, activeFilters) => Object.entries(predicates)
  .filter(([filter]) => activeFilters.includes(filter)).map(([, predicate]) => predicate);

// A list header's phrase for its filters, preposition included: empty with no filter (the header falls back to its
// default wording), a count once more than one is active, else the single filter as its definition reads it. A filter
// read "with" or "that is" narrows to the matching items, so it reads in the singular when only one is listed.
export const getScopeText = (activeFilters, filterDefinitions, listedCount = 0) => {
  if (activeFilters.length > 1) return `in ${activeFilters.length} filters`;
  if (activeFilters.length === 0) return '';
  const {label, reading, singular} = filterDefinitions[activeFilters[0]];
  if (reading === FILTER_READINGS.THAT_IS) return listedCount === 1 ? `that is ${singular}` : `that are ${label}`;
  if (reading === FILTER_READINGS.WITH) return singular && listedCount === 1 ? `with ${singular}` : `with ${label}`;
  return label.charAt(0).toLowerCase() + label.slice(1);
};
