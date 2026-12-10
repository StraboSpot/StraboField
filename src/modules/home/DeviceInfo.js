import React from 'react';
import {Platform, View} from 'react-native';

import homeStyles from './home.styles';
import BackupStatusIcons from '../project/backup/BackupStatusIcons';
import BatteryInfo from '../status-bar/BatteryInfo';
import ConnectionStatusIcon from '../status-bar/ConnectionStatusIcon';

// The web has no battery or connection of its own to show, but syncs as the device does, so it shows the sync status
const DeviceInfo = () => (
  <View style={homeStyles.statusBarContainer}>
    <View style={homeStyles.connectionStatusIconContainer}>
      <BackupStatusIcons/>
      {Platform.OS !== 'web' && (
        <>
          <ConnectionStatusIcon/>
          <View style={homeStyles.statusBarDivider}/>
          <BatteryInfo/>
        </>
      )}
    </View>
  </View>
);

export default DeviceInfo;
