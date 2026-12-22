import {useDispatch} from 'react-redux';

import {BASEMAPS, DEFAULT_BASEMAP_ID} from '../maps.constants';
import {setCurrentBasemap} from '../maps.slice';

// Web draws every basemap from its online tiles, so a default one is always online and can always be put back
const canSetDefaultBasemap = true;
const isDefaultBasemapOnline = true;

const useMapsOffline = () => {
  /* Data Hooks */

  // Only dispatch, not useMap: every map thumbnail in a list calls this hook, and setting a default basemap is
  // all useMap's setBasemap would be wanted for - which for a default basemap is just this dispatch.
  const dispatch = useDispatch();

  /* Exported Functions */

  const getMapTilesBbox = () => {
  };

  const renameOfflineMapTiles = () => {
  };

  const setDefaultBasemap = () => dispatch(setCurrentBasemap(BASEMAPS.find(map => map.id === DEFAULT_BASEMAP_ID)));

  // There are no offline maps to preview on web
  const stopOfflineMapPreview = async () => {
  };

  const switchToOfflineMap = () => {
  };

  return {
    canSetDefaultBasemap,
    getMapTilesBbox,
    isDefaultBasemapOnline,
    renameOfflineMapTiles,
    setDefaultBasemap,
    stopOfflineMapPreview,
    switchToOfflineMap,
  };
};

export default useMapsOffline;
