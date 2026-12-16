// Which Spot a press on several means, first to last. Points are drawn over lines and lines over polygons, and the
// larger feature can still be pressed away from the smaller one.
export const GEOMETRY_TYPES_BY_PRESS_PRIORITY = [
  ['Point', 'MultiPoint'],
  ['LineString', 'MultiLineString'],
  ['Polygon', 'MultiPolygon'],
];

// The frame SpotThumbnail draws a Spot in, and the map background drawn inside its border
export const SPOT_THUMBNAIL_BORDER_WIDTH = 1;
export const SPOT_THUMBNAIL_SIZE = 48;
export const SPOT_THUMBNAIL_INSIDE_SIZE = SPOT_THUMBNAIL_SIZE - 2 * SPOT_THUMBNAIL_BORDER_WIDTH;
export const SPOT_THUMBNAIL_SHAPE_PADDING = 4;   // Between a line or polygon fitted in the frame and its border
export const SPOT_THUMBNAIL_POINT_PADDING = 10;  // Between the points framed together and the border
