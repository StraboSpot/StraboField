import {FILTER_READINGS} from '../../../shared/ui/query/listQuery.constants';
import {
  LOCATION_FILTER_DEFINITIONS,
  LOCATION_FILTERS,
  SPOT_SORTS,
} from '../../spots/query/spotQuery.constants';
import {PICKER_KEYS} from '../../spots/spots.constants';

export const SAMPLE_FILTERS = {
  IS_ON_MY_SESAR: 'IS_ON_MY_SESAR',
  SAMPLE_IGSN: 'SAMPLE_IGSN',
};

export const SAMPLE_FILTER_DEFINITIONS = {
  [SAMPLE_FILTERS.IS_ON_MY_SESAR]: {label: 'On MySESAR'},
  [SAMPLE_FILTERS.SAMPLE_IGSN]: {label: 'IGSN', reading: FILTER_READINGS.WITH, singular: 'an IGSN'},
};

export const SAMPLE_DATA_FILTERS = [SAMPLE_FILTERS.SAMPLE_IGSN, SAMPLE_FILTERS.IS_ON_MY_SESAR];

export const SAMPLES_QUERY = {
  ...SPOT_SORTS,
  filterDefinitions: {...LOCATION_FILTER_DEFINITIONS, ...SAMPLE_FILTER_DEFINITIONS},
  filterGroups: [{filters: LOCATION_FILTERS}, {filters: SAMPLE_DATA_FILTERS, header: 'Sample Data'}],
  filterTitle: 'Sample Filters',
  pageKey: PICKER_KEYS.SAMPLES,
};
