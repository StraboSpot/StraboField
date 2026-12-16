import * as turf from '@turf/turf';
import {expression, latest} from 'mapbox-gl/dist/style-spec/index.cjs';

import {MAP_SYMBOL_DRAWN_BOUNDS, MAP_SYMBOLS} from './mapSymbology.constants';
import {
  getFramedPointPosition,
  getFramedPointsView,
  getFramedShapes,
  getFramedShapesView,
  getFrameProjection,
  getIconImage,
  getIconRotation,
  getLabel,
  getLabelOffset,
  getLabelOffsetX,
  getLabelText,
  getSymbolImageName,
  getSymbolRotation,
  getTurnedSymbolBounds,
  getUprightLine,
} from './mapSymbology.helpers';

// What the map itself draws: evaluate the Mapbox GL expression for a symbol layout property against a point feature.
// An expression that fails at runtime (comparing an empty field with a number) gives the property's default, as it
// does on the map.
const evaluateOnMap = (mapExpression, property, orientation, otherProperties = {}) => {
  const parsed = expression.createExpression(mapExpression, latest.layout_symbol[property]);
  if (parsed.result !== 'success') throw new Error(JSON.stringify(parsed.value));
  const properties = orientation ? {...otherProperties, orientation} : otherProperties;
  const value = parsed.value.evaluate({zoom: 0}, {properties, type: 'Point'});
  return ['icon-image', 'text-field'].includes(property) && value != null ? value.toString() : value;
};

const ORIENTATIONS = [
  undefined,
  {},
  {type: 'planar_orientation'},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: 0},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: 45},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: 90},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: 45, facing: 'overturned'},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: 95},
  {type: 'planar_orientation', feature_type: 'foliation', dip_direction: 45, dip: 0},
  {type: 'planar_orientation', feature_type: 'foliation', dip_direction: 200, dip: 60, facing: 'overturned'},
  {type: 'planar_orientation', feature_type: 'foliation', dip_direction: 10, dip: 90},
  {type: 'planar_orientation', feature_type: 'contact', strike: 120, dip: 0},
  {type: 'planar_orientation', feature_type: 'contact', strike: 120, dip: 30},
  {type: 'planar_orientation', feature_type: 'contact', strike: 120, dip: 90},
  {type: 'planar_orientation', feature_type: 'shear_zone', strike: 300, dip: 70},
  {type: 'planar_orientation', feature_type: 'shear_zone', strike: 300, dip: 90},
  {type: 'planar_orientation', feature_type: 'fault', strike: 15, dip: 60},
  {type: 'planar_orientation', feature_type: 'dike', strike: 15},
  {type: 'planar_orientation', feature_type: 'fracture', strike: 15, dip: 90},
  {type: 'planar_orientation', feature_type: 'vein', strike: 15, dip: 20},
  {type: 'planar_orientation', feature_type: 'joint', strike: 15, dip: 20},
  {type: 'linear_orientation', feature_type: 'fold_hinge', trend: 250, plunge: 20},
  {type: 'linear_orientation', trend: 250, plunge: 0},
  {type: 'linear_orientation', feature_type: 'bedding', trend: 80, plunge: 30},
  {type: 'linear_orientation'},
  // Fields present but empty, which the map's `has` counts as present
  {type: 'planar_orientation', feature_type: 'bedding', strike: null, dip_direction: 200, dip: 30},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: null, plunge: 0},
  {type: 'planar_orientation', feature_type: 'bedding', strike: 30, dip: null},
  {type: 'planar_orientation', feature_type: 'foliation', strike: 30, dip: 0, facing: null},
  {type: 'linear_orientation', trend: null, plunge: null},
  {type: 'linear_orientation', dip_direction: null, trend: 40, plunge: 10},
];
const ORIENTATION_CASES = ORIENTATIONS.map(orientation => [JSON.stringify(orientation), orientation]);

describe('getSymbolImageName', () => {
  it.each(ORIENTATION_CASES)(
    'picks the image the map draws for %s', (label, orientation) => {
      expect(getSymbolImageName(orientation)).toBe(evaluateOnMap(getIconImage(), 'icon-image', orientation));
    });
});

