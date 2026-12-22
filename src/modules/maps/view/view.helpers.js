import {Platform} from 'react-native';

import proj4 from 'proj4';

import {GEO_LAT_LNG_PROJECTION, LOCATION_MAX_FIX_AGE, PIXEL_PROJECTION, PRESS_BOX_PADDING} from '../maps.constants';

// Get geographic bounds with padding around a point
export const getBoundsPadded = ([x, y]) => {
  const r = 0.01;  // padding
  const maxX = x + r;
  const minX = x - r;
  const maxY = y + r;
  const minY = y - r;
  return [maxY, maxX, minY, minX]; // [top, right, bottom, left]
};

// Identify the coordinate span for the image basemap adjusted by the given [x,y] (adjustment used for strat sections)
export const getCoordQuad = (imageBasemapProps, altOrigin) => {
  if (!imageBasemapProps || !imageBasemapProps.width || !imageBasemapProps.height) return undefined;
  // identify the [lat,lng] corners of the image basemap
  const x = altOrigin && altOrigin.x || 0;
  const y = altOrigin && altOrigin.y || 0;
  const bottomLeft = altOrigin ? proj4(PIXEL_PROJECTION, GEO_LAT_LNG_PROJECTION, [x, y]) : [x, y];
  const bottomRight = proj4(PIXEL_PROJECTION, GEO_LAT_LNG_PROJECTION, [imageBasemapProps.width + x, y]);
  const topRight = proj4(PIXEL_PROJECTION, GEO_LAT_LNG_PROJECTION,
    [imageBasemapProps.width + x, imageBasemapProps.height + y]);
  const topLeft = proj4(PIXEL_PROJECTION, GEO_LAT_LNG_PROJECTION, [x, imageBasemapProps.height + y]);
  let coordQuad = [topLeft, topRight, bottomRight, bottomLeft];
  console.log('The coordinates identified for image-basemap :', coordQuad);
  return coordQuad;
};

// Pick the more accurate of two position fixes (a smaller accuracy radius is better)
export const getMoreAccuratePosition = (bestPosition, position) => {
  if (!bestPosition) return position;
  return position.coords.accuracy <= bestPosition.coords.accuracy ? position : bestPosition;
};

// Get a bounding box in screen points with padding around a point pressed on screen. A smaller r tightens the
// tap tolerance (r near 0 requires a press directly on the feature). Mapbox on Android converts it to pixels itself.
export const getPressBBox = ([x, y], r = PRESS_BOX_PADDING) => {
  const maxX = x + r;
  const minX = x - r;
  const maxY = y + r;
  const minY = y - r;
  return Platform.OS === 'web' ? [[minX, minY], [maxX, maxY]]
    : [maxY, maxX, minY, minX];  // [top, right, bottom, left]
};

// Where a map press is on screen, as [x, y] screen points. Mapbox on Android has already converted it from pixels.
export const getPressScreenPoint = e => Platform.OS === 'web' ? [e.point.x, e.point.y]
  : [e.properties.screenPointX, e.properties.screenPointY];

// Whether a position fix was taken recently enough, relative to when the location request started, to trust
export const isFreshPosition = (position, requestStartTime) => (
  position.timestamp >= requestStartTime - LOCATION_MAX_FIX_AGE
);
