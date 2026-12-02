import React from 'react';
import {Image, View} from 'react-native';

import {SPOT_THUMBNAIL_BORDER_WIDTH, SPOT_THUMBNAIL_INSIDE_SIZE, SPOT_THUMBNAIL_SIZE} from './spotsAtPress.constants';
import SpotThumbnailSymbology from './SpotThumbnailSymbology';
import {LIGHTGREY, MEDIUMGREY} from '../../../shared/styles.constants';

// A Spot as the map draws it, in a frame like a piece of the map: a mapBackgroundUri, a picture the size of the inside
// of the frame, at the back, and SpotThumbnailSymbology over it, a point placed where it lies in pointsView, the view
// the points' map background is a picture of. Whatever runs past the frame is cut off, as at the edge of the map.
const SpotThumbnail = ({mapBackgroundUri, pointsView, spot}) => {
  /* View */

  return (
    <View
      style={{
        backgroundColor: LIGHTGREY,
        borderColor: MEDIUMGREY,
        borderWidth: SPOT_THUMBNAIL_BORDER_WIDTH,
        height: SPOT_THUMBNAIL_SIZE,
        overflow: 'hidden',
        width: SPOT_THUMBNAIL_SIZE,
      }}
    >
      {mapBackgroundUri && (
        <Image
          fadeDuration={0}   // Android fades in every new picture, which flashes when a second one replaces the first
          source={{uri: mapBackgroundUri}}
          style={{height: SPOT_THUMBNAIL_INSIDE_SIZE, position: 'absolute', width: SPOT_THUMBNAIL_INSIDE_SIZE}}
        />
      )}
      <SpotThumbnailSymbology pointsView={pointsView} spot={spot}/>
    </View>
  );
};

export default SpotThumbnail;
