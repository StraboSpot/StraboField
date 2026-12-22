import {StyleSheet} from 'react-native';

import {
  DARKGREY,
  LIGHTGREY,
  MEDIUMGREY,
  PRIMARY_ACCENT_COLOR,
  PRIMARY_ACCENT_COLOR_FADED_20,
  PRIMARY_ACCENT_COLOR_FADED_40,
  PRIMARY_TEXT_COLOR,
  PRIMARY_TEXT_SIZE,
  SECONDARY_BACKGROUND_COLOR,
  SMALL_TEXT_SIZE,
  TEXT_WEIGHT_500,
  TEXT_WEIGHT_700,
} from '../../shared/styles.constants';

const sampleStyles = StyleSheet.create({
  actionButton: {
    alignItems: 'center',
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    borderColor: PRIMARY_ACCENT_COLOR,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    gap: 4,
    justifyContent: 'center',
    minHeight: 64,
    paddingHorizontal: 6,
    paddingVertical: 10,
  },
  actionButtonDisabled: {
    borderColor: MEDIUMGREY,
  },
  actionButtonPressed: {
    backgroundColor: PRIMARY_ACCENT_COLOR_FADED_20,
  },
  actionButtonText: {
    color: PRIMARY_ACCENT_COLOR,
    fontSize: SMALL_TEXT_SIZE,
    fontWeight: TEXT_WEIGHT_500,
  },
  actionButtonTextDisabled: {
    color: MEDIUMGREY,
  },
  actionButtonsContainer: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
  },
  // A linked sample's data from StraboMicro or StraboExperimental: label and value rows in white cards
  dataCard: {
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    borderColor: MEDIUMGREY,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
    marginVertical: 8,
    overflow: 'hidden',
  },
  dataGroup: {
    borderLeftColor: PRIMARY_ACCENT_COLOR_FADED_40,
    borderLeftWidth: 3,
    marginLeft: 12,
    marginVertical: 6,
  },
  dataGroupTitle: {
    color: PRIMARY_ACCENT_COLOR,
    fontSize: SMALL_TEXT_SIZE,
    fontWeight: TEXT_WEIGHT_700,
    paddingHorizontal: 12,
    paddingTop: 8,
    textTransform: 'uppercase',
  },
  dataLabel: {
    color: DARKGREY,
    flex: 2,
    fontSize: SMALL_TEXT_SIZE,
    fontWeight: TEXT_WEIGHT_500,
  },
  dataRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dataRowSeparator: {
    borderTopColor: LIGHTGREY,
    borderTopWidth: 1,
  },
  dataValue: {
    color: PRIMARY_TEXT_COLOR,
    flex: 3,
    fontSize: PRIMARY_TEXT_SIZE,
  },
  infoCallout: {
    alignItems: 'flex-start',
    backgroundColor: PRIMARY_ACCENT_COLOR_FADED_20,
    borderRadius: 10,
    flexDirection: 'row',
    gap: 8,
    margin: 10,
    padding: 12,
  },
  infoCalloutEmphasis: {
    fontWeight: TEXT_WEIGHT_700,
  },
  infoCalloutLink: {
    color: PRIMARY_ACCENT_COLOR,
    textDecorationLine: 'underline',
  },
  infoCalloutText: {
    color: PRIMARY_TEXT_COLOR,
    flex: 1,
    fontSize: SMALL_TEXT_SIZE,
    lineHeight: 20,
  },
  linkSampleDate: {
    color: DARKGREY,
    fontSize: SMALL_TEXT_SIZE,
  },
  linkSampleHeader: {
    backgroundColor: LIGHTGREY,
    borderBottomColor: MEDIUMGREY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  linkSampleHeaderText: {
    color: DARKGREY,
    fontSize: SMALL_TEXT_SIZE,
    fontWeight: TEXT_WEIGHT_700,
  },
  linkSampleName: {
    flex: 1,
  },
  linkSampleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  linkedCard: {
    alignItems: 'center',
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    borderColor: PRIMARY_ACCENT_COLOR,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  linkedCardContent: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  linkedCardPill: {
    backgroundColor: PRIMARY_ACCENT_COLOR_FADED_20,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  linkedCardPillPressed: {
    backgroundColor: PRIMARY_ACCENT_COLOR_FADED_40,
  },
  linkedCardPillText: {
    color: PRIMARY_ACCENT_COLOR,
    fontSize: SMALL_TEXT_SIZE,
    fontWeight: TEXT_WEIGHT_500,
  },
  linkedCardPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  linkedCardStatus: {
    color: DARKGREY,
    fontSize: SMALL_TEXT_SIZE,
    fontStyle: 'italic',
  },
  linkedCardStatusContainer: {
    alignItems: 'center',
  },
  linkedCardStatusUploaded: {
    color: PRIMARY_ACCENT_COLOR,
    fontStyle: 'normal',
  },
  linkedCardTitle: {
    color: PRIMARY_TEXT_COLOR,
    fontSize: SMALL_TEXT_SIZE,
    fontWeight: TEXT_WEIGHT_500,
  },
  listContentContainer: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  offlineNote: {
    color: DARKGREY,
    fontSize: SMALL_TEXT_SIZE,
    fontStyle: 'italic',
    paddingTop: 6,
    textAlign: 'center',
  },
});

export default sampleStyles;
