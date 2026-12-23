import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {CUSTOM_MAP_SOURCES} from './customMaps.constants';
import useCustomMap from './useCustomMap';
import connectionsReducer from '../../connections/connections.slice';
import mainMenuPanelReducer from '../../main-menu-panel/mainMenuPanel.slice';
import projectReducer, {addedProjectFromServer} from '../../project/projects.slice';
import {DEFAULT_BASEMAP_ID} from '../maps.constants';
import mapReducer from '../maps.slice';
import offlineMapReducer from '../offline-maps/offlineMaps.slice';
import useMap from '../useMap';

const mockGetBbox = jest.fn();
const mockTestCustomMapUrl = jest.fn();

jest.mock('../../../services/network/useServerRequests', () => () => ({testCustomMapUrl: mockTestCustomMapUrl}));
jest.mock('../offline-maps/useMapsOffline', () => () => ({}));
jest.mock('../useMapThumbnail', () => () => ({deleteThumbnail: async () => undefined}));
jest.mock('../useMapURL', () => () => ({buildStyleURL: () => ({}), buildTileURL: () => ''}));
jest.mock('../view/useMapCoords', () => () => ({getMyMapsBboxCoords: mockGetBbox}));

const makeMap = id => ({id: id, source: CUSTOM_MAP_SOURCES.STRABO_MY_MAPS, title: id});
const shownMap = makeMap('shown');
const lastMap = makeMap('last');
// In the project but not among the maps shown, as one not found on a custom endpoint is
const notShownMap = makeMap('not-shown');

const renderHook = () => {
  const store = configureStore({
    preloadedState: {
      map: {...mapReducer(undefined, {type: 'init'}), customMaps: {last: lastMap, shown: shownMap}},
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        project: {id: 1, other_maps: [shownMap, notShownMap, lastMap]},
      },
    },
    reducer: combineReducers({
      connections: connectionsReducer,
      mainMenu: mainMenuPanelReducer,
      map: mapReducer,
      offlineMap: offlineMapReducer,
      project: projectReducer,
    }),
  });
  let hookApi;
  const Probe = () => {
    hookApi = {...useMap(), ...useCustomMap()};
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
  });
  return {getHook: () => hookApi, getOtherMaps: () => store.getState().project.project.other_maps, store};
};

beforeEach(() => {
  mockGetBbox.mockReset();
  mockTestCustomMapUrl.mockReset();
});

// Shown under its short id, whichever the project holds
it('deletes a Mapbox style the project holds by its full URL', async () => {
  const {getHook, getOtherMaps, store} = renderHook();
  const style = {id: 'mapbox://styles/me/abc', source: CUSTOM_MAP_SOURCES.MAPBOX_STYLES, title: 'Style'};
  store.dispatch(addedProjectFromServer({id: 1, other_maps: [style, lastMap]}));
  await ReactTestRenderer.act(async () => getHook().deleteMap('me/abc'));
  expect(getOtherMaps()).toEqual([lastMap]);
});

it('keeps the project\'s other maps, in their order, when one is edited', async () => {
  const {getHook, getOtherMaps} = renderHook();
  await ReactTestRenderer.act(async () => getHook().updateMap({id: 'shown', title: 'Renamed'}));
  expect(getOtherMaps()).toEqual([{...shownMap, title: 'Renamed'}, notShownMap, lastMap]);
});

it('keeps the project\'s other maps when the extent of one is stored', async () => {
  mockGetBbox.mockResolvedValue('1,2,3,4');
  const {getHook, getOtherMaps} = renderHook();
  await ReactTestRenderer.act(async () => getHook().storeMissingCustomMapBbox(shownMap));
  expect(getOtherMaps()).toEqual([{...shownMap, bbox: '1,2,3,4'}, notShownMap, lastMap]);
});

it('keeps a map a sync brings in while a new one is being checked', async () => {
  const {getHook, getOtherMaps, store} = renderHook();
  const syncedMap = makeMap('synced');
  mockTestCustomMapUrl.mockImplementation(async () => {
    store.dispatch(addedProjectFromServer(
      {...store.getState().project.project, other_maps: [...getOtherMaps(), syncedMap]}));
    return true;
  });
  await ReactTestRenderer.act(async () => getHook().saveCustomMap(makeMap('new')));
  expect(getOtherMaps().map(map => map.id)).toEqual(['shown', 'not-shown', 'last', 'synced', 'new']);
});

// As when a sync takes away the map on screen, deleted on another device
it('shows the default basemap in place of a map no longer in the project', async () => {
  const {getHook, store} = renderHook();
  await ReactTestRenderer.act(async () => getHook().setBasemap('deleted-elsewhere'));
  expect(store.getState().map.currentBasemap?.id).toBe(DEFAULT_BASEMAP_ID);
});
