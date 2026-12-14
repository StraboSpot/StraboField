import {useMemo} from 'react';

import {useSelector} from 'react-redux';

import {SORT_ORDER, SPOT_FILTERS} from './spotQuery.constants';
import {isEmpty} from '../../../shared/helpers';
import {getActivePredicates} from '../../../shared/ui/query/listQuery.helpers';
import {isOnGeoMap, isOnImageBasemap, isOnStratSection} from '../../maps/maps.helpers';
import {sortSpotsAlphabetically, sortSpotsByDateCreated, sortSpotsByDateLastModified} from '../spots.helpers';
import useSpots from '../useSpots';

const MAP_PREDICATES = {
  [SPOT_FILTERS.MAPPED_ON_GEOGRAPHIC_MAP]: s => !isEmpty(s.geometry) && isOnGeoMap(s),
  [SPOT_FILTERS.MAPPED_ON_IMAGE_BASEMAP]: s => !isEmpty(isOnImageBasemap(s)),
  [SPOT_FILTERS.MAPPED_ON_STRAT_SECTION]: s => !isEmpty(isOnStratSection(s)),
  [SPOT_FILTERS.NOT_MAPPED]: s => isEmpty(s.geometry),
};
const SPOT_DATA_PREDICATES = {
  [SPOT_FILTERS.MEASUREMENTS]: s => !isEmpty(s.properties?.orientation_data),
  [SPOT_FILTERS.NOTES]: s => !isEmpty(s.properties?.notes),
  [SPOT_FILTERS.STRAT_SECTIONS]: s => !isEmpty(s.properties?.sed?.strat_section),
  [SPOT_FILTERS.QAQC]: s => !isEmpty(s.properties?.qaqc),
};

// The Spots page searches the Spots' names
const getSpotsWithNameMatching = (spotsToNarrow, {search}) => {
  if (isEmpty(search)) return spotsToNarrow;
  return spotsToNarrow.filter(spot => spot.properties?.name?.toLowerCase().includes(search.toLowerCase()));
};

// The Spots a list shows for its query (see useListQuery): narrowed by the Spot filters, sorted, then narrowed by
// narrowSpots, which applies the search and any filters of the page's own - the Images page keeps each Spot's images
// that match, the Samples page its samples - keeping the order it is given. narrowSpots is given (spots, query, the
// Spots in the store), and must be defined outside the page's render, or the list is recomputed on every render.
const useSpotsListed = (spotsToQuery, query, narrowSpots = getSpotsWithNameMatching) => {
  /* Data Hooks */

  const recentViews = useSelector(state => state.spot.recentViews);
  const spots = useSelector(state => state.spot.spots);
  const spotsInMapExtentIds = useSelector(state => state.map.spotsInMapExtentIds);

  const {getRecentSpots, getSpotsInMapExtent, sortSpotsByRecentlyViewed} = useSpots();

  /* Derived Variables */

  const {activeFilters, isReverseSort, sortOrder} = query;
  // The pages build their Spots afresh on every render, so the list is recomputed when which Spots they are changes,
  // rather than on every new array. What each Spot holds comes from the store.
  const spotIdsKey = spotsToQuery.map(spot => spot.properties.id).join();
  // The recent views and the map extent matter only while their filter or sort is in use, so a Spot being opened or
  // the map being moved leaves the other lists alone
  const extentIdsFilteredBy = activeFilters.includes(SPOT_FILTERS.MAP_EXTENT) ? spotsInMapExtentIds : null;
  const recentViewsFilteredBy = activeFilters.includes(SPOT_FILTERS.RECENT_VIEWS) ? recentViews : null;
  const recentViewsSortedBy = sortOrder === SORT_ORDER.RECENTLY_VIEWED ? recentViews : null;

  /* Logic Helpers */

  // A Spot's id and the ids of its samples, as strings
  const getIdsWithSampleIds = spotsToList => new Set(spotsToList.filter(Boolean).flatMap(
    s => [s.properties.id, ...(s.properties.samples || []).map(sample => sample.id)]).map(String));

  // Each active filter narrows the set further, so the result is the intersection of them all, except the Map filters,
  // which combine as a union.
  const getSpotsFiltered = () => {
    let spotsFiltered = spotsToQuery;
    // Sample Spots aren't drawn on the map, so a Sample is in the extent when its parent is, and it counts as viewed
    // when its parent was as well as when it was opened itself
    if (extentIdsFilteredBy) {
      const extentIds = getIdsWithSampleIds(getSpotsInMapExtent());
      spotsFiltered = spotsFiltered.filter(s => extentIds.has(s.properties.id.toString()));
    }
    if (recentViewsFilteredBy) {
      const recentIds = getIdsWithSampleIds(getRecentSpots());
      spotsFiltered = spotsFiltered.filter(s => recentIds.has(s.properties.id.toString()));
    }
    const mapPredicates = getActivePredicates(MAP_PREDICATES, activeFilters);
    if (!isEmpty(mapPredicates)) {
      spotsFiltered = spotsFiltered.filter(s => mapPredicates.some(predicate => predicate(s)));
    }
    const dataPredicates = getActivePredicates(SPOT_DATA_PREDICATES, activeFilters);
    if (!isEmpty(dataPredicates)) {
      spotsFiltered = spotsFiltered.filter(s => dataPredicates.every(predicate => predicate(s)));
    }
    return spotsFiltered;
  };

  const getSpotsSorted = (spotsToSort) => {
    const sorts = {
      [SORT_ORDER.ALPHABETICAL]: sortSpotsAlphabetically,
      [SORT_ORDER.DATE_CREATED]: sortSpotsByDateCreated,
      [SORT_ORDER.DATE_LAST_MODIFIED]: sortSpotsByDateLastModified,
      [SORT_ORDER.RECENTLY_VIEWED]: sortSpotsByRecentlyViewed,
    };
    const spotsSorted = sorts[sortOrder]([...spotsToSort]);
    return isReverseSort ? spotsSorted.reverse() : spotsSorted;
  };

  // Filtered and sorted apart from the search, so typing in the search runs neither again
  const spotsFiltered = useMemo(
    getSpotsFiltered,
    [activeFilters, extentIdsFilteredBy, recentViewsFilteredBy, spotIdsKey, spots],
  );
  const spotsSorted = useMemo(
    () => getSpotsSorted(spotsFiltered),
    [isReverseSort, recentViewsSortedBy, sortOrder, spotsFiltered],
  );
  return useMemo(() => narrowSpots(spotsSorted, query, spots), [narrowSpots, query, spots, spotsSorted]);
};

export default useSpotsListed;
