import {setCurrentImageBasemap} from '../modules/maps/maps.slice';
import {getImageBasemapsInSpot} from '../modules/spots/spots.helpers';
import {isEqual, isSameId} from '../shared/helpers';

// The open image basemap is a copy of the image on the Spot holding it. When that image changes in the store
// (a redrawn sketch brought in by a pull has a new modified_timestamp and size), the copy is replaced, or the map
// would keep the old file until the basemap is reopened. Only the Spots that changed are searched.
export const refreshCurrentImageBasemapListener = {
  predicate: (action, curr, prev) => !!curr.map.currentImageBasemap && curr.spot.spots !== prev.spot.spots,
  effect: (action, {dispatch, getOriginalState, getState}) => {
    const {map: {currentImageBasemap}, spot: {spots}} = getState();
    const prevSpots = getOriginalState().spot.spots;
    const image = Object.entries(spots)
      .filter(([id, spot]) => spot !== prevSpots[id])
      .flatMap(([id, spot]) => getImageBasemapsInSpot(spot))
      .find(i => isSameId(i.id, currentImageBasemap.id));
    if (image && !isEqual(image, currentImageBasemap)) dispatch(setCurrentImageBasemap(image));
  },
};
