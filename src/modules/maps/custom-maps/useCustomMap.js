import {Platform} from 'react-native';

import {useDispatch, useSelector, useStore} from 'react-redux';

import {CUSTOM_MAP_SOURCES} from './customMaps.constants';
import {canReachMapTiles, findCustomMap, normalizeCustomMapId, saveInOtherMaps} from './customMaps.helpers';
import {STRABO_APIS} from '../../../services/network/urls.constants';
import useServerRequests from '../../../services/network/useServerRequests';
import {isEmpty} from '../../../shared/helpers';
import {SIDE_PANEL_VIEWS} from '../../main-menu-panel/mainMenu.constants';
import {setSidePanelVisible} from '../../main-menu-panel/mainMenuPanel.slice';
import {updatedProject} from '../../project/projects.slice';
import {MAP_PROVIDERS} from '../maps.constants';
import {
  addedCustomMap,
  deletedCustomMap,
  selectedCustomMapToEdit,
  setCurrentBasemap,
  updateCustomMap,
} from '../maps.slice';
import {getOfflineMap} from '../offline-maps/offlineMaps.helpers';
import {clearedOfflineMapPreview, setOfflineMap} from '../offline-maps/offlineMaps.slice';
import useMapsOffline from '../offline-maps/useMapsOffline';
import useMap from '../useMap';
import useMapThumbnail from '../useMapThumbnail';
import useMapURL from '../useMapURL';
import useMapCoords from '../view/useMapCoords';

const isWeb = Platform.OS === 'web';

