import React from 'react';
import {Text} from 'react-native';

import {getThreeDStructureTitle} from './threeDStructures.helpers';

const ThreeDStructureLabel = ({item}) => {
  /* View */

  return (
    <Text>{item.label || getThreeDStructureTitle(item)}</Text>
  );
};
export default ThreeDStructureLabel;
