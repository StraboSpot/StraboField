import React from 'react';

import {useSelector} from 'react-redux';

import CustomOverlayLayers from './CustomOverlayLayers';
import ImageBasemapLayer from './ImageBasemapLayer';
import StratSectionBackground from '../strat-section/StratSectionBackground';

// What a map draws under its Spots besides its style: the custom overlays on a basemap, a strat section's
// background, or an image basemap. onImageBasemapChecked is called once the image basemap's image is on the map, or
// known not to be on the device; the native image basemap is added a moment after the rest.
const BackgroundLayers = ({basemap, onImageBasemapChecked}) => {
  /* Data Hooks */

  const {currentImageBasemap, stratSection} = useSelector(state => state.map);

  /* View */

  return (
    <>
      {/* Custom Overlay Layer */}
      {!currentImageBasemap && !stratSection && <CustomOverlayLayers basemap={basemap}/>}

      {/* Strat Section Background Layer */}
      {stratSection && <StratSectionBackground/>}

      {/* Image Basemap Layer */}
      <ImageBasemapLayer onImageChecked={onImageBasemapChecked}/>
    </>
  );
};

export default BackgroundLayers;