const useCustomMap = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const currentBasemap = useSelector(state => state.map.currentBasemap);
  const customDatabaseEndpoint = useSelector(state => state.connections.databaseEndpoint);
  const customMaps = useSelector(state => state.map.customMaps);
  const isOnline = useSelector(state => state.connections.isOnline);
  const offlineMaps = useSelector(state => state.offlineMap.offlineMaps);
  const store = useStore();

  const {setBasemap} = useMap();
  const {getMyMapsBboxCoords} = useMapCoords();
  const {renameOfflineMapTiles, setDefaultBasemap, setOfflineMapTiles, stopOfflineMapPreview} = useMapsOffline();
  const {deletePreviousThumbnail, deleteThumbnail} = useMapThumbnail();
  const {buildStyleURL, buildTileURL} = useMapURL();
  const {testCustomMapUrl} = useServerRequests();

  /* Internal Functions */

  const getProviderInfo = (source) => {
    const providerInfo = {...MAP_PROVIDERS[source]};
    // Only My Maps are served by a custom database endpoint; Mapbox styles must keep pointing at api.mapbox.com.
    if (customDatabaseEndpoint.isSelected && source === CUSTOM_MAP_SOURCES.STRABO_MY_MAPS) {
      const serverUrl = customDatabaseEndpoint.endpoint;
      const lastOccur = serverUrl.lastIndexOf('/');
      providerInfo.url = [serverUrl.substring(0, lastOccur) + '/geotiff/tiles/'];
    }
    return providerInfo;
  };

  // Overlay display is stored with the map: in the project for one of its own custom maps, and on the downloaded
  // copy for a map saved to this device under another project, which the project has nowhere to keep.
  const saveDisplaySettings = (map, settings) => {
    const customMap = findCustomMap(customMaps, map);
    if (customMap) updateMap({...settings, id: customMap.id});
    else dispatch(setOfflineMap({...map, ...settings}));
  };

  /* Exported Functions */

  const deleteMap = async (mapId) => {
    console.log('Deleting Custom Map:', mapId);
    // The saved thumbnail is only ever read for a map that is in the list, so it goes with it. Reported and
    // stepped over rather than thrown: a few kilobytes left on the device is not a reason to keep the map.
    if (customMaps[mapId]) {
      await deleteThumbnail(customMaps[mapId]).catch(
        err => console.warn('Error deleting the saved thumbnail for map', mapId, err));
    }
    const {map: {customMaps: latestCustomMaps}, project: {project}} = store.getState();
    const customMapsCopy = {...latestCustomMaps};
    delete customMapsCopy[mapId];
    if (project.other_maps) {
      const filteredCustomMaps = project.other_maps.filter(map => map.id !== mapId);
      dispatch(updatedProject({field: 'other_maps', value: filteredCustomMaps})); // Deletes map from project
    }
    dispatch(deletedCustomMap(customMapsCopy)); // replaces customMaps with updated object
    dispatch(setSidePanelVisible({bool: false}));
  };

  const getCustomMapDetails = (map) => {
    dispatch(selectedCustomMapToEdit(map));
    dispatch(setSidePanelVisible({bool: true, view: SIDE_PANEL_VIEWS.MANAGE_CUSTOM_MAP}));
  };

  // `previousId` is passed when editing an existing map's id — e.g. a shared Mapbox style re-created under the
  // current user's own account, which gets a new id that their token can actually read.
  const saveCustomMap = async (map, previousId) => {
    const mapId = normalizeCustomMapId(map.id, map.source);
    const isIdChanged = !!previousId && previousId !== mapId;
    const providerInfo = getProviderInfo(map.source);
    // A changed id points at a different source map, so drop the stored extent rather than carrying it over — an
    // empty bbox is also what makes getMyMapsBboxCoords go and fetch the new one. Merged onto the stored map so
    // the keys the form does not carry — the overlay display settings — survive being saved under the new id.
    const customMap = {
      ...(customMaps[previousId] || customMaps[mapId]),
      ...map,
      ...providerInfo,
      id: mapId,
      source: map.source,
      ...(isIdChanged && {bbox: ''}),
    };
    const tileUrl = buildTileURL(customMap);
    let testTileUrl = tileUrl.replace(/({z}\/{x}\/{y})/, '0/0/0');
    // Test against customMap.id, not map.id: normalizeCustomMapId trimmed it, and validating a different string
    // than the one being saved would let an id pasted with stray whitespace through.
    if (map.source === CUSTOM_MAP_SOURCES.STRABO_MY_MAPS) {
      if (!isEmpty(customDatabaseEndpoint.endpoint) && customDatabaseEndpoint.isSelected) {
        const customEndpointTest = customDatabaseEndpoint.endpoint.replace('/db', '/strabo_mymaps_check/');
        testTileUrl = customEndpointTest + customMap.id;
      }
      else testTileUrl = STRABO_APIS.MY_MAPS_CHECK + customMap.id;
    }
    console.log('Custom Map:', customMap, 'Test Tile URL:', testTileUrl);

    const testUrlResponse = await testCustomMapUrl(testTileUrl);
    console.log('Custom Map URL Test Response:', testUrlResponse);
    if (testUrlResponse) {
      const bbox = await getMyMapsBboxCoords(customMap);
      const savedCustomMap = bbox ? {...customMap, bbox: bbox} : customMap;
      // The map is the current basemap under whichever id it was saved as, so an id being edited has to match on
      // either one. currentBasemap is null until a map has been shown.
      const isCurrentBasemap = currentBasemap?.id === savedCustomMap.id
        || (isIdChanged && currentBasemap?.id === previousId);
      if (customMap.overlay && isCurrentBasemap) {
        console.log('Setting Basemap to a default basemap...');
        await setDefaultBasemap();
      }
      // Read once the map has been checked, so one a sync brought in meanwhile isn't written away
      const {map: {customMaps: latestCustomMaps}, project: {project}} = store.getState();
      if (project.other_maps) {
        const otherMapsInProject = project.other_maps;
        const otherMapsInProjectFiltered = otherMapsInProject.filter(
          m => m.id !== savedCustomMap.id && m.id !== previousId);
        dispatch(updatedProject(
          {field: 'other_maps', value: [...otherMapsInProjectFiltered, savedCustomMap]}));
      }
      else dispatch(updatedProject({field: 'other_maps', value: [savedCustomMap]}));
      // Drop the old key first — addedCustomMap merges, so it would otherwise leave the map listed under both ids.
      if (isIdChanged) {
        console.log('Custom Map id changed:', previousId, '->', savedCustomMap.id);
        const customMapsCopy = {...latestCustomMaps};
        delete customMapsCopy[previousId];
        dispatch(deletedCustomMap(customMapsCopy));
      }
      dispatch(addedCustomMap(savedCustomMap));
      if (isIdChanged) {
        await renameOfflineMapTiles(previousId, savedCustomMap);
        await deletePreviousThumbnail(previousId, savedCustomMap).catch(
          err => console.warn('Error deleting the saved thumbnail for map', previousId, err));
        // Re-point the basemap directly: setBasemap looks the map up in this render's customMaps, which predates
        // the dispatch above and so would not find the new id. Skipped for an overlay, which just had a default
        // basemap put back in its place.
        if (isCurrentBasemap && !savedCustomMap.overlay) {
          dispatch(setCurrentBasemap({...savedCustomMap, ...buildStyleURL(savedCustomMap)}));
        }
      }
      return savedCustomMap;
    }
    else throw (`${customMap.id} is not a valid ID for this map.  Please check the id and try again.`);
  };

  // A map is shown either as the basemap or as an overlay (`overlay`), and an overlay is drawn over the basemap only
  // while switched on (`isViewable`). The choice is made for a map on screen, and it stays on screen drawn the other
  // way: a basemap becomes an overlay switched on over a default basemap, and an overlay becomes the basemap.
  // `settingsMap` is where the settings are kept, and `map` the one drawn, which offline is the downloaded copy.
  const setCustomMapIsOverlay = async (map, settingsMap, isOverlay) => {
    console.log('Custom Map Overlay:', isOverlay, 'Map Id:', settingsMap.id);
    if (isOverlay) await setDefaultBasemap();
    saveDisplaySettings(settingsMap, {isViewable: isOverlay, overlay: isOverlay});
    if (!isOverlay) await showCustomMapAsBasemap(map);
  };

  const setCustomMapOpacity = (map, opacity) => saveDisplaySettings(map, {opacity: opacity});

  // No overlay is drawn during an offline map preview, so switching one on ends it and puts back the basemap from
  // before it, as Manage Offline Maps does
  const setCustomMapOverlayOn = async (map, isOverlayOn) => {
    console.log('Custom Map Overlay On:', isOverlayOn, 'Map Id:', map.id);
    if (isOverlayOn) await stopOfflineMapPreview();
    saveDisplaySettings(map, {isViewable: isOverlayOn});
  };

  // Draws the map over the basemap if it is an overlay, otherwise as the basemap. Hands back its extent, which
  // setting it as the basemap fetches when it has none yet.
  const showCustomMap = async (map) => {
    if (!map.overlay) return (await showCustomMapAsBasemap(map))?.bbox;
    await setCustomMapOverlayOn(map, true);
    // A map cannot be the basemap and an overlay at once, so if this map is the basemap a default one replaces it
    if (currentBasemap?.id === map.id) await setDefaultBasemap();
    return map.bbox;
  };

  // Ends any offline map preview. Draws the map's live tiles when its source can be reached (a Mapbox style needs
  // the internet even with a LAN database up), and otherwise its download, if it has one. `map` is the project's
  // map or its downloaded copy, which has no url. Returns the basemap set.
  const showCustomMapAsBasemap = async (map) => {
    dispatch(clearedOfflineMapPreview());
    const isLive = isWeb || (!!map.url && canReachMapTiles(map, isOnline));
    const downloadedMap = !isLive && getOfflineMap(offlineMaps, map);
    if (downloadedMap) return setOfflineMapTiles(downloadedMap);
    return setBasemap(map.id);
  };

  const updateMap = (map) => {
    // Merged onto the stored map so a caller holding only part of it leaves the rest in place - the edit form does
    // not carry the overlay display settings, which are switched from the map layers menu.
    const {map: {customMaps: latestCustomMaps}, project: {project}} = store.getState();
    const updatedCustomMap = {...latestCustomMaps[map.id], ...map};
    console.log('Updated Custom Map:', updatedCustomMap);
    dispatch(updateCustomMap(updatedCustomMap));
    dispatch(updatedProject({field: 'other_maps', value: saveInOtherMaps(project.other_maps, updatedCustomMap)}));
  };

  return {
    deleteMap,
    getCustomMapDetails,
    saveCustomMap,
    setCustomMapIsOverlay,
    setCustomMapOpacity,
    setCustomMapOverlayOn,
    showCustomMap,
    showCustomMapAsBasemap,
    updateMap,
  };
};

export default useCustomMap;
