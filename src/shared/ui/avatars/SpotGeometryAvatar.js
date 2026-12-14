import React from 'react';

import AvatarWrapper from './AvatarWrapper';
import {getSampleSpotIconSource, getSpotGeometryIconSource} from '../../../modules/spots/spots.helpers';

const SpotGeometryAvatar = ({spot}) => {
  /* View */

  return (
    <AvatarWrapper
      size={20}
      source={spot.properties.isSample ? getSampleSpotIconSource() : getSpotGeometryIconSource(spot)}
    />
  );
};

export default SpotGeometryAvatar;
