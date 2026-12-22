import * as turf from '@turf/turf';

import {
  addVertexToLine,
  addVertexToPolygon,
  deleteVertexFromGeometry,
  extendLineAtEndpoint,
  getFeatureWithNewVertex,
  getScreenExtent,
  getScreenPolygonWidth,
  getSnappedCoord,
  splitLineAtVertex,
  thinCoordsByDistance,
  thinCoordsByPixels,
} from './editing.helpers';

// Characterization tests: these pin the CURRENT behavior of the pure geometry helpers
// (bugs and quirks included) so a later refactor of useMapEditVertex / useMapDraw can be shown to
// preserve behavior. They are intentionally assertion-heavy on structure, not prose.

describe('addVertexToLine', () => {
  it('inserts the nearest point into the line and returns [line, newPointOnLine]', () => {
    const line = turf.lineString([[0, 0], [10, 0]]);
    const newVertex = turf.point([5, 0.0001]);

    const [returnedLine, newPointOnLine] = addVertexToLine(line, newVertex);

    // Vertex inserted between the two endpoints -> 3 coordinates
    expect(returnedLine.geometry.coordinates).toHaveLength(3);
    const [mx, my] = returnedLine.geometry.coordinates[1];
    expect(mx).toBeCloseTo(5, 3);
    expect(my).toBeCloseTo(0, 3);

    // nearestPointOnLine reports the segment index it was inserted after
    expect(newPointOnLine.properties.index).toBe(0);
  });

  it('does not mutate the input line (deep-copies first)', () => {
    const line = turf.lineString([[0, 0], [10, 0]]);
    const [returnedLine] = addVertexToLine(line, turf.point([5, 0.0001]));

    // A new feature is returned and the original is left untouched
    expect(returnedLine).not.toBe(line);
    expect(line.geometry.coordinates).toHaveLength(2);
  });
});

describe('addVertexToPolygon', () => {
  it('inserts the nearest point into the ring and returns [newPolygon, nearestPointOnLine]', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
    const newVertex = turf.point([5, 0.0001]);

    const [newPolygon, nearestPointOnLine] = addVertexToPolygon(polygon, newVertex);

    // Ring grew from 5 to 6 coordinates, new vertex on the bottom edge (segment 0)
    expect(newPolygon.geometry.coordinates[0]).toHaveLength(6);
    expect(nearestPointOnLine.properties.index).toBe(0);
    const [ix, iy] = newPolygon.geometry.coordinates[0][1];
    expect(ix).toBeCloseTo(5, 3);
    expect(iy).toBeCloseTo(0, 3);
  });

  it('does not mutate the input polygon (deep-copies first)', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
    addVertexToPolygon(polygon, turf.point([5, 0.0001]));

    expect(polygon.geometry.coordinates[0]).toHaveLength(5);
  });
});

describe('deleteVertexFromGeometry', () => {
  it('removes a middle vertex from a line with more than 2 vertices', () => {
    const line = turf.lineString([[0, 0], [5, 0], [10, 0]]);

    const [updatedLine, isModified] = deleteVertexFromGeometry(line, [1]);

    expect(isModified).toBe(true);
    expect(updatedLine.geometry.coordinates).toEqual([[0, 0], [10, 0]]);
    // Input left untouched
    expect(line.geometry.coordinates).toEqual([[0, 0], [5, 0], [10, 0]]);
  });

  it('does nothing to a 2-vertex line (must keep more than 2)', () => {
    const line = turf.lineString([[0, 0], [10, 0]]);

    const [updatedLine, isModified] = deleteVertexFromGeometry(line, [0]);

    expect(isModified).toBe(false);
    expect(updatedLine.geometry.coordinates).toEqual([[0, 0], [10, 0]]);
  });

  it('removes a non-first vertex from a polygon with more than 4 ring positions', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);

    const [updatedPolygon, isModified] = deleteVertexFromGeometry(polygon, [1]);

    expect(isModified).toBe(true);
    expect(updatedPolygon.geometry.coordinates[0]).toEqual([[0, 0], [10, 10], [0, 10], [0, 0]]);
    // Input left untouched
    expect(polygon.geometry.coordinates[0]).toEqual([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]);
  });

  it('re-closes the ring when the first polygon position is removed', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);

    const [updatedPolygon, isModified] = deleteVertexFromGeometry(polygon, [0]);

    expect(isModified).toBe(true);
    const ring = updatedPolygon.geometry.coordinates[0];
    // First position [0,0] removed; ring's last position updated to the new first ([10,0]).
    expect(ring).toEqual([[10, 0], [10, 10], [0, 10], [10, 0]]);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
  });

  it('does nothing to a triangle polygon (must keep more than 4 ring positions)', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [5, 10], [0, 0]]]);

    const [updatedPolygon, isModified] = deleteVertexFromGeometry(polygon, [1]);

    expect(isModified).toBe(false);
    expect(updatedPolygon.geometry.coordinates[0]).toEqual([[0, 0], [10, 0], [5, 10], [0, 0]]);
  });
});

