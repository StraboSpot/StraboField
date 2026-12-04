import React, {useEffect, useMemo} from 'react';

import MapboxGL from '@rnmapbox/maps';
import {useSelector} from 'react-redux';

import MapControlsContainer from './controls/MapControlsContainer';
import VertexDrag from './editing/VertexDrag';
import useMapMoveEvents from './interactions/useMapMoveEvents';
import MapLayers from './layers/MapLayers';
import {MAP_MODES, MAPBOX_TOKEN} from './maps.constants';
import {getMapStyle} from './maps.helpers';
import mapStyles from './maps.styles';
import SnapLineLayer from './strat-section/SnapLineLayer';
import {SMALL_SCREEN} from '../../shared/styles.constants';
import homeStyles from '../home/home.styles';
import FreehandSketch from '../sketch/FreehandSketch';

MapboxGL.setAccessToken(MAPBOX_TOKEN);

const Map = ({
               allowMapViewMove,
               basemap,
               cameraRefCallback,
               drawFeatures,
               editFeatureVertex,
               handleMapLongPress,
               handleMapPress,
               isShowMacrostratUnitInfo,
               location,
               mapMode,
               mapRef,
               measureFeatures,
               onVertexLongPress,
               showUserLocation,
               spotsNotSelected,
               spotsSelected,
               updateSpotsInMapExtent,
             }) => {
  // console.log('Rendering Map...');

  /* Data Hooks */

  const {
    currentImageBasemap,
    stratSection,
    vertexStartCoords,
    intervalDragState,
    isDragIntervalMode,
  } = useSelector(state => state.map);

  const {handleMapMoved} = useMapMoveEvents({mapRef, onMapMoveEnd: updateSpotsInMapExtent});


  /* Derived Variables */

  // Track map ID changes to force re-render and prevent layer conflicts
  const currentMapId = currentImageBasemap?.id || stratSection?.strat_section_id || basemap.id;

  const isMapMovable = allowMapViewMove && !isDragIntervalMode;
  // On iOS, zoomEnabled={false} turns off pinch, double-tap and quick zoom but not the two-finger tap that zooms
  // out, so with pinch off every two-finger touch (a pinch attempt while editing a Spot) steps the map out (#1059).
  // Android's zoomEnabled already covers it.
  const gestureSettings = useMemo(() => ({doubleTouchToZoomOutEnabled: isMapMovable}), [isMapMovable]);

  /* Side Effects */

  useEffect(() => {
    console.log('isShowMacrostratUnitInfo', isShowMacrostratUnitInfo);
  }, [isShowMacrostratUnitInfo, basemap]);

  useEffect(() => {
    console.log('Map ID changed to:', currentMapId);
  }, [currentMapId]);

  // Cleanup map ref when component unmounts to prevent memory leaks
  useEffect(() => {
    const currentMapRef = mapRef?.current;
    return () => {
      // Give time for cleanup before unmounting
      if (currentMapRef) {
        console.log('Cleaning up map reference');
      }
    };
  }, [mapRef]);

  /* View */

  return (
    <>
      {!SMALL_SCREEN && <MapControlsContainer/>}
      <MapboxGL.MapView
        animated={true}
        attributionEnabled={true}
        attributionPosition={homeStyles.mapboxAttributionPosition}
        gestureSettings={gestureSettings}
        id={currentMapId}
        localizeLabels={true}
        logoEnabled={true}
        logoPosition={homeStyles.mapboxLogoPosition}
        onCameraChanged={handleMapMoved}   // Update spots in extent and saved view (center and zoom)
        onLongPress={handleMapLongPress}
        onPress={handleMapPress}
        pitchEnabled={false}
        ref={mapRef}
        rotateEnabled={false}
        scaleBarEnabled={false}
        scrollEnabled={isMapMovable}
        style={mapStyles.map}
        styleURL={JSON.stringify(getMapStyle(basemap, currentImageBasemap, stratSection))}
        zoomEnabled={isMapMovable}
      >
        <MapLayers
          basemap={basemap}
          drawFeatures={drawFeatures}
          editFeatureVertex={editFeatureVertex}
          isShowMacrostratUnitInfo={isShowMacrostratUnitInfo}
          location={location}
          mapMode={mapMode}
          measureFeatures={measureFeatures}
          ref={cameraRefCallback}
          showUserLocation={showUserLocation}
          spotsNotSelected={spotsNotSelected}
          spotsSelected={spotsSelected}
        />
      </MapboxGL.MapView>

      {/* Sketch Layer */}
      {(mapMode === MAP_MODES.DRAW.FREEHANDPOLYGON || mapMode === MAP_MODES.DRAW.FREEHANDLINE) && (
        <FreehandSketch mapMode={mapMode}>
          <MapboxGL.RasterLayer id={'sketchLayer'}/>
        </FreehandSketch>
      )}

      {vertexStartCoords && <VertexDrag onLongPress={onVertexLongPress}/>}
      {intervalDragState && <SnapLineLayer/>}
    </>
  );
};

export default Map;
