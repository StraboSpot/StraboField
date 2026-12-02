import React, {useEffect, useRef, useState} from 'react';
import {View} from 'react-native';

import {Map as ReactMapGL, useMap} from 'react-map-gl/mapbox';
import {useSelector} from 'react-redux';

import {SPOT_THUMBNAIL_INSIDE_SIZE} from './spotsAtPress.constants';
import useSpotThumbnailBackgroundViews from './useSpotThumbnailBackgroundViews';
import BackgroundLayers from '../layers/BackgroundLayers';
import {MAPBOX_MAX_ZOOM, MAPBOX_TOKEN} from '../maps.constants';
import {getMapStyle} from '../maps.helpers';

// Placed after the map's other children, so it is added once they have added their sources and layers, which they do
// as they render once the map's style has loaded. The map can already be idle by then, so it is drawn again to be idle
// again with them on it.
const LayersAddedMarker = ({onLayersAdded}) => {
  const {current: mapRef} = useMap();

  useEffect(() => {
    onLayersAdded();
    mapRef?.getMap().triggerRepaint();
  }, []);

  return null;
};

// A map the size of the inside of a SpotThumbnail's frame of what the main map draws under its Spots, taken through
// the views of useSpotThumbnailBackgroundViews. It sits behind the main map, which hides it.
// preserveDrawingBuffer keeps its canvas readable. The image basemap, a strat section's background and the custom
// overlays can only be added once the map's own style has loaded, so they are rendered from then on, and no picture is
// taken until they are all on the map and loaded.
const SpotThumbnailBackgroundMap = ({basemap, onSnapshot, views, visibleSpotIdsRef}) => {
  /* Data Hooks */

  const {currentImageBasemap, stratSection} = useSelector(state => state.map);

  const {handleMapIdle, view} = useSpotThumbnailBackgroundViews({onSnapshot, views, visibleSpotIdsRef});

  /* Local State */

  const areLayersAddedRef = useRef(false);
  const [isStyleLoaded, setIsStyleLoaded] = useState(false);

  /* Event Handlers */

  const handleWebMapIdle = (e) => {
    const map = e.target;
    const areSourcesLoaded = Object.keys(map.getStyle().sources).every(id => map.getSource(id).loaded());
    if (!areLayersAddedRef.current || !areSourcesLoaded) return;
    const {lat, lng} = map.getCenter();
    // A tile served without CORS headers taints the canvas, and reading it then throws
    return handleMapIdle([lng, lat], map.getZoom(), async () => map.getCanvas().toDataURL());
  };

  /* View */

  if (!view) return null;

  return (
    <View
      style={{height: SPOT_THUMBNAIL_INSIDE_SIZE, position: 'absolute', width: SPOT_THUMBNAIL_INSIDE_SIZE, zIndex: -1}}
    >
      <ReactMapGL
        attributionControl={false}
        interactive={false}
        latitude={view.center[1]}
        longitude={view.center[0]}
        mapStyle={getMapStyle(basemap, currentImageBasemap, stratSection)}
        mapboxAccessToken={MAPBOX_TOKEN}
        maxZoom={MAPBOX_MAX_ZOOM}
        onIdle={handleWebMapIdle}
        onLoad={() => setIsStyleLoaded(true)}
        preserveDrawingBuffer={true}
        style={{height: SPOT_THUMBNAIL_INSIDE_SIZE, width: SPOT_THUMBNAIL_INSIDE_SIZE}}
        zoom={view.zoom}
      >
        {isStyleLoaded && (
          <>
            <BackgroundLayers basemap={basemap}/>
            <LayersAddedMarker onLayersAdded={() => (areLayersAddedRef.current = true)}/>
          </>
        )}
      </ReactMapGL>
    </View>
  );
};

export default SpotThumbnailBackgroundMap;
