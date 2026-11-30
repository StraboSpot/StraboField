import {unzip} from 'react-native-zip-archive';
import {useDispatch, useSelector} from 'react-redux';

import {
  checkIfZipStatusReady, getOfflineMap, getTileFolderName, getTilesBbox, parseTileNames,
} from './offlineMaps.helpers';
import {
  addMapFromDevice,
  clearedMapsFromRedux,
  clearedOfflineMapPreview,
  deletedOfflineMap,
  setOfflineMap,
  startedOfflineMapPreview,
} from './offlineMaps.slice';
import useDevice from '../../../services/device/useDevice';
import {APP_DIRECTORIES} from '../../../services/files/directories.constants';
import {STRABO_APIS} from '../../../services/network/urls.constants';
import useServerRequests from '../../../services/network/useServerRequests';
import {isEmpty, sleep, toError} from '../../../shared/helpers';
import alert from '../../../shared/ui/alert';
import config from '../../../utils/config';
import {addedStatusMessage, removedLastStatusMessage} from '../../home/home.slice';
import {CUSTOM_MAP_SOURCES} from '../custom-maps/customMaps.constants';
import {canReachMapTiles} from '../custom-maps/customMaps.helpers';
import {GLYPHS_URL} from '../glyphs/glyphs.constants';
import {BASEMAPS, DEFAULT_MAPS} from '../maps.constants';
import {setCurrentBasemap} from '../maps.slice';
import useMap from '../useMap';
import useMapURL from '../useMapURL';

let fileCount = 0;
let neededTiles = 0;
let notNeededTiles = 0;
let zipUID;
// The basemap a preview replaced, put back when it stops. Not in redux, since a preview never outlives a launch.
let basemapIdBeforePreview;

