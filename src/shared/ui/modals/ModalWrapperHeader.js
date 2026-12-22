import React from 'react';
import {Text, View} from 'react-native';

import {Image} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import modalStyles from './modal.styles';
import {MODALS, SHORTCUT_MODALS} from '../../../modules/page/page.constants';
import CloseButton from '../buttons/CloseButton';

const ModalWrapperHeader = ({
                              buttonTitleRight,
                              closeModal,
                              showCloseButton = false,
                              headerTitle,
                              headerImage,
                              imageStyle,
                            }) => {
  /* Data Hooks */

  const activeModal = useSelector(state => state.home.activeModal);
  const datasets = useSelector(state => state.project.datasets);
  const targetDatasetId = useSelector(state => state.project.targetDatasetId);

  /* Derived Variables */

  // A shortcut files a new Spot in the target dataset, so name it before anything is recorded
  const isShortcutModal = SHORTCUT_MODALS.some(sm => sm.key === activeModal);
  const modalInfo = MODALS.find(p => p.key === activeModal);
  const targetDatasetName = datasets?.[targetDatasetId]?.name;

  /* Logic Helpers */

  const getTitle = () => modalInfo && (modalInfo.action_label || modalInfo.label);

  /* View */

  return (
    <View style={modalStyles.modalTop}>
      <View style={modalStyles.modalHeaderContainer}>
        {showCloseButton && (
          <View style={modalStyles.modalHeaderButtonsContainer}>
            <CloseButton
              onPress={closeModal}
              title={buttonTitleRight}
            />
          </View>
        )}
        {headerImage ? (
          <View style={{alignItems: 'center', justifyContent: 'center'}}>
            <Image
              resizeMode='contain'
              source={headerImage}
              style={{...modalStyles.modalHeaderImage, ...imageStyle}}
            />
          </View>
        ) : (
          <Text style={modalStyles.modalTitle}>{headerTitle || getTitle()}</Text>
        )}
        {isShortcutModal && targetDatasetName && (
          <Text style={modalStyles.modalSubtitle}>Dataset: {targetDatasetName}</Text>
        )}
      </View>
    </View>
  );
};

export default ModalWrapperHeader;
