import React, {useContext} from 'react';

import {useSelector} from 'react-redux';

import IconButton from '../../shared/ui/buttons/IconButton';
import {LeaveMainMenuContext} from '../main-menu-panel/LeaveMainMenuContext';

const MainMenuButton = ({closeMainMenuPanel, openMainMenuPanel}) => {
  /* Data Hooks */

  const isMainMenuPanelVisible = useSelector(state => state.home.isMainMenuPanelVisible);
  const confirmLeaveMainMenuRef = useContext(LeaveMainMenuContext);

  /* Logic Helpers */

  const toggleHomeDrawer = async () => {
    if (!isMainMenuPanelVisible) openMainMenuPanel();
    else if (await confirmLeaveMainMenuRef.current()) closeMainMenuPanel();
  };

  /* View */

  return (
    <IconButton
      onPress={toggleHomeDrawer}
      source={isMainMenuPanelVisible ? require('../../assets/icons/HomeButton_pressed.png')
        : require('../../assets/icons/HomeButton.png')}
      testID={'main-menu-button'}
    />
  );
};

export default MainMenuButton;
