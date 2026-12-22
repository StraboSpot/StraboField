import React from 'react';
import {View} from 'react-native';

import overlayStyles from './overlay.styles';
import {MAX_CONTENT_WIDTH} from '../../styles.constants';
import ActionButton from '../buttons/ActionButton';
import DeleteButton from '../buttons/DeleteButton';
import OutlineButton from '../buttons/OutlineButton';

const ModalSaveAndCancelButtons = ({
                                     cancelTitle,
                                     deleteTitle,
                                     disabled,
                                     onCancelPress,
                                     onDeletePress,
                                     onActionPressed,
                                     actionTitle,
                                     isLoading,
                                     showActionButton = true,
                                     showCancelButton = true,
                                     showDeleteButton = false,
                                   }) => {
  // When the action button is the only button shown, stretch it to 90% of the bar (capped at MAX_CONTENT_WIDTH)
  // so it stays centered and doesn't run into iOS's curved bottom edge on full-width modals.
  if (showActionButton && !showCancelButton && !showDeleteButton) {
    return (
      <View style={{alignItems: 'center'}}>
        <View style={{maxWidth: MAX_CONTENT_WIDTH, width: '90%'}}>
          <ActionButton
            disabled={disabled}
            isLoading={isLoading}
            onPress={onActionPressed}
            title={actionTitle || 'Save'}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={{
      flexDirection: 'row',
      justifyContent: 'space-between',
    }}>
      <View style={overlayStyles.buttonContainer}>
        {showDeleteButton && <DeleteButton onPress={onDeletePress} testID={'modal-delete-button'} title={deleteTitle}/>}
      </View>
      <View style={overlayStyles.buttonContainer}>
        {showCancelButton && (
          <OutlineButton
            onPress={onCancelPress}
            title={cancelTitle || 'Cancel'}
          />
        )}
        {showActionButton && (
          <ActionButton
            disabled={disabled}
            isLoading={isLoading}
            onPress={onActionPressed}
            title={actionTitle || 'Save'}
          />
        )}
      </View>
    </View>
  );
};

export default ModalSaveAndCancelButtons;
