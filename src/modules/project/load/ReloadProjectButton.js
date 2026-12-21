import React, {useState} from 'react';
import {View} from 'react-native';

import {Icon} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import ConfirmOverwriteModal from './ConfirmOverwriteModal';
import useDownload from '../../../services/files/useDownload';
import {isEmpty} from '../../../shared/helpers';
import {BLACK} from '../../../shared/styles.constants';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import mainMenuPanelStyles from '../../main-menu-panel/mainMenuPanel.styles';

export const RELOAD_PROJECT_TEXT = 'This will replace the copy of this project on this device with the copy on the'
  + ' server. Any changes made on this device that have not been uploaded will be lost. A backup of the current'
  + ' project is saved to the device first.';

// Reloads the open project from the server, through the same download as Download Project. Always asks first: the
// device copy is replaced, and nothing on the device records whether it has changes the server does not.
const ReloadProjectButton = ({closeMainMenuPanel, closeNotebookPanel}) => {
  /* Data Hooks */

  const encodedLogin = useSelector(state => state.user.encoded_login);
  const project = useSelector(state => state.project.project);

  const isConnectionAvailable = useIsConnectionAvailable();
  const {initializeDownload} = useDownload();

  /* Local State */

  const [isConfirmModalVisible, setIsConfirmModalVisible] = useState(false);

  /* Logic Helpers */

  const closeConfirmModal = () => setIsConfirmModalVisible(false);

  const reloadProject = async () => {
    closeConfirmModal();
    closeNotebookPanel?.();
    try {
      // Left open when the user cancels at the backup question
      if (await initializeDownload(project)) closeMainMenuPanel?.();
    }
    catch (err) {
      // initializeDownload already reported the failure into the status modal and left the open project as it was
      console.error('Error reloading project.', err);
    }
  };

  /* View */

  if (isEmpty(project) || !project.id || !encodedLogin || !isConnectionAvailable) return null;

  return (
    <>
      <View style={[mainMenuPanelStyles.mainMenuIconContainer, {paddingLeft: 10}]}>
        <Icon
          accessibilityLabel={'Reload project from server'}
          color={BLACK}
          iconStyle={{paddingRight: 10}}
          name={'refresh'}
          onPress={() => setIsConfirmModalVisible(true)}
          size={25}
          testID={'reload-project-button'}
          type={'ionicon'}
        />
      </View>
      {isConfirmModalVisible && (
        <ConfirmOverwriteModal
          closeModal={closeConfirmModal}
          loadProject={reloadProject}
          project={project}
          textOverride={RELOAD_PROJECT_TEXT}
        />
      )}
    </>
  );
};

export default ReloadProjectButton;
