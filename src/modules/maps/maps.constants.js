import {GLYPHS_URL} from './glyphs/glyphs.constants';
import {STRABO_APIS} from '../../services/network/urls.constants';
import {PRIMARY_ACCENT_COLOR} from '../../shared/styles.constants';
import config from '../../utils/config';

export const LATITUDE = 39.828175;      // Geographic center of US;
export const LONGITUDE = -98.5795;      // Geographic center of US;
export const GEO_LAT_LNG_PROJECTION = 'EPSG:4326';
export const PIXEL_PROJECTION = 'EPSG:3857';
export const UTM_MAX_LATITUDE = 84;     // UTM is only defined from 80 degrees S to 84 degrees N;
export const UTM_MIN_LATITUDE = -80;    // outside that the polar stereographic (UPS) grid is used instead
export const ZOOM = 14;                 // Default zoom for geographic map and image basemaps
export const ZOOM_STRAT_SECTION = 18;   // Default zoom for strat sections

// Share of the visible map a default line or polygon spans when a Spot is Set in Current View. Sized from the view
// rather than a real world distance because an image basemap and a strat section have no real world scale - their
// coordinates are pixels, an image basemap's running to thousands where a strat section's run to tens.
export const DEFAULT_GEOM_VIEW_SHARE = 0.25;

// ms to wait for the map viewport to settle (menu close / project load) before fitting to
// the extent of Spots — fitBounds is dropped if issued mid-relayout on iOS. See issue #892.
export const SPOTS_EXTENT_ZOOM_DELAY = 500;

// Getting the current location watches the GPS instead of taking the first fix, which is often a cached or
// cell/Wi-Fi fix kilometers off while the GPS warms up. See issue #1012.
export const LOCATION_ACCURACY_TARGET = 20;   // m - take the first fix at least this accurate
export const LOCATION_MAX_FIX_AGE = 5000;     // ms - ignore fixes older than this when the request starts
export const LOCATION_SETTLE_TIME = 15000;    // ms - after this, take the most accurate fix so far
export const LOCATION_TIMEOUT = 30000;        // ms - give up if there is no fix at all by then

// Half-width (DIP) of the press box for finding Spots/vertices under the finger; _PRECISE requires
// a press directly on the feature (e.g. Macrostrat).
export const PRESS_BOX_PADDING = 10;
export const PRESS_BOX_PADDING_PRECISE = 1;

// Which Spot a press on several means, first to last. Points are drawn over lines and lines over polygons, and the
// larger feature can still be pressed away from the smaller one.
export const GEOMETRY_TYPES_BY_PRESS_PRIORITY = [
  ['Point', 'MultiPoint'],
  ['LineString', 'MultiLineString'],
  ['Polygon', 'MultiPolygon'],
];

// Marks a button that saves a map to the device for offline use
export const DOWNLOAD_ICON = {color: PRIMARY_ACCENT_COLOR, name: 'cloud-download-outline', type: 'ionicon'};

export const MAPBOX_TOKEN = config.get('mapbox_access_token');

export const MAP_MODES = {
  VIEW: 'view',
  DRAW: {
    POINT: 'point',
    LINE: 'line',
    POLYGON: 'polygon',
    FREEHANDPOLYGON: 'freehandpolygon',
    FREEHANDLINE: 'freehandline',
    POINTLOCATION: 'pointLocation',
    MEASURE: 'measure',
  },
  EDIT: 'edit',
  INTERVAL_DRAG: 'intervalDrag',
};

// The one place every map that is not a map of somewhere is shown at in a list, as [zoom, x, y] - the Dakota
// hogback southwest of Denver. The default basemaps ship a bundled tile of it (see MapThumbnail), and a Mapbox
// style, being a way of drawing the whole world rather than a map of one area, is drawn at the same tile. Telling
// those apart is a question of how each draws a place, so the list shows them all the same one.
export const THUMBNAIL_TILE = [12, 851, 1556];

// Mapbox Topo, the basemap put back whenever no other is picked
export const DEFAULT_BASEMAP_ID = 'mapbox.outdoors';

export const DEFAULT_MAPS = [
  {
    title: 'Mapbox Topo',
    id: DEFAULT_BASEMAP_ID,
    source: 'strabospot_mapbox',
  }, {
    title: 'Mapbox Satellite',
    id: 'mapbox.satellite',
    source: 'strabospot_mapbox',
  }, {
    title: 'OSM Streets',
    id: 'osm',
    source: 'osm',
  }, {
    title: 'Geology from Macrostrat',
    id: 'macrostrat',
    source: 'macrostrat',
  }, {
    title: 'USGS Hillshade',
    id: 'usgs.hillshade',
    source: 'strabospot_usgs_hillshade',
  }];

