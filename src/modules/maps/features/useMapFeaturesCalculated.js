import {Platform} from 'react-native';

import * as turf from '@turf/turf';
import {useSelector} from 'react-redux';

import useMapFeatures from './useMapFeatures';
import {isEmpty} from '../../../shared/helpers';
import useNesting from '../../nesting/useNesting';
import useSpots from '../../spots/useSpots';
import {PRESS_BOX_PADDING, PRESS_BOX_PADDING_PRECISE} from '../maps.constants';
import {getClosestSpotDistanceAndIndex} from '../maps.helpers';
import useMapCoords from '../view/useMapCoords';

const SPOT_LAYERS = ['pointLayerNotSelected', 'lineLayerNotSelected', 'lineLayerNotSelectedDotted',
  'lineLayerNotSelectedDashed', 'lineLayerNotSelectedDotDashed', 'polygonLayerNotSelected',
  'polygonLayerWithPatternNotSelected', 'lineLayerSelected', 'lineLayerSelectedDotted',
  'lineLayerSelectedDashed', 'lineLayerSelectedDotDashed', 'polygonLayerSelected', 'polygonLayerWithPatternSelected'];
// Edit mode draws Spots in read-only datasets on these instead, which exist only while it draws any
const READ_ONLY_SPOT_LAYERS = ['pointLayerReadOnly', 'lineLayerReadOnly', 'polygonLayerReadOnly'];

