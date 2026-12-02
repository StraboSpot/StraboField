import React, {useMemo, useRef, useState} from 'react';

import SelectSpotsAtPressModal from './SelectSpotsAtPressModal';
import {
  SPOT_THUMBNAIL_INSIDE_SIZE,
  SPOT_THUMBNAIL_POINT_PADDING,
  SPOT_THUMBNAIL_SHAPE_PADDING,
} from './spotsAtPress.constants';
import {getSpotsAtPressInListOrder} from './spotsAtPress.helpers';
import SpotThumbnailBackgroundMap from './SpotThumbnailBackgroundMap';
import {isEmpty} from '../../../shared/helpers';
import useMapFeatures from '../features/useMapFeatures';
import {getFramedPointsView, getFramedShapes, getFramedShapesView} from '../symbology/mapSymbology.helpers';
import useMapSymbology from '../symbology/useMapSymbology';

// The picker for several Spots at a map press, with the hidden map that takes the pictures of the map behind each
// Spot's thumbnail. Rendered only while open, so its pictures and the rows on screen go when it closes. A new picture
// redraws only the picker, never the main map. Placed before the main map, so the hidden map sits behind it.
// The Spots drawn as points share one picture, framed to show them all: a Spot can be pressed anywhere on its symbol or
// label, which reach well past the press.
const SpotsAtPressPicker = ({basemap, closeModal, headerTitle, onSpotPress, pressView, spots}) => {
  /* Data Hooks */

  const {getSpotsAsFeatures} = useMapFeatures();
  const {addSymbology} = useMapSymbology();

  /* Local State */

  // Ids of the Spots whose rows are on screen, whose map backgrounds are taken first
  const visibleSpotIdsRef = useRef(new Set());
  // A picture of the map under the Spots behind each Spot, by Spot id
  const [backgroundUris, setBackgroundUris] = useState({});

  /* Derived State */

  const spotsInListOrder = useMemo(() => getSpotsAtPressInListOrder(spots), [spots]);
  // The views the hidden map takes pictures at: pointsView, framing the Spots drawn as points, for them if there are
  // any, then one per Spot with lines or polygons, fitted as its thumbnail fits them. A Spot with no line or polygon
  // is drawn as a point, as SpotThumbnailSymbology draws it.
  const {pointsView, views} = useMemo(() => {
    if (!pressView) return {views: []};
    const pointSpots = [];
    const shapeViews = [];
    spotsInListOrder.forEach((spot) => {
      const shapes = getFramedShapes(getSpotsAsFeatures(addSymbology([spot])), spot);
      if (isEmpty(shapes)) pointSpots.push(spot);
      else {
        shapeViews.push({
          ...getFramedShapesView(shapes, SPOT_THUMBNAIL_INSIDE_SIZE, SPOT_THUMBNAIL_SHAPE_PADDING),
          spotIds: [spot.properties.id],
        });
      }
    });
    if (isEmpty(pointSpots)) return {views: shapeViews};
    const framedPointsView = getFramedPointsView(pointSpots, pressView, SPOT_THUMBNAIL_INSIDE_SIZE,
      SPOT_THUMBNAIL_POINT_PADDING);
    return {
      pointsView: framedPointsView,
      views: [{...framedPointsView, spotIds: pointSpots.map(spot => spot.properties.id)}, ...shapeViews],
    };
  }, [pressView, spotsInListOrder]);

  /* Event Handlers */

  const handleBackgroundSnapshot = (view, uri) => setBackgroundUris(
    uris => ({...uris, ...Object.fromEntries(view.spotIds.map(spotId => [spotId, uri]))}));

  const handleVisibleSpotsChange = (spotIds) => {
    visibleSpotIdsRef.current = new Set(spotIds);
  };

  /* View */

  return (
    <>
      {basemap && pressView && (
        <SpotThumbnailBackgroundMap
          basemap={basemap}
          onSnapshot={handleBackgroundSnapshot}
          views={views}
          visibleSpotIdsRef={visibleSpotIdsRef}
        />
      )}
      <SelectSpotsAtPressModal
        closeModal={closeModal}
        headerTitle={headerTitle}
        mapBackgroundUris={backgroundUris}
        onSpotPress={onSpotPress}
        onVisibleSpotsChange={handleVisibleSpotsChange}
        pointsView={basemap ? pointsView : undefined}   // Only a view the hidden map takes a picture of
        spots={spotsInListOrder}
      />
    </>
  );
};

export default SpotsAtPressPicker;
