import {useEffect, useMemo, useState} from 'react';

import {useDispatch, useSelector} from 'react-redux';

import {MAP_EXTENT_FILTER} from './listQuery.constants';
import {getScopeText} from './listQuery.helpers';
import {setListFilters, setListSort} from '../../../modules/main-menu-panel/mainMenuPanel.slice';
import {setIsMapExtentFilterActive} from '../../../modules/maps/maps.slice';

const NO_FILTERS = [];

// The search, filters and sort of a list, the props of the ListQueryBar that sets them, and the list header's phrase
// for the filters, given how many items are listed. The filters and sort are kept in Redux under the list's page, so
// each list's are its own and come back when it is reopened. Filters are offered in groups, each under its header if
// it has one.
const useListQuery = ({defaultSort, filterDefinitions, filterGroups, filterTitle, pageKey, sortOptions}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isTestingMode = useSelector(state => state.project.isTestingMode);
  const pageFilter = useSelector(state => state.mainMenu.listFilters?.[pageKey]);
  const pageSort = useSelector(state => state.mainMenu.listSorts?.[pageKey]);

  /* Local State */

  const [search, setSearch] = useState('');

  /* Derived Variables */

  // Stored as an array of filter keys (empty = all), and kept across builds, so a saved filter the page no longer
  // offers is left out, as is a testing-only one outside testing mode. The bar, the header and the list then agree.
  const activeFilters = useMemo(() => {
    if (!Array.isArray(pageFilter)) return NO_FILTERS;
    return pageFilter.filter(
      filter => filterDefinitions[filter] && (!filterDefinitions[filter].isTestingOnly || isTestingMode));
  }, [filterDefinitions, isTestingMode, pageFilter]);
  const isMapExtentFilterActive = activeFilters.includes(MAP_EXTENT_FILTER);
  const isReverseSort = !!pageSort?.isReverse;
  // A saved order the page no longer offers falls back to its default
  const sortOrder = sortOptions.includes(pageSort?.order) ? pageSort.order : defaultSort;
  const query = useMemo(
    () => ({activeFilters, isReverseSort, search, sortOrder}),
    [activeFilters, isReverseSort, search, sortOrder],
  );

  const filterOptions = filterGroups.flatMap(({filters, header}) => [
    ...header ? [{header}] : [],
    ...filters.filter(filter => !filterDefinitions[filter].isTestingOnly || isTestingMode)
      .map(filter => filterDefinitions[filter].label),
  ]);

  /* Side Effects */

  // Let the map know a map-extent list is being viewed so it auto-recomputes the extent on move.
  useEffect(() => {
    if (isMapExtentFilterActive) {
      dispatch(setIsMapExtentFilterActive(true));
      return () => dispatch(setIsMapExtentFilterActive(false));
    }
  }, [isMapExtentFilterActive]);

  /* Logic Helpers */

  const clearFilter = () => dispatch(setListFilters({page: pageKey, value: []}));

  const setSort = (change) => {
    dispatch(setListSort({page: pageKey, value: {isReverse: isReverseSort, order: sortOrder, ...change}}));
  };

  const toggleFilter = (label) => {
    const filter = Object.keys(filterDefinitions).find(key => filterDefinitions[key].label === label);
    // Toggled against the stored filters, so a testing-only one hidden outside testing mode is kept
    const storedFilters = Array.isArray(pageFilter) ? pageFilter.filter(f => filterDefinitions[f]) : NO_FILTERS;
    const newFilters = storedFilters.includes(filter) ? storedFilters.filter(f => f !== filter)
      : [...storedFilters, filter];
    dispatch(setListFilters({page: pageKey, value: newFilters}));
  };

  return {
    barProps: {
      filterOptions,
      filterTitle,
      filterValues: activeFilters.map(filter => filterDefinitions[filter].label),
      onFilterClear: clearFilter,
      onFilterToggle: toggleFilter,
      onReversePress: () => setSort({isReverse: !isReverseSort}),
      onSearchChange: setSearch,
      onSortSelect: order => setSort({order}),
      searchValue: search,
      sortOptions,
      sortValue: sortOrder,
    },
    getScopeText: listedCount => getScopeText(activeFilters, filterDefinitions, listedCount),
    query,
  };
};

export default useListQuery;
