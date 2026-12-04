import React from 'react';

import CustomOverlayLayer from './CustomOverlayLayer';
import useCustomOverlaysToDraw from './useCustomOverlaysToDraw';

const CustomOverlayLayers = ({basemap}) => {
  /* Data Hooks */

  const overlaysToDraw = useCustomOverlaysToDraw();

  /* View */

  return (
    <>
      {overlaysToDraw.map(({map, tileUrlTemplate}) => (
        <CustomOverlayLayer
          basemap={basemap}
          customMap={map}
          key={`overlay-${map.id}`}
          tileUrlTemplate={tileUrlTemplate}
        />
      ))}
    </>
  );
};

export default CustomOverlayLayers;