describe('getSymbolRotation', () => {
  it.each(ORIENTATION_CASES)(
    'turns the symbol as the map does for %s', (label, orientation) => {
      expect(getSymbolRotation(orientation)).toBe(evaluateOnMap(getIconRotation(), 'icon-rotate', orientation));
    });
});

describe('getFrameProjection', () => {
  // A 10 x 5 box fitted into 46 px with 4 px padding scales by 38 / 10
  const toFrame = getFrameProjection([100, 200, 110, 205], 46, 4);

  it('fits the widest side inside the padding, centered', () => {
    expect(toFrame([100, 200])).toEqual([4, 32.5]);
    expect(toFrame([110, 205])).toEqual([42, 13.5]);
  });

  it('turns y to run down the screen', () => {
    expect(toFrame([105, 205])[1]).toBeLessThan(toFrame([105, 200])[1]);
  });

  it('puts a shape with no size at the center', () => {
    expect(getFrameProjection([100, 200, 100, 200], 46, 4)([100, 200])).toEqual([23, 23]);
  });
});

describe('getFramedShapesView', () => {
  // Where [lng, lat] lands in Mapbox's world at a zoom, in screen points: the standard Web Mercator tile math
  const toWorldPoints = ([lng, lat], zoom) => {
    const worldSize = 512 * 2 ** zoom;
    const sinLat = Math.sin(lat * Math.PI / 180);
    return [(lng + 180) / 360 * worldSize, (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * worldSize];
  };
  const getShapes = (spot) => {
    const features = spot.geometry.type === 'GeometryCollection'
      ? spot.geometry.geometries.map(geometry => ({...spot, geometry})) : [spot];
    return getFramedShapes(features, spot);
  };
  const polygon = {
    geometry: {coordinates: [[[-105.2, 39.6], [-105.19, 39.6], [-105.19, 39.605], [-105.2, 39.6]]], type: 'Polygon'},
    properties: {id: 1},
    type: 'Feature',
  };

  it('shows the box the frame fits a polygon to across the frame inside the padding, centered', () => {
    const {center, zoom} = getFramedShapesView(getShapes(polygon), 46, 4);
    const [west, south] = toWorldPoints([-105.2, 39.6], zoom);
    const [east, north] = toWorldPoints([-105.19, 39.605], zoom);
    const [centerX, centerY] = toWorldPoints(center, zoom);
    expect(Math.max(east - west, south - north)).toBeCloseTo(38, 6);
    expect(centerX).toBeCloseTo((west + east) / 2, 6);
    expect(centerY).toBeCloseTo((north + south) / 2, 6);
  });

  it('reads a Spot on an image basemap as Web Mercator meters, as the map does', () => {
    const spot = {
      geometry: {coordinates: [[100, 200], [480, 300]], type: 'LineString'},
      properties: {id: 2, image_basemap: 3},
      type: 'Feature',
    };
    const {zoom} = getFramedShapesView(getShapes(spot), 46, 4);
    expect(380 * 512 * 2 ** zoom / (2 * Math.PI * 6378137)).toBeCloseTo(38, 6);
  });

  it('leaves out the parts of a GeometryCollection with no shape to draw', () => {
    const spot = {
      geometry: {
        geometries: [{coordinates: [0, 0], type: 'Point'}, polygon.geometry],
        type: 'GeometryCollection',
      },
      properties: {id: 4},
      type: 'Feature',
    };
    expect(getFramedShapesView(getShapes(spot), 46, 4)).toEqual(getFramedShapesView(getShapes(polygon), 46, 4));
  });

  it('stops at the deepest zoom Mapbox draws', () => {
    const tinyLine = {
      geometry: {coordinates: [[-105.2, 39.6], [-105.2000001, 39.6]], type: 'LineString'},
      properties: {id: 5},
      type: 'Feature',
    };
    expect(getFramedShapesView(getShapes(tinyLine), 46, 4).zoom).toBe(22);
  });

  it('goes no further out than Mapbox draws the whole world', () => {
    const worldLine = {
      geometry: {coordinates: [[-170, -60], [170, 60]], type: 'LineString'},
      properties: {id: 6},
      type: 'Feature',
    };
    expect(getFramedShapesView(getShapes(worldLine), 46, 4).zoom).toBe(0);
  });

  it('keeps the frame inside the world, as Mapbox does, for a shape past the latitudes Web Mercator reaches', () => {
    const spot = {
      geometry: {coordinates: [[0, 25000000], [100, 25000100]], type: 'LineString'},
      properties: {id: 7, image_basemap: 3},
      type: 'Feature',
    };
    const {center, zoom} = getFramedShapesView(getShapes(spot), 46, 4);
    expect(toWorldPoints(center, zoom)[1]).toBeCloseTo(23, 6);
  });

  it('keeps the frame inside the world for a shape at the South Pole', () => {
    const spot = {
      geometry: {coordinates: [[0, -25000000], [100, -25000100]], type: 'LineString'},
      properties: {id: 8, image_basemap: 3},
      type: 'Feature',
    };
    const {center, zoom} = getFramedShapesView(getShapes(spot), 46, 4);
    expect(toWorldPoints(center, zoom)[1]).toBeCloseTo(512 * 2 ** zoom - 23, 6);
  });
});

describe('getFramedPointPosition', () => {
  const view = {center: [-105.2, 39.6], zoom: 14};
  // Degrees of longitude per screen point at zoom 14
  const degreesPerPoint = 360 / (512 * 2 ** 14);
  const getPoint = (coordinates, properties = {}) => ({
    geometry: {coordinates, type: 'Point'},
    properties: {id: 1, ...properties},
    type: 'Feature',
  });

  it('puts a Spot at the center of the view in the center of the frame', () => {
    const [x, y] = getFramedPointPosition(getPoint([-105.2, 39.6]), view, 46);
    expect(x).toBeCloseTo(23, 6);
    expect(y).toBeCloseTo(23, 6);
  });

  it('puts a Spot east and north of the center right of and above the frame center by its distance on screen', () => {
    const spot = getPoint([-105.2 + 10 * degreesPerPoint, 39.6001]);
    const [x, y] = getFramedPointPosition(spot, view, 46);
    expect(x).toBeCloseTo(33, 6);
    expect(y).toBeLessThan(23);
  });

  it('takes the nearer way round across 180 degrees', () => {
    const spot = getPoint([-179.99 + 5 * degreesPerPoint, 0]);
    const [x] = getFramedPointPosition(spot, {center: [180.01, 0], zoom: 14}, 46);
    expect(x).toBeCloseTo(28, 4);
  });

  it('reads a Spot on an image basemap as Web Mercator meters, as the map does', () => {
    const metersPerPoint = 2 * Math.PI * 6378137 / (512 * 2 ** 14);
    const spot = getPoint([100 - 6 * metersPerPoint, 200], {image_basemap: 3});
    const [x, y] = getFramedPointPosition(spot, {center: turf.toWgs84([100, 200]), zoom: 14}, 46);
    expect(x).toBeCloseTo(17, 6);
    expect(y).toBeCloseTo(23, 6);
  });

  it('places a MultiPoint by its point nearest the center', () => {
    const spot = {
      geometry: {coordinates: [[-105.3, 39.6], [-105.2 - 4 * degreesPerPoint, 39.6]], type: 'MultiPoint'},
      properties: {id: 2},
      type: 'Feature',
    };
    expect(getFramedPointPosition(spot, view, 46)[0]).toBeCloseTo(19, 6);
  });
});

describe('getFramedPointsView', () => {
  const pressView = {center: [-105.2, 39.6], zoom: 14};
  const degreesPerPoint = 360 / (512 * 2 ** 14);   // Of longitude per screen point at zoom 14
  const getPoint = (coordinates, id) => ({geometry: {coordinates, type: 'Point'}, properties: {id}, type: 'Feature'});

  it('keeps the press zoom for points that fit, centered on them', () => {
    const spots = [getPoint([-105.2 + 5 * degreesPerPoint, 39.6], 1), getPoint([-105.2 + 15 * degreesPerPoint, 39.6], 2)];
    const view = getFramedPointsView(spots, pressView, 46, 10);
    expect(view.zoom).toBe(14);
    expect(getFramedPointPosition(spots[0], view, 46)[0]).toBeCloseTo(18, 6);
    expect(getFramedPointPosition(spots[1], view, 46)[0]).toBeCloseTo(28, 6);
  });

  it('centers a single point at the press zoom', () => {
    const spot = getPoint([-105.2 + 30 * degreesPerPoint, 39.6], 1);
    const view = getFramedPointsView([spot], pressView, 46, 10);
    expect(view.zoom).toBe(14);
    expect(getFramedPointPosition(spot, view, 46)[0]).toBeCloseTo(23, 6);
  });

  it('zooms out until points spread wider than the frame fit inside the padding', () => {
    const spots = [getPoint([-105.2 - 40 * degreesPerPoint, 39.6], 1), getPoint([-105.2 + 40 * degreesPerPoint, 39.6], 2)];
    const view = getFramedPointsView(spots, pressView, 46, 10);
    expect(view.zoom).toBeLessThan(14);
    expect(getFramedPointPosition(spots[0], view, 46)[0]).toBeCloseTo(10, 6);
    expect(getFramedPointPosition(spots[1], view, 46)[0]).toBeCloseTo(36, 6);
  });
});

describe('getUprightLine', () => {
  it('keeps a line that reads left to right', () => {
    expect(getUprightLine([[0, 0], [5, 9], [10, 2]])).toEqual([[0, 0], [5, 9], [10, 2]]);
  });

  it('reverses a line that reads right to left', () => {
    expect(getUprightLine([[10, 2], [5, 9], [0, 0]])).toEqual([[0, 0], [5, 9], [10, 2]]);
  });
});

describe('getTurnedSymbolBounds', () => {
  it('has the drawn bounds of every symbol image', () => {
    expect(Object.keys(MAP_SYMBOL_DRAWN_BOUNDS).sort()).toEqual(Object.keys(MAP_SYMBOLS).sort());
  });

  // The lineation arrow runs up from where it is placed, from 90 px above it to 2 px below. Bounds are
  // [left, top, right, bottom].
  it.each([
    [0, [-11, -90, 11, 2]],
    [90, [-2, -11, 90, 11]],
    [180, [-11, -2, 11, 90]],
    [270, [-90, -11, 2, 11]],
  ])('turns a lineation arrow by %i degrees clockwise', (rotation, expected) => {
    const bounds = getTurnedSymbolBounds('lineation_general', rotation);
    expected.forEach((edge, index) => expect(bounds[index]).toBeCloseTo(edge));
  });
});

describe('getLabelText', () => {
  const LABEL_CASES = [undefined, 'name', 'dip', 'dipOrName'].flatMap(labelTypeOn => [
    {name: 'S1'},
    {isSpotNameLabelHidden: true, name: 'S1'},
  ].flatMap(otherProperties => ORIENTATIONS.map(orientation => [
    JSON.stringify({labelTypeOn, ...otherProperties, orientation}), labelTypeOn, otherProperties, orientation,
  ])));

  it.each(LABEL_CASES)('labels the symbol as the map does for %s', (label, labelTypeOn, otherProperties, orientation) => {
    const properties = orientation ? {...otherProperties, orientation} : otherProperties;
    expect(String(getLabelText(properties, labelTypeOn) ?? ''))
      .toBe(evaluateOnMap(getLabel(labelTypeOn), 'text-field', orientation, otherProperties));
  });
});

describe('getLabelOffsetX', () => {
  it.each(ORIENTATION_CASES)(
    'offsets the label as the map does for %s', (label, orientation) => {
      expect([getLabelOffsetX(orientation), 0]).toEqual(evaluateOnMap(getLabelOffset(), 'text-offset', orientation));
    });
});
