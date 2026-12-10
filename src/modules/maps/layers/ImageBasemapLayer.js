import React, {useEffect, useState} from 'react';

import MapboxGL from '@rnmapbox/maps';
import {useSelector} from 'react-redux';

import {isEmpty} from '../../../shared/helpers';
import {getDisplayedVersion, getLocalImageURI} from '../../images/imageURIs.helpers';
import useImages from '../../images/useImages';
import {IMAGE_BASEMAP_SOURCE_ID} from '../maps.constants';
import useMapCoords from '../view/useMapCoords';

// The image is drawn only once it is known to be on the device, which takes a moment; onImageChecked is given then
// whether it is, in the same render that adds it if it is there. An image that can't be checked is not drawn.
const ImageBasemapLayer = ({onImageChecked}) => {
  const {currentImageBasemap} = useSelector(state => state.map);
  const imageFileVersions = useSelector(state => state.connections.imageFileVersions);

  const {getCoordQuad} = useMapCoords();
  const {doesImageExistOnDevice} = useImages();

  const [doesImageExist, setDoesImageExist] = useState(false);

  const coordQuad = getCoordQuad(currentImageBasemap);

  useEffect(() => {
    // console.log('UE Basemap [currentImageBasemap]', currentImageBasemap);
    if (currentImageBasemap && currentImageBasemap.id) checkImageExistence();
  }, [currentImageBasemap]);

  const checkImageExistence = async () => {
    const doesExist = await doesImageExistOnDevice(currentImageBasemap.id).catch((err) => {
      console.error(err);
      return false;
    });
    setDoesImageExist(doesExist);
    onImageChecked?.(doesExist);
  };

  // Mapbox reads a file:// url as a path, query and all, so a sketch update goes in the key instead:
  // remounting builds a new native ImageSource, which re-reads the replaced file from disk
  if (currentImageBasemap && !isEmpty(coordQuad) && doesImageExist) {
    return (
      <MapboxGL.ImageSource
        coordinates={coordQuad}
        id={IMAGE_BASEMAP_SOURCE_ID}
        key={IMAGE_BASEMAP_SOURCE_ID + (getDisplayedVersion(currentImageBasemap, imageFileVersions) || '')}
        url={getLocalImageURI(currentImageBasemap.id)}>
        <MapboxGL.RasterLayer
          aboveLayerID={'background'}
          id={'imageBasemapLayer'}
          style={{rasterOpacity: 1}}
        />
      </MapboxGL.ImageSource>
    );
  }
};

export default ImageBasemapLayer;
