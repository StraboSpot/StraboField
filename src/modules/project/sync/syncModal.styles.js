import {StyleSheet} from 'react-native';

import {MEDIUMGREY} from '../../../shared/styles.constants';

// The width of a step's icon and the gap after it, so what sits under a step lines up with its text
const STEP_ICON_WIDTH = 34;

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
  stepIcon: {
    alignItems: 'center',
    width: STEP_ICON_WIDTH,
  },
  stepRow: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingVertical: 6,
  },
  stepsContainer: {
    alignSelf: 'center',
    paddingVertical: 10,
  },
  summaryContainer: {
    alignSelf: 'center',
    paddingBottom: 10,
  },
  summaryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 3,
  },
  summaryText: {
    flexShrink: 1,
  },
  waitingStepText: {
    color: MEDIUMGREY,
  },
});

export default syncModalStyles;
