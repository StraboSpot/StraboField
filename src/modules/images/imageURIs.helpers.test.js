import {getImageThumbnailURI, getResizedImageURI} from './imageURIs.helpers';
import {STRABO_APIS} from '../../services/network/urls.constants';

describe('server image URIs', () => {
  it('carries the version, so a sketch redrawn under the same id is not shown from the browser\'s old copy', () => {
    expect(getImageThumbnailURI(12, 345)).toBe(STRABO_APIS.PUBLIC_IMAGE_THUMBNAIL + '12?v=345');
    expect(getResizedImageURI(12, 800, 600, 345)).toBe(STRABO_APIS.PUBLIC_IMAGE_RESIZED + '800/12?v=345');
  });

  it('leaves the query off an image never redrawn', () => {
    expect(getImageThumbnailURI(12)).toBe(STRABO_APIS.PUBLIC_IMAGE_THUMBNAIL + '12');
    expect(getResizedImageURI(12, 600, 800)).toBe(STRABO_APIS.PUBLIC_IMAGE_RESIZED + '800/12');
  });
});
