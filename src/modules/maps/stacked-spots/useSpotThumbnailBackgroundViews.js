import {useEffect, useRef, useState} from 'react';

import * as turf from '@turf/turf';

import {getFramedPointPosition} from '../symbology/mapSymbology.helpers';

// Takes a map through views one at a time and hands onSnapshot each view with a picture of the map at it. Every view
// carries the ids of the Spots it goes behind. Views behind Spots in visibleSpotIdsRef, those on screen, are taken
// first, and the rest in their order. A picture is taken only once the map is idle at the view it is on, so an idle
// from before the map moved, or the one Android has after drawing a frame for a picture, is never taken for the next
// view.
const useSpotThumbnailBackgroundViews = ({onSnapshot, views, visibleSpotIdsRef}) => {
  /* Local State */

  const isMountedRef = useRef(true);
  const isTakingPictureRef = useRef(false);
  const takenViewIndexesRef = useRef(new Set());
  const [viewIndex, setViewIndex] = useState(0);   // The first view first; the map stays on the last view once done

  /* Derived Variables */

  const view = views[viewIndex];

  /* Side Effects */

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /* Internal Functions */

  // The first view not yet taken behind a Spot on screen, or else the first not yet taken
  const getNextViewIndex = () => {
    const untakenIndexes = [...views.keys()].filter(index => !takenViewIndexesRef.current.has(index));
    return untakenIndexes.find(index => views[index].spotIds.some(spotId => visibleSpotIdsRef.current.has(spotId)))
      ?? untakenIndexes[0];
  };

  // Within a screen point and a hundredth of a zoom level, which is as near as the map lands when it is sent to a view:
  // where viewA's center lies in a frame of no size at viewB, which is its offset from viewB's center
  const isSameView = (viewA, viewB) => {
    const [x, y] = getFramedPointPosition(turf.point(viewA.center), viewB, 0);
    return Math.abs(viewA.zoom - viewB.zoom) < 0.01 && Math.abs(x) < 1 && Math.abs(y) < 1;
  };

  /* Exported Functions */

  // The map is idle at [lng, lat] and zoom. takePicture resolves to the uri of a picture of the map.
  const handleMapIdle = async (mapCenter, mapZoom, takePicture) => {
    // An idle can still arrive at a view just taken, before the map is sent on to the next one, or once all are taken
    if (isTakingPictureRef.current || takenViewIndexesRef.current.has(viewIndex)
      || !isSameView({center: mapCenter, zoom: mapZoom}, view)) return;
    isTakingPictureRef.current = true;
    // Views just like this one, such as two Spots with the same geometry, share its picture: the map would not move
    // for them, so it would never be idle at them
    const sameViewIndexes = [...views.keys()]
      .filter(index => !takenViewIndexesRef.current.has(index) && isSameView(views[index], view));
    sameViewIndexes.forEach(index => takenViewIndexesRef.current.add(index));
    try {
      const uri = await takePicture();
      if (isMountedRef.current) sameViewIndexes.forEach(index => onSnapshot(views[index], uri));
    }
    catch (err) {
      console.warn('No picture of the map background', err);
    }
    finally {
      isTakingPictureRef.current = false;
      const nextViewIndex = isMountedRef.current ? getNextViewIndex() : undefined;
      if (nextViewIndex !== undefined) setViewIndex(nextViewIndex);
    }
  };

  return {handleMapIdle, view};
};

export default useSpotThumbnailBackgroundViews;