describe('extendLineAtEndpoint', () => {
  it('duplicates the first endpoint into a new feature and inserts the copy at the start', () => {
    const line = turf.lineString([[0, 0], [10, 0]]);

    const {updatedFeature, newVertexCoord, newVertexIndex} = extendLineAtEndpoint(line, [0]);

    expect(newVertexCoord).toEqual([0, 0]);
    expect(newVertexIndex).toBe(0);
    expect(updatedFeature.geometry.coordinates).toEqual([[0, 0], [0, 0], [10, 0]]);
    // Input left untouched
    expect(line.geometry.coordinates).toEqual([[0, 0], [10, 0]]);
  });

  it('duplicates the last endpoint into a new feature and appends the copy at the end', () => {
    const line = turf.lineString([[0, 0], [10, 0]]);

    const {updatedFeature, newVertexCoord, newVertexIndex} = extendLineAtEndpoint(line, [1]);

    expect(newVertexCoord).toEqual([10, 0]);
    expect(newVertexIndex).toBe(2);
    expect(updatedFeature.geometry.coordinates).toEqual([[0, 0], [10, 0], [10, 0]]);
    // Input left untouched
    expect(line.geometry.coordinates).toEqual([[0, 0], [10, 0]]);
  });

  it('returns null and leaves the line untouched when the vertex is not an endpoint', () => {
    const line = turf.lineString([[0, 0], [5, 0], [10, 0]]);

    const result = extendLineAtEndpoint(line, [1]);

    expect(result).toBeNull();
    expect(line.geometry.coordinates).toEqual([[0, 0], [5, 0], [10, 0]]);
  });

  it('returns null for a non-LineString feature', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [10, 10], [0, 0]]]);

    expect(extendLineAtEndpoint(polygon, [0])).toBeNull();
  });
});

describe('getScreenExtent', () => {
  it('returns the larger of the two bounding-box dimensions', () => {
    expect(getScreenExtent([[0, 0], [300, 0], [300, 40]])).toBe(300);
  });

  it('stays small for an accidental tap-drag, so it falls under any sane threshold', () => {
    expect(getScreenExtent([[0, 0], [3, 2], [5, 4]])).toBe(5);
  });

  it('reports the long dimension of a deliberate straight line, not its flat one', () => {
    expect(getScreenExtent([[0, 0], [150, 1], [300, 0]])).toBe(300);
  });

  it('reports the long dimension when the line is tall rather than wide', () => {
    expect(getScreenExtent([[0, 0], [1, 150], [0, 300]])).toBe(300);
  });

  it('returns 0 for too few points to form a stroke', () => {
    expect(getScreenExtent([[0, 0]])).toBe(0);
    expect(getScreenExtent(undefined)).toBe(0);
  });
});

