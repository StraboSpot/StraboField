import {Platform, StyleSheet} from 'react-native';

import commonStyles from '../../../shared/common.styles';
import * as themes from '../../../shared/styles.constants';
import {SMALL_SCREEN} from '../../../shared/styles.constants';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';

const isWeb = Platform.OS === 'web';

const mapLayersMenuStyles = StyleSheet.create({
  attributionText: {
    color: themes.DARKGREY,
    fontSize: themes.SMALL_TEXT_SIZE,
    paddingBottom: 10,
    paddingHorizontal: 20,
    paddingTop: 20,
    textAlign: 'center',
  },
  // Spaced from the switch only, so Basemap starts in line with the thumbnail and the opacity label below
  basemapLabel: {
    paddingRight: isWeb ? 8 : 0,
  },
  // The switch group keeps its size and the button gives way, so on a narrow menu the label scales down to stay on
  // the row beside the switch instead of pushing past the menu's right edge.
  centerButton: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    marginLeft: 10,
  },
  centerLabel: {
    color: themes.PRIMARY_ACCENT_COLOR,
    flexShrink: 1,
    fontSize: themes.SMALL_TEXT_SIZE,
    paddingLeft: 5,
  },
  defaultMapTileCount: {
    paddingTop: 5,
  },
  disabledListItem: {
    opacity: 0.5,
  },
  list: {
    width: '100%',
  },
  listContent: {
    flexGrow: SMALL_SCREEN ? 1 : 0,
    paddingVertical: SMALL_SCREEN ? 20 : 0,
  },
  listItem: {
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  // Options take the width of the list rather than lining up under the map's name: only one map's options are ever
  // open, so nothing is gained by indenting them, and the slider wants every pixel it can get.
  // Web sets these apart differently: its small text is 10px against 14, and its switch is a plain checkbox, so
  // the rows come out tighter than on a device and need the gap between the map and its options put back by hand.
  mapOptions: {
    paddingBottom: 10,
    paddingHorizontal: SMALL_SCREEN ? 20 : 10,
    paddingTop: isWeb ? 10 : 0,
  },
  menu: {
    ...overlayStyles.overlayMapMenuPosition,
    height: '80%',
    width: 350,
  },
  opacityRow: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingTop: isWeb ? 2 : 8,
  },
  optionsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  overlayLabel: {
    paddingLeft: isWeb ? 8 : 0,
  },
  // The side the switch is set to reads darker, so the switch says which it is without being on or off
  pickedLabel: {
    color: themes.PRIMARY_TEXT_COLOR,
  },
  showAsGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
  },
  slider: {
    flex: 1,
    paddingLeft: 10,
  },
  smallScreenListItem: {
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  smallScreenTitle: {
    fontSize: 16,
    fontWeight: '500',
  },
  subtitle: {
    ...commonStyles.listItemSubtitle,
    paddingTop: 2,
  },
  subtitleOff: {
    color: themes.MEDIUMGREY,
  },
  // ListItem.Content lays its children out with alignItems flex-start, which sizes a title to its own text rather
  // than to the row. Without a width to fill there is nothing for numberOfLines to trim against, so a long name
  // runs on under the button beside it instead of ending in an ellipsis.
  title: {
    width: '100%',
  },
  // A map that is on screen, outlined thumbnail and all
  titleOn: {
    fontWeight: 'bold',
  },
});

export default mapLayersMenuStyles;
