import React from 'react';
import {View} from 'react-native';

import buttonsStyles from './buttons.styles';
import ClearButton from './ClearButton';

const SaveAndCancelButtons = ({cancel, save, getIsDisabled, title}) => {
  return (
    <View style={buttonsStyles.navButtonsContainer}>
      {/* Without Cancel, an empty space holds its place so Save stays on the right */}
      {cancel ? <ClearButton onPress={cancel} title={'Cancel'}/> : <View/>}
      {save && <ClearButton disabled={getIsDisabled} onPress={save} title={title || 'Save'}/>}
    </View>
  );
};

export default SaveAndCancelButtons;