describe('getScreenPolygonWidth', () => {
  it('returns half the side for a square, so a 20px square measures 10', () => {
    expect(getScreenPolygonWidth([[0, 0], [20, 0], [20, 20], [0, 20]])).toBe(10);
  });

  it('is near zero for a stroke retraced 2px away, though it encloses 600px2 of area', () => {
    const out = Array.from({length: 61}, (_, i) => [i * 5, 0]);
    const back = Array.from({length: 61}, (_, i) => [(60 - i) * 5, 2]);
    expect(getScreenPolygonWidth([...out, ...back])).toBeCloseTo(2, 0);
  });

  it('stays low across several passes over the same line', () => {
    const stroke = [];
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i <= 60; i++) stroke.push([(pass % 2 ? 60 - i : i) * 5, pass * 6]);
    }
    expect(getScreenPolygonWidth(stroke)).toBeLessThan(6);
  });

  it('keeps a deliberately thin strip well above a sliver', () => {
    expect(getScreenPolygonWidth([[0, 0], [200, 0], [200, 15], [0, 15]])).toBeGreaterThan(13);
  });

  it('handles a closed ring, which is what turf.polygon hands the tap-to-place path', () => {
    expect(getScreenPolygonWidth([[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]])).toBe(10);
  });

  it('is the same regardless of winding direction', () => {
    expect(getScreenPolygonWidth([[0, 10], [10, 10], [10, 0], [0, 0]])).toBe(5);
  });

  it('returns 0 for fewer than 3 points', () => {
    expect(getScreenPolygonWidth([[0, 0], [10, 10]])).toBe(0);
    expect(getScreenPolygonWidth([])).toBe(0);
  });

  it('returns 0 rather than dividing by zero when every point is identical', () => {
    expect(getScreenPolygonWidth([[5, 5], [5, 5], [5, 5]])).toBe(0);
  });
});

describe('getSnappedCoord', () => {
  const tolerance = [0.001, 0]; // paired with a press at the origin, a tolerance of 0.001 degrees
  const line = turf.lineString([[-0.01, 0.0005], [0.0002, 0.0005], [0.01, 0.0005]]);

  it('snaps onto a vertex in range, returning the vertex itself', () => {
    expect(getSnappedCoord([0, 0], tolerance, [line])).toEqual([0.0002, 0.0005]);
  });

  it('prefers a vertex in range over a nearer edge', () => {
    const farVertexLine = turf.lineString([[-0.01, 0.0002], [0.0008, 0.0002], [0.01, 0.0002]]);
    expect(getSnappedCoord([0, 0], tolerance, [farVertexLine])).toEqual([0.0008, 0.0002]);
  });

  it('snaps onto the nearest edge when no vertex is in range', () => {
    const edgeOnlyLine = turf.lineString([[-0.01, 0.0005], [0.01, 0.0005]]);
    const [lng, lat] = getSnappedCoord([0, 0], tolerance, [edgeOnlyLine]);
    expect(lng).toBeCloseTo(0, 9);
    expect(lat).toBeCloseTo(0.0005, 9);
  });

  it('snaps onto a polygon edge', () => {
    const polygon = turf.polygon([[[0.0005, -0.01], [0.01, -0.01], [0.01, 0.01], [0.0005, 0.01], [0.0005, -0.01]]]);
    const [lng, lat] = getSnappedCoord([0, 0], tolerance, [polygon]);
    expect(lng).toBeCloseTo(0.0005, 9);
    expect(lat).toBeCloseTo(0, 9);
  });

  it('snaps onto a point', () => {
    expect(getSnappedCoord([0, 0], tolerance, [turf.point([0, -0.0003])])).toEqual([0, -0.0003]);
  });

  it('picks the closest of several vertices in range', () => {
    const points = [turf.point([0.0009, 0]), turf.point([0, 0.0004]), turf.point([-0.0006, 0])];
    expect(getSnappedCoord([0, 0], tolerance, points)).toEqual([0, 0.0004]);
  });

  it('returns the coord unchanged when nothing is in range', () => {
    const coord = [0, 0];
    expect(getSnappedCoord(coord, tolerance, [turf.point([0.002, 0])])).toBe(coord);
    expect(getSnappedCoord(coord, tolerance, [])).toBe(coord);
  });
});

