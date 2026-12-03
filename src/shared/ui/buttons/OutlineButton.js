import React from 'react';

import {Button} from '@rn-vui/base';

import buttonStyles from './buttons.styles';
import {MEDIUMGREY} from '../../styles.constants';

const OutlineButton = ({
                         backgroundColor,
                         containerStyle,
                         disabled,
                         icon,
                         iconContainerStyle,
                         iconPosition,
                         loading,
                         onPress,
                         testID,
                         title,
                         titleStyle,
                       }) => {
  return (
    <Button
      buttonStyle={[buttonStyles.standardButton,
        backgroundColor && {backgroundColor: backgroundColor},
      ]}
      containerStyle={[buttonStyles.standardButtonContainer, containerStyle]}
      disabled={disabled}
      // The button grays its title when disabled but leaves an icon its own color
      icon={icon && disabled ? {...icon, color: MEDIUMGREY} : icon}
      iconContainerStyle={[{paddingRight: 5}, iconContainerStyle]}
      iconPosition={iconPosition}
      loading={loading}
      onPress={onPress}
      testID={testID}
      title={title}
      titleStyle={[buttonStyles.standardButtonText, {textAlign: 'center'}, titleStyle]}
      type={'outline'}
    />
  );
};
export default OutlineButton;
