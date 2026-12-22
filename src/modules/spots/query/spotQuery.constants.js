import {
  FILTER_READINGS,
  MAP_EXTENT_FILTER,
  MAP_EXTENT_FILTER_DEFINITION,
} from '../../../shared/ui/query/listQuery.constants';
import {PICKER_KEYS} from '../spots.constants';

export const SORT_ORDER = {
  ALPHABETICAL: 'Alphabetical',
  DATE_CREATED: 'Date Created',
  DATE_LAST_MODIFIED: 'Date Last Modified',
  RECENTLY_VIEWED: 'Recently Viewed',
};

export const SPOT_FILTERS = {
  MAPPED_ON_GEOGRAPHIC_MAP: 'MAPPED_ON_GEOGRAPHIC_MAP',
  MAPPED_ON_IMAGE_BASEMAP: 'MAPPED_ON_IMAGE_BASEMAP',
  MAPPED_ON_STRAT_SECTION: 'MAPPED_ON_STRAT_SECTION',
  MAP_EXTENT: MAP_EXTENT_FILTER,
  MEASUREMENTS: 'MEASUREMENTS',
  NOT_MAPPED: 'NOT_MAPPED',
  NOTES: 'NOTES',
  QAQC: 'QAQC',
  RECENT_VIEWS: 'RECENT_VIEWS',
  STRAT_SECTIONS: 'STRAT_SECTIONS',
};

export const SPOT_FILTER_DEFINITIONS = {
  [SPOT_FILTERS.MAPPED_ON_GEOGRAPHIC_MAP]: {label: 'On the Geographic Map'},
  [SPOT_FILTERS.MAPPED_ON_IMAGE_BASEMAP]: {label: 'On Image Basemaps'},
  [SPOT_FILTERS.MAPPED_ON_STRAT_SECTION]: {label: 'On Strat Sections'},
  [SPOT_FILTERS.MAP_EXTENT]: MAP_EXTENT_FILTER_DEFINITION,
  [SPOT_FILTERS.MEASUREMENTS]: {label: 'Measurements', reading: FILTER_READINGS.WITH},
  [SPOT_FILTERS.NOT_MAPPED]: {label: 'Not Mapped'},
  [SPOT_FILTERS.NOTES]: {label: 'Notes', reading: FILTER_READINGS.WITH},
  [SPOT_FILTERS.QAQC]: {isTestingOnly: true, label: 'QA/QC', reading: FILTER_READINGS.WITH},
  [SPOT_FILTERS.RECENT_VIEWS]: {label: 'In Recent Views'},
  [SPOT_FILTERS.STRAT_SECTIONS]: {label: 'Strat Sections', reading: FILTER_READINGS.WITH},
};

// Where the Spots are, offered first on each page that lists Spots or what they hold
export const LOCATION_FILTERS = [SPOT_FILTERS.RECENT_VIEWS, SPOT_FILTERS.MAP_EXTENT];

export const LOCATION_FILTER_DEFINITIONS = {
  [SPOT_FILTERS.MAP_EXTENT]: SPOT_FILTER_DEFINITIONS[SPOT_FILTERS.MAP_EXTENT],
  [SPOT_FILTERS.RECENT_VIEWS]: SPOT_FILTER_DEFINITIONS[SPOT_FILTERS.RECENT_VIEWS],
};

// How every page that lists Spots or what they hold can be sorted
export const SPOT_SORTS = {
  defaultSort: SORT_ORDER.DATE_CREATED,
  sortOptions: Object.values(SORT_ORDER),
};

// A Spot is mapped in only one place, so these combine as a union
export const MAP_FILTERS = [
  SPOT_FILTERS.MAPPED_ON_GEOGRAPHIC_MAP,
  SPOT_FILTERS.MAPPED_ON_IMAGE_BASEMAP,
  SPOT_FILTERS.MAPPED_ON_STRAT_SECTION,
  SPOT_FILTERS.NOT_MAPPED,
];

export const SPOT_DATA_FILTERS = [
  SPOT_FILTERS.MEASUREMENTS,
  SPOT_FILTERS.NOTES,
  SPOT_FILTERS.QAQC,
  SPOT_FILTERS.STRAT_SECTIONS,
];

export const SPOTS_QUERY = {
  ...SPOT_SORTS,
  filterDefinitions: SPOT_FILTER_DEFINITIONS,
  filterGroups: [
    {filters: LOCATION_FILTERS},
    {filters: MAP_FILTERS, header: 'Map'},
    {filters: SPOT_DATA_FILTERS, header: 'Spot Data'},
  ],
  filterTitle: 'Spot Filters',
  pageKey: PICKER_KEYS.SPOTS,
};
