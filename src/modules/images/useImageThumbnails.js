import {useEffect, useMemo, useState} from 'react';
import {Platform} from 'react-native';

import {useSelector} from 'react-redux';

import {getDisplayedVersion, getImageThumbnailURI, getLocalImageURI} from './imageURIs.helpers';
import useImageSize from './useImageSize';
import useDevice from '../../services/device/useDevice';
import {isEmpty} from '../../shared/helpers';

const useImageThumbnails = ({images = []} = {}) => {
  /* Data Hooks */

  const imageFileVersions = useSelector(state => state.connections.imageFileVersions);

  const {doesDeviceDirExist} = useDevice();
  const {resizeImageForThumbnail} = useImageSize();

  /* Local State */

  const [areImageThumbnailsLoading, setAreImageThumbnailsLoading] = useState({});
  const [imageThumbnailURIs, setImageThumbnailURIs] = useState({});

  /* Side Effects */

  // Keyed on the images' versions as well as their ids, so replacing an image's file re-thumbnails it
  const imagesKey = useMemo(() => images.map(i => i.id + ':' + (getDisplayedVersion(i, imageFileVersions) || ''))
    .join(','), [images, imageFileVersions]);

  useEffect(() => {
    if (!isEmpty(images)) loadImageThumbnailURIs().catch(err => console.error(err));
  }, [imagesKey]);

  /* Internal Functions */

  const getImageThumbnailURIs = async (imagesToProcess) => {
    try {
      let thumbnailURIs = {};
      await Promise.all(imagesToProcess.map(async (image) => {
        if (Platform.OS === 'web') {
          thumbnailURIs = {...thumbnailURIs, [image.id]: getImageThumbnailURI(image.id, image.modified_timestamp)};
        }
        else {
          const imageUri = getLocalImageURI(image.id);
          const exists = await doesDeviceDirExist(imageUri);
          if (exists) {
            // Versioned, since on iOS the resizer decodes through RCTImageLoader's cache
            const resizedImage = await resizeImageForThumbnail(
              getLocalImageURI(image.id, getDisplayedVersion(image, imageFileVersions)));
            thumbnailURIs = {...thumbnailURIs, [image.id]: resizedImage.uri};
          }
          else thumbnailURIs = {...thumbnailURIs, [image.id]: undefined};
        }
      }));
      return thumbnailURIs;
    }
    catch (err) {
      console.error('Error creating thumbnails', err);
    }
  };

  const loadImageThumbnailURIs = async () => {
    try {
      console.log('Getting Image URI Thumbnails for Images:', images);
      setAreImageThumbnailsLoading(Object.assign({}, ...images.map(image => ({[image.id]: true}))));
      const gotImageThumbnailURIs = await getImageThumbnailURIs(images);
      console.log('Got Image Thumbnail URIs:', gotImageThumbnailURIs);
      setAreImageThumbnailsLoading(Object.assign({},
        ...Object.keys(gotImageThumbnailURIs).map(key => ({[key]: !isEmpty(gotImageThumbnailURIs[key])}))));
      setImageThumbnailURIs(gotImageThumbnailURIs);
    }
    catch (err) {
      console.error('Error getting image thumbnail URIs', err);
      setAreImageThumbnailsLoading(Object.assign({}, ...images.map(image => ({[image.id]: false}))));
    }
  };

  return {
    areImageThumbnailsLoading,
    getImageThumbnailURIs,
    imageThumbnailURIs,
    setAreImageThumbnailsLoading,
    setImageThumbnailURIs,
  };
};

export default useImageThumbnails;