export const MAP_PROVIDERS = {
  mapbox_classic: {
    attributions: '© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.',
    credits: ['Mapbox', 'OpenStreetMap'],
    imageType: 'png',
    mime: 'image/png',
    tilePath: '/{z}/{x}/{y}.png',
    url: ['https://api.mapbox.com/v4/'],
  },
  mapbox_styles: {
    attributions: '© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.',
    credits: ['Mapbox', 'OpenStreetMap'],
    mime: 'image/png',
    tilePath: '/tiles/256/{z}/{x}/{y}',
    url: ['https://api.mapbox.com/styles/v1/'],
    // maxZoom: 20,
  },
  osm: {
    attributions: '© <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.',
    credits: ['OpenStreetMap'],
    imageType: 'png',
    mime: 'image/png',
    tilePath: '{z}/{x}/{y}.png',
    url: [
      'https://a.tile.openstreetmap.org/',
      'https://b.tile.openstreetmap.org/',
      'https://c.tile.openstreetmap.org/',
    ],
    maxZoom: 16,                  // http://wiki.openstreetmap.org/wiki/Zoom_levels
  },
  macrostrat: {
    attributions: '© <a href="https://macrostrat.org/#about">macrostrat</a>',
    credits: ['Macrostrat'],
    imageType: 'png',
    mime: 'image/png',
    tilePath: '/{z}/{x}/{y}.png',
    url: ['https://tiles.strabospot.org/v5/'],
  },
  strabospot_mapbox: {
    attributions: '© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.',
    credits: ['Mapbox', 'OpenStreetMap'],
    imageType: 'png',
    mime: 'image/png',
    tilePath: '/{z}/{x}/{y}.png',
    url: ['https://tiles.strabospot.org/v5/'],
    maxZoom: 19,                   // https://www.mapbox.com/help/define-mapbox-satellite/
  },
  strabospot_mymaps: {
    attributions: '<a href="https://www.strabospot.org">StraboSpot Contributed</a>',
    // The maps here are contributed by StraboSpot's users, who keep whatever rights they hold in them. StraboSpot
    // serves the tiles and claims no copyright of its own, so it is named as a source rather than a rights holder.
    contributedVia: 'StraboSpot',
    imageType: 'png',
    mime: 'image/png',
    tilePath: '{z}/{x}/{y}.png',
    url: [STRABO_APIS.MY_MAPS_TILES],
    maxZoom: 25,
  },
  strabospot_usgs_hillshade: {
    attributions: '© <a href="https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer">The USGS 3D Elevation Program (3DEP) Bare Earth DEM Dynamic Service</a>',
    credits: ['USGS 3DEP'],
    imageType: 'png',
    mime: 'image/png',
    tilePath: '/{z}/{x}/{y}.png',
    url: ['https://tiles.strabospot.org/v5/'],
  },
};

export const BASEMAPS = DEFAULT_MAPS.map((map) => {
  const tileUrl = map.source === 'osm' ? MAP_PROVIDERS[map.source].url[0] + MAP_PROVIDERS[map.source].tilePath
    : MAP_PROVIDERS[map.source].url[0] + map.id + MAP_PROVIDERS[map.source].tilePath;
  map.version = 8;
  map.sources = {
    [map.id]: {
      type: 'raster',
      tiles: [tileUrl],
      tileSize: 256,
      attribution: MAP_PROVIDERS[map.source].attributions,
    },
  };
  map.glyphs = GLYPHS_URL;
  map.layers = [{
    id: map.id,
    type: 'raster',
    source: map.id,
    minzoom: 0,
  }];
  return map;
});
// console.log('BASEMAPS', BASEMAPS);

export const BACKGROUND = {
  title: 'Background',
  id: 'background',
  glyphs: GLYPHS_URL,
  sources: {},
  layers: [{
    id: 'background',
    type: 'background',
    paint: {'background-color': '#ffffff'},
    layerIndex: 0,
  }],
  version: 8,
};

export const STEREONET_HEADERS = [
  'No.',
  'Type',
  'Structure',
  'Color',
  'Trd/Strk',
  'Plg/Dip',
  'Longitude',
  'Latitude',
  'Horiz ± m',
  'Elevation',
  'Elev ± m',
  'Time',
  'Day',
  'Month',
  'Year',
  'Notes', //Everything below 'Notes' is new for v4 of Stereonet
  'Checked',
  'Strabo Type',
  'Strabo Quality',
  'Strabo Plane Detail',
  'Strabo Plane Addl Detail',
  'Plane Thickness',
  'Plane Length',
  'Geologist',
  'UnixTimeStamp',
  'ModifiedTimeStamp',
  'Associated Obs',
  'Method',
];

export const LAYER_IDS_NOT_SELECTED = ['polygonLayerNotSelected', 'polygonLayerWithPatternNotSelected',
  'polygonLayerNotSelectedBorder', 'polygonLabelLayerNotSelected', 'lineLayerNotSelected',
  'lineLayerNotSelectedDotted', 'lineLayerNotSelectedDashed', 'lineLayerNotSelectedDotDashed',
  'lineLabelLayerNotSelected', 'pointLayerNotSelected'];

export const LAYER_IDS_SELECTED = ['polygonLayerSelected', 'polygonLayerWithPatternSelected',
  'polygonLayerSelectedBorder', 'polygonLabelLayerSelected', 'lineLayerSelected', 'lineLayerSelectedDotted',
  'lineLayerSelectedDashed', 'lineLayerSelectedDotDashed', 'lineLabelLayerSelected', 'pointLayerSelectedHalo'];

