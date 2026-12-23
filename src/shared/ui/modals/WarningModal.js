import React from 'react';
import {Text} from 'react-native';

import {useSelector} from 'react-redux';

import ModalWrapper from './ModalWrapper';
import overlayStyles from './overlay.styles';
import {MODAL_WIDTH_NARROW} from '../../styles.constants';

const WarningModal = ({
                        cancelTitle,
                        children,
                        closeModal,
                        confirmText,
                        isContentSized,
                        isVisible,
                        onCancelPress,
                        onConfirmPress,
                        showCancelButton,
                        showCloseButton,
                        showConfirmButton,
                        title,
                      }) => {
  /* Data Hooks */

  const statusMessages = useSelector(state => state.home.statusMessages);

  /* View */

  return (
    <ModalWrapper
      actionTitle={confirmText || 'Ok'}
      cancelTitle={cancelTitle || 'Cancel'}
      closeModal={closeModal}
      headerTitle={title || 'Warning!'}
      isContentSized={isContentSized}
      isVisible={isVisible}
      onActionPressed={onConfirmPress}
      onCancelPress={onCancelPress}
      overlayStyleOverride={{height: 'auto', width: MODAL_WIDTH_NARROW}}
      showActionButton={showConfirmButton}
      showCancelButton={showCancelButton}
      showCloseButton={showCloseButton}
    >
      <Text style={overlayStyles.statusMessageText}>{children || statusMessages.join('\n')}</Text>
    </ModalWrapper>
  );
};

export default WarningModal;
