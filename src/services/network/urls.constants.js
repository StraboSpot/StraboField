const account = '/account';
const rockdSpotConversion = 'https://dev.macrostrat.org/api/v3/dev/convert/field-site?in=spot&out=checkin&bulk=false';
const rockdLogin = 'https://dev.rockd.org/login';
const rockdCheckIn = 'https://dev.rockd.org/api/v2/protected/checkin';
const rockdCheckIns = 'https://dev.rockd.org/api/v2/protected/checkins';
const rockdPhotos = 'https://dev.rockd.org/api/v2/protected/photos';
const rockdRedirectUri = 'strabofield://macrostrat/login';
const straboSpotAPI = 'https://strabospot.org';
const tilehost = 'https://tiles.strabospot.org';

// StraboField
const straboDB = straboSpotAPI + '/db';

// Images
const straboImage = straboSpotAPI + '/db/image/';
const straboProfileImage = straboSpotAPI + '/db/profileimage/';
const straboPublicImage = straboSpotAPI + '/pi/';
const straboPublicImageResized = straboSpotAPI + '/pi_basemap/';
const straboPublicImageThumbnail = straboSpotAPI + '/pi_thumbnail/';

// Maps
const myMapsGeotiff = straboSpotAPI + '/geotiff';
const myMapsBbox = myMapsGeotiff + '/bbox/';
const myMapsCheck = straboSpotAPI + '/strabo_mymaps_check/';
const myMapsTiles = myMapsGeotiff + '/tiles/';
const tileCount = tilehost + '/zipcount';

export const STRABO_APIS = {
  ACCOUNT: account,
  DB: straboDB,
  IMAGE: straboImage,
  MY_MAPS_BBOX: myMapsBbox,
  MY_MAPS_CHECK: myMapsCheck,
  MY_MAPS_TILES: myMapsTiles,
  PROFILE_IMAGE: straboProfileImage,
  PUBLIC_IMAGE: straboPublicImage,
  PUBLIC_IMAGE_RESIZED: straboPublicImageResized,
  PUBLIC_IMAGE_THUMBNAIL: straboPublicImageThumbnail,
  STRABO: straboSpotAPI,
  TILE_COUNT: tileCount,
  TILE_HOST: tilehost,
};

// StraboMicro
const microDB = '/microdb';

export const MICRO_PATHS = {
  MY_PROJECTS: microDB + '/myProjects',
  PDF_PROJECT: microDB + '/projectPDF',
  WEB_PROJECT: microDB + '/webProject',
};

// StraboExperimental
const experimentalDB = '/expdb';

export const EXPERIMENTAL_PATHS = {
  EXPERIMENT: experimentalDB + '/experiment/',  // + id + '/pdf' for its PDF
  MY_PROJECTS: experimentalDB + '/myProjects',
  PROJECT: experimentalDB + '/project/',
};

// StraboSamples
const samplesDB = '/samplesdb';

export const SAMPLES_PATHS = {
  MY_SAMPLES: samplesDB + '/mysamples/',
  SAMPLE: samplesDB + '/sample/',
  WEB_SAMPLE: straboSpotAPI + '/samples/',
  // The same page as a path on the website, for opening it signed in
  WEB_SAMPLE_PATH: '/samples/',
};

export const MACROSTRAT_PATHS = {
  CHECKINS: rockdCheckIns,
  LOGIN: rockdLogin,
  PHOTOS: rockdPhotos,
  REDIRECT_URI: rockdRedirectUri,
  SPOT_CHECKIN: rockdCheckIn,
  SPOT_CONVERSION: rockdSpotConversion,
};

export const SUPPORT_PATHS = {
  GITHUB: 'https://github.com/StraboSpot/StraboField/issues/new/choose',
  EMAIL: 'mailto: strabospot@gmail.com?subject=StraboField%20Issue',
};

export const QAQC_PATHS = {
  URL: 'https://strabo.analysis.cool',
};