const useMapFeaturesCalculated = (mapRef) => {
  /* Data Hooks */

  const currentImageBasemap = useSelector(state => state.map.currentImageBasemap);
  const spots = useSelector(state => state.spot.spots);
  const stratSection = useSelector(state => state.map.stratSection);

  const {convertImagePixelsToLatLong, getPressBBox} = useMapCoords();
  const {isSpotOnCurrentMap} = useMapFeatures();
  const {getChildrenGenerationsSpots} = useNesting();
  const {getSpotsByIds} = useSpots();

  /* Internal Functions */

  const getDistancesFromSpot = async (screenPointX, screenPointY, featuresInRect) => {
    const dummyFeature = {
      'type': 'Feature',
      'properties': {},
      'geometry': {
        'type': 'Point',
        'coordinates': [screenPointX, screenPointY],
      },
    };
    const distances = [];
    let screenCoords = [];
    for (let i = 0; i < featuresInRect.length; i++) {
      if (featuresInRect[i].geometry.type === 'Polygon' || featuresInRect[i].geometry.type === 'LineString'
        || featuresInRect[i].geometry.type === 'MultiLineString' || featuresInRect[i].geometry.type === 'MultiPolygon') {
        // trying to get a distance that is closest from the vertices of a polygon or line
        // to the dummy feature with screenX and screenY
        const explodedFeatures = turf.explode(featuresInRect[i]);
        const explodedFeaturesDistancesFromSpot = await getDistancesFromSpot(screenPointX, screenPointY,
          explodedFeatures.features);
        const [distance] = getClosestSpotDistanceAndIndex(explodedFeaturesDistancesFromSpot);
        distances[i] = distance;
      }
      else {
        const eachFeature = JSON.parse(JSON.stringify(featuresInRect[i]));
        screenCoords = await getScreenPoint(eachFeature.geometry.coordinates);
        eachFeature.geometry.coordinates = screenCoords;
        distances[i] = turf.distance(dummyFeature, eachFeature);
      }
    }
    return distances;
  };

  // Get all rendered features within the press box for the given layers. r sets the box padding
  // (r near 0 requires a press directly on the feature; the default gives a comfortable tolerance).
  // Layers not on the map are skipped on web, where naming one makes the whole query return nothing.
  const getFeaturesInBBox = async ([x, y], layers, r = PRESS_BOX_PADDING) => {
    const bbox = getPressBBox([x, y], r);
    const nearFeaturesCollection = Platform.OS === 'web'
      ? mapRef.current.queryRenderedFeatures(bbox, {layers: layers.filter(layer => mapRef.current.getLayer(layer))})
      : await mapRef.current.queryRenderedFeaturesInRect(bbox, null, layers);
    const nearFeatures = Platform.OS === 'web' ? nearFeaturesCollection : nearFeaturesCollection.features;
    if (nearFeatures?.length > 0) console.log('Near features:', nearFeatures);
    return nearFeatures || [];
  };

  // Where [lng, lat] is on screen, as [x, y] screen points
  const getScreenPoint = async (coord) => {
    if (Platform.OS !== 'web') return mapRef.current.getPointInView(coord);
    const {x, y} = mapRef.current.project(coord);
    return [x, y];
  };

  // Get the Spot features within the press box for the given layers. A point counts only if the point itself is in
  // the box: the map finds it anywhere on its symbol or label, which reach well past it.
  // The same point comes back once per measurement, layer and tile, so each place is projected once.
  const getSpotFeaturesInBBox = async ([x, y], layers, r = PRESS_BOX_PADDING) => {
    const nearFeatures = await getFeaturesInBBox([x, y], layers, r);
    const pointKeys = [...new Set(nearFeatures.filter(feature => feature.geometry?.type === 'Point')
      .map(feature => feature.geometry.coordinates.join()))];
    const screenPoints = await Promise.all(pointKeys.map(key => getScreenPoint(key.split(',').map(Number))));
    const pointKeysInBox = new Set(pointKeys.filter((key, index) => {
      const [pointX, pointY] = screenPoints[index];
      return Math.abs(pointX - x) <= r && Math.abs(pointY - y) <= r;
    }));
    return nearFeatures.filter(feature => feature.geometry?.type !== 'Point'
      || pointKeysInBox.has(feature.geometry.coordinates.join()));
  };

  /* Exported Functions */

  // Get a draw feature from the draw layer where the screen was pressed
  const getDrawFeatureAtPress = async (screenPointX, screenPointY) => {
    const nearFeatures = await getFeaturesInBBox([screenPointX, screenPointY], ['pointLayerDraw']);
    if (isEmpty(nearFeatures)) {
      console.log('No draw features near press.');
      return [];
    }
    // Return the vertex closest to the press, not a random one, so it reliably targets the vertex under
    // the finger even when vertices sit close together (e.g. a just-added one).
    const distances = await getDistancesFromSpot(screenPointX, screenPointY, nearFeatures);
    const [, closestIndex] = getClosestSpotDistanceAndIndex(distances);
    const drawFeature = nearFeatures[closestIndex] || [];
    console.log('Got draw feature:', drawFeature);
    return drawFeature;
  };

  // Get Spots within (points) or intersecting (line or polygon) the drawn polygon
  const getLassoedSpots = (features, drawnPolygon) => {
    let selectedSpots = [];
    try {
      if (!drawnPolygon || !drawnPolygon.geometry || !drawnPolygon.geometry.coordinates?.length) {
        return [];
      }
      let selectedFeaturesIds = [];
      features.forEach((feature) => {
        if (feature.geometry.type !== 'GeometryCollection' && (turf.booleanWithin(feature, drawnPolygon)
          || (feature.geometry.type === 'LineString' && turf.lineIntersect(feature, drawnPolygon).features.length > 0)
          || (feature.geometry.type === 'Polygon' && turf.booleanOverlap(feature, drawnPolygon)))) {
          selectedFeaturesIds.push(feature.properties.id);
        }
      });
      let selectedSpotsIds = [...new Set(selectedFeaturesIds)]; // Remove duplicate ids
      selectedSpots = getSpotsByIds(selectedSpotsIds);

      // Get Nested children and add to selected Ids
      selectedSpots.forEach((spot) => {
        const children = getChildrenGenerationsSpots(spot, 10).flat();
        const childrenIds = children.map(child => child.properties.id);
        selectedSpotsIds.push(...childrenIds);
        console.log('selectedFeaturesIds', selectedFeaturesIds);
      });
      selectedSpotsIds = [...new Set(selectedSpotsIds)]; // Remove duplicate ids
      selectedSpots = getSpotsByIds(selectedSpotsIds);
    }
    catch (err) {
      console.error('Error getting Spots within or intersecting the drawn polygon', err);
    }
    //console.log('Spots in given polygon:', selectedSpots);
    return selectedSpots;
  };

  // Get one feature at the press, chosen at random when several overlap (user zooms in to narrow it).
  const getRandomFeatureInBBox = async ([x, y], layers) => {
    const nearFeatures = await getFeaturesInBBox([x, y], layers);
    const randomIndex = Math.floor(Math.random() * nearFeatures.length);
    return Promise.resolve(nearFeatures[randomIndex] || []);
  };

  // Get the Spot where screen was pressed. A rendered feature need not be a saved Spot - the second half of a line
  // split in Edit mode is not saved until Save, and the map trails a deleted Spot by a render - so fall back to
  // the feature itself. Read the Spots directly: getSpotById would report each of these as a missing Spot. One is
  // chosen at random when several overlap (user zooms in to narrow it).
  const getSpotAtPress = async (screenPointX, screenPointY) => {
    const nearFeatures = await getSpotFeaturesInBBox([screenPointX, screenPointY], SPOT_LAYERS);
    const featureAtPress = nearFeatures[Math.floor(Math.random() * nearFeatures.length)];
    const spotAtPress = featureAtPress?.properties?.id ? spots[featureAtPress.properties.id] || featureAtPress
      : {};
    if (isEmpty(spotAtPress)) console.log('No spots near press.');
    else console.log('Got spot at press:', spotAtPress);
    return Promise.resolve(...[spotAtPress]);
  };

  // Get every Spot overlapping the press, deduped and scoped to the current map, for the caller to
  // disambiguate - vs getSpotAtPress (one random Spot) or getSpotsInBoundingBox (adds nested children).
  // isPreciseHit shrinks the box so only a Spot directly under the press matches (e.g. Macrostrat).
  const getSpotsAtPress = async (screenPointX, screenPointY, isPreciseHit = false) => {
    const spotsAtPress = await getSpotsNearPress(screenPointX, screenPointY,
      isPreciseHit ? PRESS_BOX_PADDING_PRECISE : PRESS_BOX_PADDING);
    console.log('Got Spots at press:', spotsAtPress);
    return spotsAtPress;
  };

  // Get Spots within an axis-aligned map-extent bounding box given as two opposite corners in any
  // order: bbox = [cornerA lng, cornerA lat, cornerB lng, cornerB lat] (normalized below).
  // Uses a cheap coordinate range check for Point Spots (the common case) and only falls back to
  // the heavier turf checks for line/polygon geometries. Mirrors getLassoedSpots' nested-children
  // expansion so the results match, while avoiding a turf.booleanWithin call per Point Spot.
  const getSpotsInBoundingBox = (features, bbox) => {
    let selectedSpots = [];
    try {
      if (isEmpty(features) || !bbox || bbox.length < 4) return [];
      // Normalize corners so the range check is correct regardless of the order the map SDK returns
      // bounds in: mapbox-gl (web) returns SW→NE while @rnmapbox (native) returns NE→SW.
      const minLng = Math.min(bbox[0], bbox[2]);
      const maxLng = Math.max(bbox[0], bbox[2]);
      const minLat = Math.min(bbox[1], bbox[3]);
      const maxLat = Math.max(bbox[1], bbox[3]);
      const bboxPoly = turf.bboxPolygon([minLng, minLat, maxLng, maxLat]);
      let selectedFeaturesIds = [];
      features.forEach((feature) => {
        const geometryType = feature.geometry?.type;
        if (geometryType === 'Point') {
          const [lng, lat] = feature.geometry.coordinates;
          if (lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat) {
            selectedFeaturesIds.push(feature.properties.id);
          }
        }
        else if (geometryType && geometryType !== 'GeometryCollection' && (turf.booleanWithin(feature, bboxPoly)
          || (geometryType === 'LineString' && turf.lineIntersect(feature, bboxPoly).features.length > 0)
          || (geometryType === 'Polygon' && turf.booleanOverlap(feature, bboxPoly)))) {
          selectedFeaturesIds.push(feature.properties.id);
        }
      });
      let selectedSpotsIds = [...new Set(selectedFeaturesIds)]; // Remove duplicate ids
      selectedSpots = getSpotsByIds(selectedSpotsIds);

      // Get nested children and add to selected Ids
      selectedSpots.forEach((spot) => {
        const children = getChildrenGenerationsSpots(spot, 10).flat();
        const childrenIds = children.map(child => child.properties.id);
        selectedSpotsIds.push(...childrenIds);
      });
      selectedSpotsIds = [...new Set(selectedSpotsIds)]; // Remove duplicate ids
      selectedSpots = getSpotsByIds(selectedSpotsIds);
    }
    catch (err) {
      console.error('Error getting Spots within the bounding box', err);
    }
    return selectedSpots;
  };

  // Get every Spot drawn within r screen points of the press, a point by the point itself, deduped and scoped to the
  // current map. Returns the stored Spots: the rendered features are clipped at tile seams and simplified.
  // isIncludingReadOnly adds the read-only layers.
  const getSpotsNearPress = async (screenPointX, screenPointY, r, isIncludingReadOnly = false) => {
    const layers = isIncludingReadOnly ? [...SPOT_LAYERS, ...READ_ONLY_SPOT_LAYERS] : SPOT_LAYERS;
    const nearFeatures = await getSpotFeaturesInBBox([screenPointX, screenPointY], layers, r);
    // queryRenderedFeatures returns the same Spot multiple times (across layers and tile seams), so dedupe.
    const spotsIds = [...new Set(nearFeatures.map(feature => feature?.properties?.id).filter(id => id != null))];
    return getSpotsByIds(spotsIds).filter(isSpotOnCurrentMap);
  };

  // This method is required when the draw features at press returns empty
  // We explode the features and identify the closest vertex from the screen point (x,y) on the spot
  // returns an array of vertex and its index.
  const identifyClosestVertexOnSpotPress = async (spotFound, screenPointX, screenPointY, spotsEdited) => {
    let editedSpot = spotsEdited.find(spot => spot.properties.id === spotFound.properties.id);
    spotFound = editedSpot ? editedSpot : spotFound;
    let spotFoundCopy = JSON.parse(JSON.stringify(spotFound));
    if (currentImageBasemap || stratSection) spotFoundCopy = convertImagePixelsToLatLong(spotFoundCopy);
    const explodedFeatures = turf.explode(spotFoundCopy).features;
    const distances = await getDistancesFromSpot(screenPointX, screenPointY, explodedFeatures);
    const [distance, closestVertexIndex] = getClosestSpotDistanceAndIndex(distances);
    // In case of imagebasemap, return the original non-converted vertex
    if (currentImageBasemap || stratSection) {
      return [turf.explode(spotFound).features[closestVertexIndex], closestVertexIndex];
    }
    else return [explodedFeatures[closestVertexIndex], closestVertexIndex];
  };

  return {
    getDrawFeatureAtPress,
    getLassoedSpots,
    getRandomFeatureInBBox,
    getSpotAtPress,
    getSpotsAtPress,
    getSpotsInBoundingBox,
    getSpotsNearPress,
    identifyClosestVertexOnSpotPress,
  };
};

export default useMapFeaturesCalculated;
