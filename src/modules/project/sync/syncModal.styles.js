import {StyleSheet} from 'react-native';

import {STEP_ICON_WIDTH} from '../../../shared/ui/TransferProgress';

const syncModalStyles = StyleSheet.create({
  // With each line's own padding (overlayStyles.contentText), the 10 around the old upload modal's text
  descriptionContainer: {
    padding: 5,
  },
  descriptionText: {
    textAlign: 'left',
  },
  imageUploadingProgressContainer: {
    paddingBottom: 4,
    paddingLeft: STEP_ICON_WIDTH,
  },
  messageText: {
    textAlign: 'center',
  },
  projectText: {
    paddingTop: 20,
  },
});

export default syncModalStyles;