describe('splitLineAtVertex', () => {
  it('slices a line into two features that meet at the added vertex', () => {
    const line = turf.lineString([[0, 0], [5, 0], [10, 0]]);
    const vertexAdded = turf.point([5, 0]);

    const [lineSplit1, lineSplit2] = splitLineAtVertex(line, vertexAdded);

    expect(turf.getType(lineSplit1)).toBe('LineString');
    expect(turf.getType(lineSplit2)).toBe('LineString');

    const coords1 = lineSplit1.geometry.coordinates;
    const coords2 = lineSplit2.geometry.coordinates;
    // First segment runs start -> vertex, second runs vertex -> end.
    expect(coords1[0]).toEqual([0, 0]);
    expect(coords1[coords1.length - 1][0]).toBeCloseTo(5, 6);
    expect(coords2[0][0]).toBeCloseTo(5, 6);
    expect(coords2[coords2.length - 1]).toEqual([10, 0]);
  });

  // For a point past either end, the vertex added is exactly that endpoint, and cutting there leaves a half with no
  // length
  it.each([
    ['start', [-1, 0]],
    ['end', [11, 0]],
  ])('refuses to cut at the %s of the line', (end, pressCoord) => {
    const line = turf.lineString([[0, 0], [5, 0.1], [10, 0]]);
    const [lineWithVertex, vertexAdded] = getFeatureWithNewVertex(turf.point(pressCoord), line);

    expect(splitLineAtVertex(lineWithVertex, vertexAdded)).toBeNull();
  });

  it('refuses to cut where the rest of the line is one repeated point', () => {
    const line = turf.lineString([[0, 0], [10, 0], [10, 0]]);

    expect(splitLineAtVertex(line, turf.point([10, 0]))).toBeNull();
  });
});

describe('getFeatureWithNewVertex', () => {
  it('adds a vertex to a LineString at the pressed native coordinate', () => {
    const line = turf.lineString([[0, 0], [10, 0]]);
    const e = turf.point([5, 0.0001]);

    const [updatedFeature, newVertex] = getFeatureWithNewVertex(e, line);

    expect(turf.getType(updatedFeature)).toBe('LineString');
    expect(updatedFeature.geometry.coordinates).toHaveLength(3);
    expect(newVertex.geometry.coordinates[0]).toBeCloseTo(5, 3);
  });

  it('adds a vertex to a Polygon ring at the pressed native coordinate', () => {
    const polygon = turf.polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
    const e = turf.point([5, 0.0001]);

    const [updatedFeature, newVertex] = getFeatureWithNewVertex(e, polygon);

    expect(turf.getType(updatedFeature)).toBe('Polygon');
    expect(updatedFeature.geometry.coordinates[0]).toHaveLength(6);
    expect(newVertex.geometry.coordinates[0]).toBeCloseTo(5, 3);
  });
});

describe('thinCoordsByDistance', () => {
  it('returns coords unchanged when minMeters is falsy', () => {
    const coords = [[0, 0], [0, 1], [0, 2]];
    expect(thinCoordsByDistance(coords, 0)).toBe(coords);
  });

  it('returns coords unchanged when there are fewer than 3 points', () => {
    const coords = [[0, 0], [0, 5]];
    expect(thinCoordsByDistance(coords, 1)).toBe(coords);
  });

  it('always keeps the first and last points', () => {
    const coords = [[0, 0], [0, 0.00001], [0, 0.00002], [0, 5]];
    const thinned = thinCoordsByDistance(coords, 1000);
    expect(thinned[0]).toEqual([0, 0]);
    expect(thinned[thinned.length - 1]).toEqual([0, 5]);
  });

  it('drops intermediate points closer than minMeters to the last kept point', () => {
    // ~111 m per 0.001 deg latitude; keep points at least ~5 km apart.
    const coords = [[0, 0], [0, 0.001], [0, 0.05], [0, 0.051], [0, 0.1]];
    const thinned = thinCoordsByDistance(coords, 5000);
    expect(thinned).toEqual([[0, 0], [0, 0.05], [0, 0.1]]);
  });
});

describe('thinCoordsByPixels', () => {
  it('returns coords unchanged when minPixels is falsy', () => {
    const coords = [[0, 0], [1, 1], [2, 2]];
    expect(thinCoordsByPixels(coords, 0)).toBe(coords);
  });

  it('returns coords unchanged when there are fewer than 3 points', () => {
    const coords = [[0, 0], [10, 10]];
    expect(thinCoordsByPixels(coords, 5)).toBe(coords);
  });

  it('always keeps the first and last points', () => {
    const coords = [[0, 0], [1, 0], [2, 0], [100, 0]];
    const thinned = thinCoordsByPixels(coords, 50);
    expect(thinned[0]).toEqual([0, 0]);
    expect(thinned[thinned.length - 1]).toEqual([100, 0]);
  });

  it('drops intermediate points closer than minPixels to the last kept point', () => {
    const coords = [[0, 0], [3, 0], [10, 0], [12, 0], [20, 0]];
    const thinned = thinCoordsByPixels(coords, 10);
    expect(thinned).toEqual([[0, 0], [10, 0], [20, 0]]);
  });
});
