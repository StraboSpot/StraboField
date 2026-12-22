import React, {useEffect, useRef} from 'react';
import {View} from 'react-native';

import MapboxGL from '@rnmapbox/maps';
import RNFS from 'react-native-fs';
import {useSelector} from 'react-redux';

import {SPOT_THUMBNAIL_INSIDE_SIZE} from './stackedSpots.constants';
import useSpotThumbnailBackgroundViews from './useSpotThumbnailBackgroundViews';
import BackgroundLayers from '../layers/BackgroundLayers';
import {MAPBOX_MAX_ZOOM} from '../maps.constants';
import {getMapStyle} from '../maps.helpers';

// A map the size of the inside of a SpotThumbnail's frame of what the main map draws under its Spots, taken through
// the views of useSpotThumbnailBackgroundViews. It sits behind the main map, which hides it.
// A TextureView rather than Android's default SurfaceView, which would show through the main map. Each picture is a
// file in the app's cache or temporary folder, which the system only clears when it wants the space, so they are all
// deleted once the map is closed, and one still being taken then is deleted as soon as it is made.
const SpotThumbnailBackgroundMap = ({basemap, onSnapshot, views, visibleSpotIdsRef}) => {
  /* Data Hooks */

  const {currentImageBasemap, stratSection} = useSelector(state => state.map);

  const {handleMapIdle, view} = useSpotThumbnailBackgroundViews({onSnapshot, views, visibleSpotIdsRef});

  /* Local State */

  const isImageBasemapCheckedRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastIdleStateRef = useRef(null);
  const mapRef = useRef(null);
  const pictureUrisRef = useRef([]);

  /* Side Effects */

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      pictureUrisRef.current.forEach(deletePicture);
    };
  }, []);

  /* Event Handlers */

  // With no image to add, the map will not be idle again, so the idle it already had is taken. No picture can have
  // been taken before this, so that idle was at the first view.
  const handleImageBasemapChecked = (doesImageExist) => {
    isImageBasemapCheckedRef.current = true;
    if (!doesImageExist && lastIdleStateRef.current) handleNativeMapIdle(lastIdleStateRef.current);
  };

  // The plain style under an image basemap loads no tiles, so the map can be idle before the image is added. The idle
  // the image brings is the first one taken.
  const handleNativeMapIdle = (state) => {
    lastIdleStateRef.current = state;
    if (currentImageBasemap && !isImageBasemapCheckedRef.current) return;
    return handleMapIdle(state.properties.center, state.properties.zoom, takePicture);
  };

  /* Logic Helpers */

  const deletePicture = uri => RNFS.unlink(uri.replace('file://', ''))
    .catch(err => console.warn('Map background picture not deleted', uri, err));

  const takePicture = async () => {
    const uri = await mapRef.current.takeSnap(true);
    if (isMountedRef.current) pictureUrisRef.current.push(uri);
    else deletePicture(uri);
    return uri;
  };

  /* View */

  if (!view) return null;

  return (
    <View
      style={{height: SPOT_THUMBNAIL_INSIDE_SIZE, position: 'absolute', width: SPOT_THUMBNAIL_INSIDE_SIZE, zIndex: -1}}
    >
      <MapboxGL.MapView
        attributionEnabled={false}
        compassEnabled={false}
        logoEnabled={false}
        onMapIdle={handleNativeMapIdle}
        pitchEnabled={false}
        ref={mapRef}
        rotateEnabled={false}
        scaleBarEnabled={false}
        scrollEnabled={false}
        style={{flex: 1}}
        styleURL={JSON.stringify(getMapStyle(basemap, currentImageBasemap, stratSection))}
        surfaceView={false}
        zoomEnabled={false}
      >
        <MapboxGL.Camera
          animationDuration={0}
          animationMode={'none'}
          centerCoordinate={view.center}
          maxZoomLevel={MAPBOX_MAX_ZOOM}
          zoomLevel={view.zoom}
        />
        <BackgroundLayers basemap={basemap} onImageBasemapChecked={handleImageBasemapChecked}/>
      </MapboxGL.MapView>
    </View>
  );
};

export default SpotThumbnailBackgroundMap;
