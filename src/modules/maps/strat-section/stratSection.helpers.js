import * as turf from '@turf/turf';

import {isSameId} from '../../../shared/helpers';
import {isStratInterval} from '../../spots/spots.helpers';

// An overlay set to an opacity of 0 is meant to be invisible, so read the number before judging it rather than
// testing it for truth. Only a missing opacity, or one outside 0 to 1 from before that rule was enforced, falls
// back to fully opaque.
export const getImageOverlayOpacity = (imageOpacity) => {
  const opacity = parseFloat(imageOpacity);
  return opacity >= 0 && opacity <= 1 ? opacity : 1;
};

// Move Spot up or down by a given number of pixels (a positive number for pixels to move up or negative for down)
export const moveSpotByPixels = (spot, pixels) => {
  const spotCopyGeom = JSON.parse(JSON.stringify(spot.geometry));
  if (spot.geometry.type === 'Point') spotCopyGeom.coordinates[1] = spot.geometry.coordinates[1] + pixels;
  else if (spot.geometry.type === 'LineString' || spot.geometry.type === 'MultiPoint') {
    spot.geometry.coordinates.forEach((pointCoords, i) => {
      spotCopyGeom.coordinates[i][1] = pointCoords[1] + pixels;
    });
  }
  else if (spot.geometry.type === 'Polygon' || spot.geometry.type === 'MultiLineString') {
    spot.geometry.coordinates.forEach((lineCoords, l) => {
      lineCoords.forEach((pointCoords, i) => {
        spotCopyGeom.coordinates[l][i][1] = pointCoords[1] + pixels;
      });
    });
  }
  else if (spot.geometry.type === 'MultiPolygon') {
    spot.geometry.coordinates.forEach((polygonCoords, p) => {
      polygonCoords.forEach((lineCoords, l) => {
        lineCoords.forEach((pointCoords, i) => {
          spotCopyGeom.coordinates[p][l][i][1] = pointCoords[1] + pixels;
        });
      });
    });
  }
  // Interbedded (Geometry Collections)
  else if (spot.geometry.type === 'GeometryCollection') {
    spot.geometry.geometries.forEach((geometry, g) => {
      geometry.coordinates.forEach((lineCoords, l) => {
        lineCoords.forEach((pointCoords, i) => {
          spotCopyGeom.geometries[g].coordinates[l][i][1] = pointCoords[1] + pixels;
        });
      });
    });
  }
  return {...spot, geometry: spotCopyGeom};
};

// Moving Spots adds and takes away heights, which can leave two that touch a hair apart
const TOUCHING_TOLERANCE = 0.000001;

// The Spots to change for an interval put back after its delete closed the gap it left, given the section's Spots before
// the delete and now, and the ids of those the delete moved. The interval goes on top of the intervals that were under
// it, which can have been deleted or resized since, and what comes after it moves to make room. In a core, which stacks
// downward, "on top" is below.
export const getSpotsToReopenGap = ({interval, isCore, movedSpotIds, spotsBefore, spotsNow}) => {
  const direction = isCore ? -1 : 1;
  // Where a Spot starts and ends, counted in the direction the section stacks
  const getRange = (spot) => {
    const [, minY, , maxY] = turf.bbox(spot);
    return isCore ? {end: -minY, start: -maxY} : {end: maxY, start: minY};
  };
  const getHeight = (spot) => {
    const {end, start} = getRange(spot);
    return end - start;
  };
  const {start: startBefore} = getRange(interval);
  const shift = spotsBefore
    .filter(spot => isStratInterval(spot) && !isSameId(spot.properties.id, interval.properties.id)
      && getRange(spot).end <= startBefore + TOUCHING_TOLERANCE)
    .reduce((sum, spotBefore) => {
      const spotNow = spotsNow.find(spot => isSameId(spot.properties.id, spotBefore.properties.id));
      return sum + (spotNow ? getHeight(spotNow) : 0) - getHeight(spotBefore);
    }, 0);
  // Other Spots move back only if the delete moved them, as one beside the interval stayed where it was
  const spotsToMove = spotsNow.filter(spot => !isSameId(spot.properties.id, interval.properties.id)
    && (isStratInterval(spot) ? getRange(spot).start >= startBefore + shift - TOUCHING_TOLERANCE
      : movedSpotIds.some(id => isSameId(id, spot.properties.id))));
  return [
    ...(shift ? [moveSpotByPixels(interval, shift * direction)] : []),
    ...spotsToMove.map(spot => moveSpotByPixels(spot, getHeight(interval) * direction)),
  ];
};
