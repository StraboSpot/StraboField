import {GEOMETRY_TYPES_BY_PRESS_PRIORITY} from './spotsAtPress.constants';

/* Internal Functions */

// Rank of a Spot's geometry among GEOMETRY_TYPES_BY_PRESS_PRIORITY, lowest first; anything else ranks last
const getPressPriority = (spot) => {
  const priority = GEOMETRY_TYPES_BY_PRESS_PRIORITY.findIndex(types => types.includes(spot.geometry?.type));
  return priority === -1 ? GEOMETRY_TYPES_BY_PRESS_PRIORITY.length : priority;
};

/* Exported Functions */

// The Spot a press plainly means: the only one there, or of several, a point over a line and a line over a polygon.
// Undefined when there is none, or when several tie and the user has to pick.
export const getSpotMeantAtPress = (spots) => {
  const topPriority = Math.min(...spots.map(getPressPriority));
  const topSpots = spots.filter(spot => getPressPriority(spot) === topPriority);
  return topSpots.length === 1 ? topSpots[0] : undefined;
};

// The Spots at a press in the order to list them, ranked as getSpotMeantAtPress ranks them
export const getSpotsAtPressInListOrder = spots => [...spots].sort((a, b) => getPressPriority(a) - getPressPriority(b));
