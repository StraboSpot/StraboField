import {IMAGE_DATA_FILTERS, IMAGE_FILTERS, IMAGE_SOURCE_FILTERS} from './imageQuery.constants';
import {isEmpty} from '../../../shared/helpers';
import {getActivePredicates} from '../../../shared/ui/query/listQuery.helpers';

const IMAGE_DATA_PREDICATES = {
  [IMAGE_FILTERS.DESCRIPTION]: image => !isEmpty(image.caption),
  [IMAGE_FILTERS.PHOTO]: image => image.image_type === 'photo',
  [IMAGE_FILTERS.SKETCH]: image => image.image_type === 'sketch',
};

// The Images page's Source filters that are in effect: the ones checked, or every source when none is
const getImageSourcesShown = (activeFilters) => {
  const sourceFilters = activeFilters.filter(filter => IMAGE_SOURCE_FILTERS.includes(filter));
  return isEmpty(sourceFilters) ? IMAGE_SOURCE_FILTERS : sourceFilters;
};

// Whether the Images page's filters let memo images through. Memos aren't in a dataset or on the map, so Recent Views
// and Map Extent leave none, nor does a Source filter other than In Memos.
export const canFiltersShowMemoImages = (activeFilters) => {
  if (activeFilters.some(filter => !IMAGE_DATA_FILTERS.includes(filter) && !IMAGE_SOURCE_FILTERS.includes(filter))) {
    return false;
  }
  return getImageSourcesShown(activeFilters).includes(IMAGE_FILTERS.IN_MEMOS);
};

// Whether the Images page's filters let the images in Spots or Samples through - the ones from the active datasets
export const canFiltersShowSpotImages = (activeFilters) => {
  const sourcesShown = getImageSourcesShown(activeFilters);
  return sourcesShown.includes(IMAGE_FILTERS.IN_SPOTS) || sourcesShown.includes(IMAGE_FILTERS.IN_SAMPLES);
};

// The images that pass every active Image Data filter and whose title holds the search, so a Spot's images and a
// memo's are narrowed alike
export const getImagesMatching = (images, activeFilters, search) => {
  const activePredicates = getActivePredicates(IMAGE_DATA_PREDICATES, activeFilters);
  const searchText = search?.toLowerCase();
  return images?.filter(image => activePredicates.every(predicate => predicate(image))
    && (isEmpty(searchText) || image.title?.toLowerCase().includes(searchText))) || [];
};

// The memos the Images page lists, each with only its images that pass the filters and the search
export const getReportsWithImagesMatching = (reports, {activeFilters, search}) => {
  if (!canFiltersShowMemoImages(activeFilters)) return [];
  return (reports || []).reduce((acc, report) => {
    const images = getImagesMatching(report.images, activeFilters, search);
    if (!isEmpty(images)) acc.push({...report, images});
    return acc;
  }, []);
};

// The Spots and Samples the Images page lists, each with only its images that pass the filters and the search. The
// Source filters keep the Spots and Samples checked; with only In Memos checked, none is left.
export const getSpotsWithImagesMatching = (spotsToNarrow, {activeFilters, search}) => {
  const sourcesShown = getImageSourcesShown(activeFilters);
  const spotsShown = spotsToNarrow.filter(
    s => sourcesShown.includes(s.properties?.isSample ? IMAGE_FILTERS.IN_SAMPLES : IMAGE_FILTERS.IN_SPOTS));
  // With nothing to narrow the images by, each Spot keeps them all, so it needs no copy
  if (isEmpty(search) && !activeFilters.some(filter => IMAGE_DATA_FILTERS.includes(filter))) {
    return spotsShown.filter(spot => !isEmpty(spot.properties.images));
  }
  return spotsShown.reduce((acc, spot) => {
    const images = getImagesMatching(spot.properties.images, activeFilters, search);
    if (!isEmpty(images)) acc.push({...spot, properties: {...spot.properties, images}});
    return acc;
  }, []);
};
