import {StyleSheet} from 'react-native';

import {
  PRIMARY_ACCENT_COLOR,
  SECONDARY_BACKGROUND_COLOR,
  SMALL_SCREEN,
  SMALL_TEXT_SIZE,
} from '../../../shared/styles.constants';

const backupStatusStyles = StyleSheet.create({
  backupStatusContainer: {
    alignItems: 'center',
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    flexDirection: 'row',
    gap: SMALL_SCREEN ? 0 : 4,
    paddingEnd: SMALL_SCREEN ? 0 : 5,
  },
  imageUploadProgressText: {
    color: PRIMARY_ACCENT_COLOR,
    fontSize: SMALL_TEXT_SIZE,
    paddingEnd: 5,
  },
  saveAlertIconContainer: {
    alignItems: 'center',
    borderRadius: 50,
    height: 40,
    justifyContent: 'center',
    width: SMALL_SCREEN ? 30 : 40,
  },
  // Corner arrows on the sync icon, backed so they read over its own lines
  syncArrow: {
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    borderRadius: 7,
    position: 'absolute',
    right: -6,
  },
  syncArrowDown: {
    bottom: -4,
  },
  syncArrowUp: {
    top: -4,
  },
});

export default backupStatusStyles;
