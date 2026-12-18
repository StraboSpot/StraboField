import React from 'react';
import {Text, View} from 'react-native';

import ProgressBar from 'react-native-progress/Bar';
import {useSelector} from 'react-redux';

import {pluralize} from '../../../shared/helpers';

// How much of the batch has gone up, by bytes, e.g. "43% of 5 images"
export const getImageUploadProgressText = ({percent, total}) => `${percent}% of ${pluralize(total, 'image')}`;

// The images a sync is sending, whichever started it, the Sync button or auto sync: a bar for how much of the whole
// batch's bytes have gone up, and how many failed. Nothing while none are going up.
const ImageUploadProgress = ({style, width = 250}) => {
  const imageUploadProgress = useSelector(state => state.connections.imageUploadProgress);

  if (!imageUploadProgress) return null;
  const {failed, percent} = imageUploadProgress;

  return (
    <View style={style}>
      <Text>{getImageUploadProgressText(imageUploadProgress)}</Text>
      <ProgressBar
        borderRadius={20}
        height={15}
        progress={percent / 100}
        style={{marginVertical: 5}}
        width={width}
      />
      {failed > 0 && <Text>{`Failed: ${failed}`}</Text>}
    </View>
  );
};

export default ImageUploadProgress;
