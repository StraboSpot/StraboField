import React, {useMemo} from 'react';

import {useSelector} from 'react-redux';

import BackgroundLayers from './BackgroundLayers';
import DrawLayers from './DrawLayers';
import EditLayers from './EditLayers';
import FeaturesLayers from './FeaturesLayers';
import MacrostratMarkerLayer from './MacrostratMarkerLayer';
import MeasureLayers from './MeasureLayers';
import {SMALL_SCREEN} from '../../../shared/styles.constants';
import MapControlsContainer from '../controls/MapControlsContainer';
import CoveredIntervalsXLines from '../strat-section/CoveredIntervalsXLines';
import DraggedIntervalLayer from '../strat-section/DraggedIntervalLayer';
import SnapLineLayer from '../strat-section/SnapLineLayer';

const MapLayers = ({
                     basemap,
                     drawFeatures,
                     editFeatureVertex,
                     isShowMacrostratUnitInfo,
                     location,
                     mapMode,
                     measureFeatures,
                     spotsNotSelected,
                     spotsSelected,
                   }) => {
  /* Data Hooks */

  const {intervalDragState, isDragIntervalMode, stratSection} = useSelector(state => state.map);

  /* Derived State */

  const spotsDisplayed = useMemo(
    () => [...spotsNotSelected, ...spotsSelected],
    [spotsNotSelected, spotsSelected],
  );

  /* View */

  return (
    <>
      {/* Displays the marker when macrostrat view is displayed */}
      {isShowMacrostratUnitInfo && basemap.id === 'macrostrat' && <MacrostratMarkerLayer location={location}/>}

      {/* Small screens render this with the map action buttons instead, so it would double up here */}
      {!SMALL_SCREEN && <MapControlsContainer/>}

      <BackgroundLayers basemap={basemap}/>

      {/* Features Layers */}
      <FeaturesLayers mapMode={mapMode} spotsNotSelected={spotsNotSelected} spotsSelected={spotsSelected}/>

      {/* Draw Layer */}
      <DrawLayers drawFeatures={drawFeatures}/>

      {/* Edit Layer */}
      <EditLayers editFeatureVertex={editFeatureVertex}/>

      {/* Strat Section X Lines Layer for Covered/Uncovered or Not Measured Intervals */}
      {stratSection && <CoveredIntervalsXLines spotsDisplayed={spotsDisplayed}/>}

      {/* Dragged Interval Highlight Layer — orange fill + white border */}
      {stratSection && isDragIntervalMode && <DraggedIntervalLayer/>}

      {/* Snap Line Layer — shown while dragging an interval */}
      {stratSection && intervalDragState && <SnapLineLayer/>}

      {/* Measure Layer */}
      <MeasureLayers measureFeatures={measureFeatures}/>
    </>
  );
};

export default MapLayers;
