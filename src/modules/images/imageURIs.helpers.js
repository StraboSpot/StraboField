import {Platform} from 'react-native';

import {APP_DIRECTORIES} from '../../services/files/directories.constants';
import {STRABO_APIS} from '../../services/network/urls.constants';

// Display sites pass modified_timestamp as the version: RN, Mapbox and the browser key their image
// caches on the URI, so a sketch that replaces a file without changing its id needs a fresh one.
// File operations omit it — the version is a query, not part of the file name.
const getVersionQuery = version => (version ? '?v=' + version : '');

// The version to display, that of the file shown. On a device a sync can leave the file behind its image until the new
// one is downloaded (imageFileVersions in the connections slice), and keyed on the image's version the old picture would
// be kept under the new key. The web records none, as it shows the server's file.
export const getDisplayedVersion = (image, imageFileVersions) => imageFileVersions[image.id] ?? image.modified_timestamp;

export const getImageThumbnailURI = (id, version) =>
  STRABO_APIS.PUBLIC_IMAGE_THUMBNAIL + id + getVersionQuery(version);

export const getLocalImageURI = (id, version) =>
  (Platform.OS === 'web' ? STRABO_APIS.PUBLIC_IMAGE + id : 'file://' + APP_DIRECTORIES.IMAGES + id + '.jpg')
  + getVersionQuery(version);

export const getResizedImageURI = (id, width, height, version) =>
  STRABO_APIS.PUBLIC_IMAGE_RESIZED + Math.max(width, height) + '/' + id + getVersionQuery(version);
