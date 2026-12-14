import React from 'react';
import {Text} from 'react-native';

import MeasurementLabel from '../measurements/MeasurementLabel';
import OtherFeatureLabel from '../other-features/OtherFeatureLabel';
import {PAGE_KEYS} from '../page/pageKeys.constants';
import ThreeDStructureLabel from '../three-d-structures/ThreeDStructureLabel';

// A feature in a tag's lists, labeled as its own page labels it, or by its label field for a type with no label
// component of its own
const TagFeatureLabel = ({feature, featureType}) => {
  /* View */

  switch (featureType) {
    case PAGE_KEYS.MEASUREMENTS:
      return <MeasurementLabel item={feature}/>;
    case PAGE_KEYS.THREE_D_STRUCTURES:
      return <ThreeDStructureLabel item={feature}/>;
    case PAGE_KEYS.OTHER_FEATURES:
      return <OtherFeatureLabel item={feature}/>;
    default:
      return <Text>{feature.label}</Text>;
  }
};

export default TagFeatureLabel;