const useMapsOffline = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const currentBasemap = useSelector(state => state.map.currentBasemap);
  const customDatabaseEndpoint = useSelector(state => state.connections.databaseEndpoint);
  const customMaps = useSelector(state => state.map.customMaps);
  const isOnline = useSelector(state => state.connections.isOnline);
  const offlineMaps = useSelector(state => state.offlineMap.offlineMaps);
  const previewedOfflineMapId = useSelector(state => state.offlineMap.previewedOfflineMapId);
  const user = useSelector(state => state.user);

  const {
    deleteFromDevice, doesDeviceDirExist, makeDirectory, moveFile, readDirectoryForMapFiles, readDirectoryForMapTiles,
  } = useDevice();
  const {setBasemap} = useMap();
  const {buildStyleURL} = useMapURL();
  const {getTileBaseUrl, getTilesFromHost, zipURLStatus} = useServerRequests();

  /* Derived Variables */

  // The default basemaps' tiles come from the internet, so they go by whether it can be reached. Not by
  // useIsConnectionAvailable, which says whether the selected database can be, and that may be a LAN server.
  const isDefaultBasemapOnline = !!isOnline.isInternetReachable;
  // Whether a default basemap has tiles to draw: always online, and offline only once one has been downloaded
  const canSetDefaultBasemap = isDefaultBasemapOnline || BASEMAPS.some(map => offlineMaps[map.id]?.count > 0);
  const source = currentBasemap && currentBasemap.source;
  const url = 'file://' + APP_DIRECTORIES.TILE_CACHE;

  /* Internal Functions */

  // Returns how many maps were added, recounted and removed
  const adjustTileCount = async (files) => {
    console.log(`Adjusting Tile Count... ${files}`);
    const changes = {added: 0, recounted: 0, removed: 0};
    for (const file of files) {
      if (offlineMaps[file]) {
        const tileCount = await readDirectoryForMapTiles(APP_DIRECTORIES.TILE_CACHE, file);
        if (offlineMaps[file].count !== tileCount.length) {
          const newOfflineMapCount = {...offlineMaps[file], count: tileCount.length};
          dispatch(setOfflineMap(newOfflineMapCount));
          changes.recounted++;
        }
      }
      else {
        // Older Mapbox style downloads are listed under their account/style id rather than their folder. That
        // entry is dropped below, so its name is carried over to this one.
        const legacyMapId = Object.keys(offlineMaps).find(id => id.includes('/') && id.split('/')[1] === file);
        await addMapFromDeviceToRedux(file, offlineMaps[legacyMapId]?.name);
        changes.added++;
      }
    }
    // A map whose folder is gone has no tiles left to show
    for (const mapId of Object.keys(offlineMaps).filter(id => !files.includes(id))) {
      if (mapId === previewedOfflineMapId) await stopOfflineMapPreview();
      dispatch(deletedOfflineMap(mapId));
      changes.removed++;
    }
    return changes;
  };

  const createOfflineMapObject = async (mapId, customMap) => {
    let tileCount = await readDirectoryForMapTiles(APP_DIRECTORIES.TILE_CACHE, mapId);
    tileCount = tileCount.length;

    const customMapData = !isEmpty(customMap) ? customMap[0] : undefined;

    let map = {
      id: mapId,
      name: offlineMaps[mapId]?.name ? offlineMaps[mapId].name : getMapNameFromId(mapId),
      count: tileCount,
      bbox: customMapData?.bbox || '',
      source: !mapId ? source : 'direct from filesystem',
      // Metadata carried so the map can be listed/categorized in the Map Layers menu regardless of the loaded project.
      // Note: `source` above must stay 'direct from filesystem' — buildStyleURL branches on it to build the offline tile path.
      customMapSource: customMapData?.source ?? offlineMaps[mapId]?.customMapSource,
      overlay: customMapData?.overlay ?? offlineMaps[mapId]?.overlay ?? false,
      mapId: zipUID,
      date: new Date().toLocaleString(),
      version: 8,
      sources: {
        'raster-tiles': {
          type: 'raster',
          tiles: ['file://' + APP_DIRECTORIES.TILE_CACHE + mapId + '/tiles/{z}_{x}_{y}.png'],
          tileSize: 256,
        },
      },
      glyphs: GLYPHS_URL,
      layers: [{
        id: mapId,
        type: 'raster',
        source: 'raster-tiles',
        minzoom: 0,
      }],
    };
    console.log('Offline Map Object:', map);
    return map;
  };

  const getMapNameFromId = (mapID) => {
    const mapObj = DEFAULT_MAPS.find(mapType => mapType.id === mapID);
    if (!mapObj) {
      const name = customMaps[mapID]?.title ? customMaps[mapID].title : mapID;
      return name;
    }
    return mapObj.title;
  };

  // Offline, the first default basemap with tiles downloaded to the device, which is Topo if it has them
  const getOfflineDefaultBasemap = () => BASEMAPS.map(map => offlineMaps[map.id]).find(map => map?.count > 0);

  /* Exported Functions */

  const addMapFromDeviceToRedux = async (mapId, name) => {
    const map = {...await createOfflineMapObject(mapId), ...(name && {name: name})};
    const mapSavedObject = Object.assign({}, {[map.id]: map});
    dispatch(addMapFromDevice(mapSavedObject));
  };

  const checkIfTileZipFolderExists = async () => {
    try {
      let folderExists = await doesDeviceDirExist(APP_DIRECTORIES.TILE_ZIP);
      console.log('Folder Exists:', folderExists ? 'YES' : 'NO');
      if (folderExists) {
        //delete
        await deleteFromDevice(APP_DIRECTORIES.TILE_ZIP, zipUID);
      }
      else await makeDirectory(APP_DIRECTORIES.TILE_ZIP);
    }
    catch (err) {
      console.error('Error checking if zip Tile Temp Directory exists', err);
    }
  };

  const checkTileZipFileExistence = async () => {
    try {
      let fileExists = await doesDeviceDirExist(APP_DIRECTORIES.TILE_ZIP + zipUID + '.zip');
      console.log('file Exists:', fileExists ? 'YES' : 'NO');
      if (fileExists) {
        //delete
        await deleteFromDevice(APP_DIRECTORIES.TILE_ZIP, zipUID + '.zip');
      }
    }
    catch (err) {
      console.error('Error checking if zip file exists', err);
    }
  };

  // Polls one at a time, a second apart. A poll that doesn't get through (a dropped connection, the phone asleep) is
  // retried and the status line says so; an error the server reports is not. The time limit is checked after a poll,
  // so an app waking from sleep asks once more before giving up.
  const checkZipStatus = async (zipId) => {
    const deadline = Date.now() + 90000;
    let isWaitingForConnection = false;
    const showStatus = (message) => {
      dispatch(removedLastStatusMessage());
      dispatch(addedStatusMessage(message));
    };
    while (true) {
      let status;
      try {
        status = await zipURLStatus(zipId);
        if (isWaitingForConnection) showStatus('Preparing Data...');
        isWaitingForConnection = false;
      }
      catch (err) {
        console.warn(`Checking the status of zip ${zipId} failed, trying again`, err);
        if (!isWaitingForConnection) showStatus('Waiting for a connection to the map server...');
        isWaitingForConnection = true;
      }
      if (status?.error) throw Error(status.error);
      if (status && checkIfZipStatusReady(status)) return status.status;
      if (Date.now() >= deadline) {
        throw Error(isWaitingForConnection ? 'Could not reach the map server. Check your connection and try again.'
          : 'The map server took too long to prepare the map. Try again, or save a smaller area.');
      }
      await sleep(1000);
    }
  };

  const doUnzip = async () => {
    try {
      dispatch(removedLastStatusMessage());
      dispatch(addedStatusMessage('Preparing to install tiles...'));
      const sourcePath = APP_DIRECTORIES.TILE_ZIP + zipUID + '.zip';
      await unzip(sourcePath, APP_DIRECTORIES.TILE_TEMP);
      console.log('unzip completed');
      console.log('move done.');
      await deleteFromDevice(APP_DIRECTORIES.TILE_ZIP, zipUID + '.zip');
      console.log('Zip', zipUID, 'has been deleted.');
    }
    catch (err) {
      console.error('Unzip Error:', err);
    }
  };

  // Start getting the tiles to download by creating a zip url. `map` is whichever map is being saved - the
  // basemap, or an overlay the user picked out of the ones currently drawn over it.
  const getMapTiles = async (extentString, downloadZoom, map = currentBasemap) => {
    try {
      let layer, id, username;
      let startZipURL = 'unset';
      const layerSource = map.source;
      const tilehost = STRABO_APIS.TILE_HOST;
      const endpointTilehost = customDatabaseEndpoint.isSelected ? getTileBaseUrl() : tilehost;

      if (layerSource === CUSTOM_MAP_SOURCES.MAP_WARPER || layerSource === CUSTOM_MAP_SOURCES.MAPBOX_STYLES
        || layerSource === CUSTOM_MAP_SOURCES.STRABO_MY_MAPS) {
        //configure advanced URL for custom map types here.
        //first, figure out what kind of map we are downloading...

        // The project's copy carries the provider fields, but a map being saved is not always one the project
        // holds, so fall back to the map itself rather than indexing customMaps and trusting the result.
        const downloadMap = customMaps[map.id] || map;

        console.log('DownloadMap: ', downloadMap);

        if (downloadMap.source === CUSTOM_MAP_SOURCES.MAPBOX_STYLES_LEGACY
          || downloadMap.source === CUSTOM_MAP_SOURCES.MAPBOX_STYLES) {
          layer = 'mapboxstyles';
          const parts = downloadMap.id.split('/');
          username = parts[0];
          id = parts[1];
          const accessToken = user.mapboxToken && !isEmpty(user.mapboxToken) ? user.mapboxToken
            : config.get('mapbox_access_token');
          startZipURL = tilehost + '/asynczip?layer=' + layer + '&extent=' + extentString + '&zoom=' + downloadZoom
            + '&username=' + username + '&id=' + id + '&access_token=' + accessToken;
        }
        else if (downloadMap.source === CUSTOM_MAP_SOURCES.STRABO_MY_MAPS) {
          layer = 'strabomymaps';
          id = downloadMap.id;

          startZipURL = endpointTilehost + '/asynczip?layer=' + layer + '&extent=' + extentString + '&zoom=' + downloadZoom + '&id=' + id;
        }
      }
      else {
        layer = map.id;
        startZipURL = endpointTilehost + '/asynczip?layer=' + layer + '&extent=' + extentString + '&zoom=' + downloadZoom;
      }

      console.log('startZipURL: ', startZipURL);
      return startZipURL;
    }
    catch (err) {
      console.error('Error Getting Map Tiles.', err);
      throw toError(err);
    }
  };

  // The extent the downloaded tiles actually cover, so a preview can frame what was downloaded rather than
  // sit at a fixed zoom over the middle of it
  const getMapTilesBbox = async (mapId) => {
    if (!APP_DIRECTORIES.ROOT_PATH) return;
    const entries = await readDirectoryForMapTiles(APP_DIRECTORIES.TILE_CACHE, mapId);
    if (isEmpty(entries)) return;   // the read reports its own failure and hands back nothing
    return getTilesBbox(parseTileNames(entries));
  };

  // A downloaded tile standing in for the map in a list. Which tiles were downloaded is only known from the
  // directory, so one is picked from it rather than computed from the map's extent: the middle tile of the
  // deepest zoom, which sits nearest the center of whatever area was downloaded.
  const getThumbnailTilePath = async (map) => {
    const tileTemplate = map.sources?.['raster-tiles']?.tiles?.[0];
    if (!tileTemplate || !APP_DIRECTORIES.ROOT_PATH) return;
    const entries = await readDirectoryForMapTiles(APP_DIRECTORIES.TILE_CACHE, map.id);
    if (isEmpty(entries)) return;   // the read reports its own failure and hands back nothing
    const tiles = parseTileNames(entries);
    if (isEmpty(tiles)) return;
    const zoom = Math.max(...tiles.map(([z]) => z));
    const tilesAtZoom = tiles.filter(([z]) => z === zoom).sort(([, aX, aY], [, bX, bY]) => aX - bX || aY - bY);
    const [z, x, y] = tilesAtZoom[Math.floor(tilesAtZoom.length / 2)];
    return tileTemplate.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  };

  const getSavedMapsFromDevice = async () => {
    try {
      console.count('getSavedMapsFromDevice');
      const files = await readDirectoryForMapFiles();
      if (!isEmpty(files)) {
        const changes = await adjustTileCount(files);
        console.log('Done adjusting Tiles');
        return {...changes, mapCount: files.length};
      }
      dispatch(clearedMapsFromRedux());
      return {added: 0, mapCount: 0, recounted: 0, removed: Object.keys(offlineMaps).length};
    }
    catch (err) {
      console.error('Error getting saved maps from device', err);
      throw toError(err);
    }
  };

  const initializeSaveMap = async (extentString, downloadZoom, map = currentBasemap) => {
    try {
      const startZipUrl = await getMapTiles(extentString, downloadZoom, map);
      await saveZipMap(startZipUrl);
      return zipUID;
    }
    catch (err) {
      console.error('Error Initializing Saving Map', err);
      throw toError(err);
    }
  };

  const moveFiles = async (zipUId, map = currentBasemap) => {
    fileCount = 0;
    neededTiles = 0;
    notNeededTiles = 0;
    try {
      let result;
      const mapID = getTileFolderName(map.id, map.source);
      let folderExists = await doesDeviceDirExist(APP_DIRECTORIES.TILE_CACHE + mapID);
      if (!folderExists) {
        console.log('FOLDER DOESN\'T EXIST! ', APP_DIRECTORIES.TILE_CACHE + mapID);
        await makeDirectory(APP_DIRECTORIES.TILE_CACHE + mapID + '/tiles');
      }
      //now move files to correct location
      result = await readDirectoryForMapTiles(APP_DIRECTORIES.TILE_TEMP, zipUId);
      return result;
    }
    catch (err) {
      console.error('Error moving tiles', err);
      throw toError(err);
    }
  };

  const moveTile = async (tile, zipID, map = currentBasemap) => {
    const mapID = getTileFolderName(map.id, map.source);
    let zipId = zipUID ?? zipID;
    fileCount++;
    let fileExists = await doesDeviceDirExist(APP_DIRECTORIES.TILE_CACHE + mapID + '/tiles/' + tile);
    if (!fileExists) {
      neededTiles++;
      await moveFile(APP_DIRECTORIES.TILE_TEMP + zipId + '/tiles/' + tile,
        APP_DIRECTORIES.TILE_CACHE + mapID + '/tiles/' + tile);
    }
    else notNeededTiles++;
    return [fileCount, neededTiles, notNeededTiles];
  };

  // Called when a custom map's id changes (e.g. a shared Mapbox style re-created under the new user's account). The
  // tiles themselves are still valid, so move the cache directory rather than making the user download them again.
  const renameOfflineMapTiles = async (previousId, map) => {
    const previousFolder = getTileFolderName(previousId, map.source);
    const newFolder = getTileFolderName(map.id, map.source);
    console.log('Renaming Offline Map Tiles:', previousFolder, '->', newFolder);
    if (previousFolder === newFolder) {
      console.log('Tile folder is unchanged, only the Mapbox account moved. Tiles are already in place.');
      return;
    }
    const previousOfflineMap = offlineMaps[previousFolder];
    if (!await doesDeviceDirExist(APP_DIRECTORIES.TILE_CACHE + previousFolder)) {
      console.log('No tiles cached under', previousFolder, '- nothing to move.');
      return;
    }
    if (await doesDeviceDirExist(APP_DIRECTORIES.TILE_CACHE + newFolder)) {
      console.log('Target folder already has its own tiles:', newFolder, '- leaving', previousFolder, 'in place.');
      return;
    }
    await moveFile(APP_DIRECTORIES.TILE_CACHE + previousFolder, APP_DIRECTORIES.TILE_CACHE + newFolder);
    // moveFile swallows its errors, so confirm the move landed before re-keying Redux to the new folder.
    if (!await doesDeviceDirExist(APP_DIRECTORIES.TILE_CACHE + newFolder)) {
      console.error('Failed to move tiles to', newFolder, '- leaving the offline map keyed to', previousFolder);
      return;
    }
    // Rebuilt rather than re-keyed: the entry embeds the tile path and the layer id. Fields the user owns, or that
    // describe the download itself, are carried over — these are the same tiles, only the folder they sit in changed.
    const newOfflineMap = await createOfflineMapObject(newFolder, [map]);
    console.log('Moved', newOfflineMap.count, 'tiles from', previousFolder, 'to', newFolder);
    dispatch(deletedOfflineMap(previousFolder));
    dispatch(setOfflineMap({
      ...newOfflineMap,
      date: previousOfflineMap?.date ?? newOfflineMap.date,
      mapId: previousOfflineMap?.mapId ?? newOfflineMap.mapId,
      name: previousOfflineMap?.name ?? newOfflineMap.name,
    }));
    // Re-point a preview that was watching the old key. Reads the id from this render, which still holds it
    // after the delete above cleared it, and so must stay after that dispatch rather than before it.
    if (previewedOfflineMapId === previousFolder) dispatch(startedOfflineMapPreview(newFolder));
  };

  const saveZipMap = async (startZipURL) => {
    try {
      const tileJson = await getTilesFromHost(startZipURL);
      zipUID = tileJson.id;
      // if (zipUID) return;
    }
    catch (err) {
      console.error('Error in saveMapZip', err);
      throw toError(err);
    }
  };

  // Puts a default basemap back in place of a custom map: Mapbox Topo online, and offline a downloaded one. With
  // none downloaded it is Topo anyway, for a caller that cannot leave the custom map as the basemap; one that can
  // checks canSetDefaultBasemap first.
  const setDefaultBasemap = async () => {
    const offlineDefaultMap = !isDefaultBasemapOnline && getOfflineDefaultBasemap();
    if (offlineDefaultMap) await setOfflineMapTiles(offlineDefaultMap);
    else await setBasemap(null);
  };

  // Deliberately does not start a preview: this also runs when the device is genuinely offline, where the
  // downloaded tiles are the real basemap and a banner calling them a preview would be wrong.
  const setOfflineMapTiles = async (map) => {
    console.log('Switch To Offline Map: ', map);
    const tilePath = '/tiles/{z}_{x}_{y}.png';
    const mapStyleURL = buildStyleURL({...map, tilePath: tilePath, url: [url]});
    console.log('tempCurrentBasemap: ', mapStyleURL);
    dispatch(setCurrentBasemap(mapStyleURL));
    return mapStyleURL;
  };

  // Switching from one preview to another keeps the basemap from before the first
  const startOfflineMapPreview = async (mapId) => {
    if (!previewedOfflineMapId) basemapIdBeforePreview = currentBasemap?.id;
    dispatch(startedOfflineMapPreview(mapId));
    await switchToOfflineMap(mapId);
  };

  // Puts back the basemap the preview replaced, if its tiles can be reached; otherwise the preview is only
  // cleared. A caller choosing its own next basemap dispatches clearedOfflineMapPreview instead. A map made an
  // overlay since is drawn over the basemap, never as it, so a default basemap goes back in its place.
  const stopOfflineMapPreview = async () => {
    if (!previewedOfflineMapId) return;
    dispatch(clearedOfflineMapPreview());
    const basemapBeforePreview = customMaps[basemapIdBeforePreview] || {id: basemapIdBeforePreview};
    if (basemapBeforePreview.overlay) {
      if (canSetDefaultBasemap) await setDefaultBasemap();
    }
    else if (canReachMapTiles(basemapBeforePreview, isOnline)) await setBasemap(basemapIdBeforePreview);
  };

  const switchToOfflineMap = async (mapId) => {
    if (!isEmpty(offlineMaps)) {
      const selectedOfflineMap = mapId ? offlineMaps[mapId] : getOfflineMap(offlineMaps, currentBasemap);
      if (selectedOfflineMap && selectedOfflineMap.count > 0) {
        console.log('SelectedOfflineMap', selectedOfflineMap);
        await setOfflineMapTiles(selectedOfflineMap);
      }
      else {
        const firstAvailableOfflineMap = Object.values(offlineMaps)[0];
        alert(
          'Not Available',
          'Selected map is not available for offline use.  '
          + `${firstAvailableOfflineMap.name} is available`, [
            {text: 'Use this map', onPress: () => setOfflineMapTiles(firstAvailableOfflineMap), style: 'destructive'},
          ]);
      }
    }
  };

  const updateMapTileCountWhenSaving = async (mapId) => {
    try {
      const mapID = mapId ? mapId : currentBasemap.id;
      const customMap = Object.values(customMaps).filter(map => mapID === map.id);
      console.log('Custom Map for Tile Count:', customMap);
      const newOfflineMapsData = await createOfflineMapObject(mapID, customMap);
      dispatch(setOfflineMap(newOfflineMapsData));
      console.log('Map to save to Redux:', newOfflineMapsData);
    }
    catch (err) {
      console.error('Error updating map object', err);
    }
  };

  return {
    addMapFromDeviceToRedux,
    canSetDefaultBasemap,
    checkIfTileZipFolderExists,
    checkTileZipFileExistence,
    checkZipStatus,
    doUnzip,
    getMapTiles,
    getMapTilesBbox,
    getSavedMapsFromDevice,
    getThumbnailTilePath,
    initializeSaveMap,
    isDefaultBasemapOnline,
    moveFiles,
    moveTile,
    renameOfflineMapTiles,
    saveZipMap,
    setDefaultBasemap,
    setOfflineMapTiles,
    startOfflineMapPreview,
    stopOfflineMapPreview,
    switchToOfflineMap,
    updateMapTileCountWhenSaving,
  };
};

export default useMapsOffline;
