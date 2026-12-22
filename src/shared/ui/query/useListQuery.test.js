import React from 'react';

import {act, create} from 'react-test-renderer';

import {FILTER_READINGS} from './listQuery.constants';
import useListQuery from './useListQuery';

const mockDispatch = jest.fn();
let mockState;

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: selector => selector(mockState),
}));

const config = {
  defaultSort: 'Newest',
  filterDefinitions: {
    NOTES: {label: 'Notes', reading: FILTER_READINGS.WITH},
    QAQC: {isTestingOnly: true, label: 'QA/QC', reading: FILTER_READINGS.WITH},
  },
  filterGroups: [{filters: ['NOTES', 'QAQC']}],
  filterTitle: 'Filters',
  pageKey: 'page',
  sortOptions: ['Newest', 'Oldest'],
};

const getHook = ({isTestingMode = false, pageFilter, pageSort} = {}) => {
  mockState = {
    mainMenu: {listFilters: {page: pageFilter}, listSorts: {page: pageSort}},
    project: {isTestingMode},
  };
  let hookApi;
  const Probe = () => {
    hookApi = useListQuery(config);
    return null;
  };
  act(() => {
    create(<Probe/>);
  });
  return hookApi;
};

// Saved filters and sorts outlive the builds that offered them
describe('a saved filter or sort the page no longer offers', () => {
  it('leaves out a filter the page does not define', () => {
    const {barProps, getScopeText, query} = getHook({pageFilter: ['NOTES', 'REMOVED']});
    expect(query.activeFilters).toEqual(['NOTES']);
    expect(barProps.filterValues).toEqual(['Notes']);
    expect(getScopeText()).toBe('with Notes');
  });

  it('falls back to the default sort', () => {
    expect(getHook({pageSort: {order: 'Removed'}}).query.sortOrder).toBe('Newest');
    expect(getHook({pageSort: {order: 'Oldest'}}).query.sortOrder).toBe('Oldest');
  });
});

describe('a testing-only filter', () => {
  it('is neither offered nor applied outside testing mode', () => {
    const {barProps, getScopeText, query} = getHook({pageFilter: ['QAQC']});
    expect(barProps.filterOptions).toEqual(['Notes']);
    expect(query.activeFilters).toEqual([]);
    expect(getScopeText()).toBe('');
  });

  it('is offered and applied in testing mode', () => {
    const {barProps, query} = getHook({isTestingMode: true, pageFilter: ['QAQC']});
    expect(barProps.filterOptions).toEqual(['Notes', 'QA/QC']);
    expect(query.activeFilters).toEqual(['QAQC']);
  });

  it('is kept when another filter is toggled outside testing mode', () => {
    mockDispatch.mockClear();
    const {barProps} = getHook({pageFilter: ['QAQC']});
    act(() => barProps.onFilterToggle('Notes'));
    expect(mockDispatch.mock.calls[0][0].payload).toEqual({page: 'page', value: ['QAQC', 'NOTES']});
  });
});
