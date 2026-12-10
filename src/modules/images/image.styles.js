import {StyleSheet} from 'react-native';

import * as themes from '../../shared/styles.constants';
import {MEDIUM_TEXT_SIZE, SECONDARY_BACKGROUND_COLOR} from '../../shared/styles.constants';

const imageStyles = StyleSheet.create({
  buttonContainer: {
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    borderColor: 'grey',
    borderWidth: 1,
    margin: 5,
  },
  buttonsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  cardContainer: {
    borderBottomColor: themes.LIST_BORDER_COLOR,
    borderWidth: 1,
    margin: 2,
    padding: 0,
  },
  cardImageContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    margin: 0,
    padding: 0,
  },
  cardOverlayIcon: {
    backgroundColor: themes.WHITE_FADED_90,
    borderColor: themes.MEDIUMGREY,
    borderRadius: 10,
    borderWidth: 2,
    bottom: 2,
    padding: 4,
    position: 'absolute',
  },
  cardOverlayIconsContainer: {
    position: 'relative',
  },
  cardTitle: {
    fontSize: MEDIUM_TEXT_SIZE,
    fontWeight: 'bold',
    paddingVertical: 5,
    textAlign: 'center',
  },
  cardTitleContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  cardTitleEditingButton: {
    alignItems: 'center',
    flex: 1,
  },
  closeButtonStyle: {
    height: 40,
    width: 40,
  },
  galleryImageContainer: {
    flex: 1,
  },
  // A rule with its label centered in it, set apart from the grey section headers it divides into groups. Opaque, as
  // the memos' line sticks over the images like a header.
  groupDivider: {
    alignItems: 'center',
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  // Closer under the summary than its own gap, so the bar reads as the next line of the count above it
  groupDividerBar: {
    marginTop: -4,
    paddingTop: 0,
  },
  groupDividerLine: {
    borderBottomColor: themes.MEDIUMGREY,
    borderBottomWidth: 1,
    flex: 1,
  },
  // A caption, below the summary and the section headers in weight
  groupDividerText: {
    color: themes.DARKGREY,
    fontSize: themes.SMALL_TEXT_SIZE,
    letterSpacing: 1,
    paddingHorizontal: 10,
    textTransform: 'uppercase',
  },
  icon: {
    paddingRight: 10,
  },
  imageBasemapSwitchControl: {
    justifyContent: 'center',
  },
  imageBasemapSwitchLabel: {
    fontWeight: 'normal',
    paddingLeft: 5,
  },
  imageBasemapSwitchLabelContainer: {
    flex: 1,
    paddingLeft: 5,
  },
  imageBasemapSwitchRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    width: '100%',
  },
  imageCardWrapper: {
    width: '48%',
  },
  imageModalButtons: {
    marginTop: 10,
  },
  imageModalIconBox: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: themes.WHITE,
    borderColor: themes.MEDIUMGREY,
    borderRadius: 8,
    borderWidth: 2,
    justifyContent: 'center',
    marginTop: 10,
    padding: 2,
  },
  imagesListContainer: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 2.5,
  },
  placeholderImage: {
    alignSelf: 'center',
    backgroundColor: SECONDARY_BACKGROUND_COLOR,
    flex: 1,
  },
  rightsideIcons: {
    bottom: 20,
    position: 'absolute',
    right: 10,
  },
  // Over the top of the thumbnail, which is centered in the card
  rockdCoverBadge: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: themes.WHITE_FADED_90,
    borderColor: themes.MEDIUMGREY,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    paddingHorizontal: 6,
    paddingVertical: 2,
    position: 'absolute',
    top: 4,
  },
  rockdCoverBadgeLogo: {
    height: 16,
    marginRight: 4,
    width: 16,
  },
  rockdCoverBadgeText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  thumbnail: {
    height: 90,
    width: 90,
  },
  thumbnailImageContainer: {
    backgroundColor: themes.SECONDARY_BACKGROUND_COLOR,
  },
});

export default imageStyles;
