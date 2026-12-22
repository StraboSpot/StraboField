import {FILTER_READINGS} from '../../../shared/ui/query/listQuery.constants';
import {
  LOCATION_FILTER_DEFINITIONS,
  LOCATION_FILTERS,
  SPOT_SORTS,
} from '../../spots/query/spotQuery.constants';
import {PICKER_KEYS} from '../../spots/spots.constants';

export const IMAGE_FILTERS = {
  DESCRIPTION: 'DESCRIPTION',
  IN_MEMOS: 'IN_MEMOS',
  IN_SAMPLES: 'IN_SAMPLES',
  IN_SPOTS: 'IN_SPOTS',
  PHOTO: 'PHOTO',
  SKETCH: 'SKETCH',
};

// An image type is read as what the image is, "that are Photos" / "that is a Photo", rather than "with"
export const IMAGE_FILTER_DEFINITIONS = {
  [IMAGE_FILTERS.DESCRIPTION]: {label: 'Descriptions', reading: FILTER_READINGS.WITH, singular: 'a Description'},
  [IMAGE_FILTERS.IN_MEMOS]: {label: 'In Memos'},
  [IMAGE_FILTERS.IN_SAMPLES]: {label: 'In Samples'},
  [IMAGE_FILTERS.IN_SPOTS]: {label: 'In Spots'},
  [IMAGE_FILTERS.PHOTO]: {label: 'Photos', reading: FILTER_READINGS.THAT_IS, singular: 'a Photo'},
  [IMAGE_FILTERS.SKETCH]: {label: 'Sketches', reading: FILTER_READINGS.THAT_IS, singular: 'a Sketch'},
};

// An image is in only one Spot, Sample or memo, so these combine as a union
export const IMAGE_SOURCE_FILTERS = [IMAGE_FILTERS.IN_SPOTS, IMAGE_FILTERS.IN_SAMPLES, IMAGE_FILTERS.IN_MEMOS];

export const IMAGE_DATA_FILTERS = [IMAGE_FILTERS.DESCRIPTION, IMAGE_FILTERS.PHOTO, IMAGE_FILTERS.SKETCH];

export const IMAGES_QUERY = {
  ...SPOT_SORTS,
  filterDefinitions: {...LOCATION_FILTER_DEFINITIONS, ...IMAGE_FILTER_DEFINITIONS},
  filterGroups: [
    {filters: LOCATION_FILTERS},
    {filters: IMAGE_SOURCE_FILTERS, header: 'Source'},
    {filters: IMAGE_DATA_FILTERS, header: 'Image Data'},
  ],
  filterTitle: 'Image Filters',
  pageKey: PICKER_KEYS.IMAGES,
};
