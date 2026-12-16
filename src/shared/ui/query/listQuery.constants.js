// How a list header reads a filter (see getScopeText). A filter without a reading carries its own preposition in its
// label, e.g. "In Recent Views" or "On Image Basemaps".
export const FILTER_READINGS = {
  THAT_IS: 'that is',
  WITH: 'with',
};

// The filter that keeps what is in the map's current extent. Any list can offer it, and while it is active the map
// recomputes the extent as it moves.
export const MAP_EXTENT_FILTER = 'MAP_EXTENT';

export const MAP_EXTENT_FILTER_DEFINITION = {label: 'In Current Map Extent'};
