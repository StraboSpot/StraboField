import React from 'react';

import {Layer, Source} from 'react-map-gl/mapbox';
import {useSelector} from 'react-redux';

import {isEmpty} from '../../../shared/helpers';
import {useWindowSize} from '../../../shared/ui/useWindowSize';
import {getResizedImageURI} from '../../images/imageURIs.helpers';
import {IMAGE_BASEMAP_SOURCE_ID} from '../maps.constants';
import useMapCoords from '../view/useMapCoords';

const ImageBasemapLayer = () => {
  const {currentImageBasemap} = useSelector(state => state.map);

  const {getCoordQuad} = useMapCoords();
  const {width, height} = useWindowSize();

  const coordQuad = getCoordQuad(currentImageBasemap);

  if (currentImageBasemap && !isEmpty(coordQuad)) {
    return (
      <Source
        coordinates={coordQuad}
        id={IMAGE_BASEMAP_SOURCE_ID}
        type={'image'}
        url={getResizedImageURI(currentImageBasemap.id, width, height, currentImageBasemap.modified_timestamp)}
      >
        <Layer
          // beforeId={'pointLayerColorHalo'}
          id={'imageBasemapLayer'}
          paint={{'raster-opacity': 1}}
          type={'raster'}
        />
      </Source>
    );
  }
};

export default ImageBasemapLayer;
