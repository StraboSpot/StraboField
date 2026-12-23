import {Dimensions, Platform} from 'react-native';

const platform = Platform.OS === 'ios' ? 'screen' : 'window';
const {width, height} = Dimensions.get(platform);

//See https://facebook.github.io/react-native/docs/colors
export const LIGHTGREY = '#f7f7f7'; // Near white (not CSS lightgrey, which is #d3d3d3)
export const MEDIUMGREY = 'darkgray'; //(#a9a9a9)
export const DARKGREY = 'dimgray';
export const BLUE = 'dodgerblue'; // (#1e90ff)
export const BLUE_FADED_20 = '#1e90ff33';  // Blue at 40% opacity
export const BLUE_FADED_40 = '#1e90ff66';  // Blue at 40% opacity
export const BLUE_FADED_60 = '#1e90ff99';  // Blue at 60% opacity
export const GREEN = 'green';
export const RED = 'red';
export const WHITE = '#ffffff';
export const WHITE_FADED_90 = '#ffffffE6'; // 90% opacity
export const BLACK = 'black';
export const GOLD = '#FFD700';
export const ORANGE = 'orange'; // (#ffa500)
//export const REACT_NATIVE_ELEMENTS_BLUE = '#2089dc';

export const PRIMARY_BACKGROUND_COLOR = LIGHTGREY;
export const SECONDARY_BACKGROUND_COLOR = WHITE;

export const PRIMARY_TEXT_COLOR = BLACK;
export const SECONDARY_TEXT_COLOR = WHITE;

export const PRIMARY_ACCENT_COLOR = BLUE;
export const PRIMARY_ACCENT_COLOR_FADED_20 = BLUE_FADED_20;
export const PRIMARY_ACCENT_COLOR_FADED_40 = BLUE_FADED_40;
export const PRIMARY_ACCENT_COLOR_FADED_60 = BLUE_FADED_60;

export const POSITIVE_COLOR = GREEN;
export const NEGATIVE_COLOR = RED;
export const NEUTRAL_COLOR = PRIMARY_ACCENT_COLOR;
export const WARNING_COLOR = RED;
// The warning toasts' orange (react-native-toast-notifications' default), for anything that should match them
export const CAUTION_COLOR = '#ed6c02';

export const LIST_BORDER_COLOR = MEDIUMGREY;

export const TEXT_WEIGHT_500 = '500';  // Medium
export const TEXT_WEIGHT_700 = '700';  // Bold
export const PRIMARY_TEXT_SIZE = Platform.OS === 'web' ? 12 : 16;
export const PRIMARY_HEADER_TEXT_SIZE = Platform.OS === 'web' ? 14 : 20;
export const SMALL_TEXT_SIZE = Platform.OS === 'web' ? 10 : 14;
export const MEDIUM_TEXT_SIZE = Platform.OS === 'web' ? 12 : 16;
export const LARGE_TEXT_SIZE = Platform.OS === 'web' ? 18 : 22;
export const SPOT_NAME_SIZE = Platform.OS === 'web' ? 20 : 30;

// MODALS AND OVERLAYS
export const MODAL_TEXT_SIZE = Platform.OS === 'web' ? 10 : 14;
export const MODAL_BORDER_RADIUS = 10;
// Centered (non-SMALL_SCREEN) modals use MODAL_WIDTH by default.
// They are never wider than MODAL_MAX_WIDTH_FRACTION of the window (phones in landscape, split view) and never forced narrower than MODAL_MIN_WIDTH.
// See ModalWrapper.
export const MODAL_WIDTH = 480;
export const MODAL_WIDTH_NARROW = 350;  // Short settings/preference modals
export const MODAL_WIDTH_WIDE = 640;  // Content-heavy modals (memos, facies)
export const MODAL_MIN_WIDTH = 320;
export const MODAL_MAX_WIDTH_FRACTION = 0.92;
export const SMALL_SCREEN_STATUS_BAR_OFFSET = 50;

export const UPDATE_LABEL_WIDTH = 150;
export const UPDATE_LABEL_HEIGHT = 150;
export const MODAL_BACKDROP = 'rgba(0, 0, 0, 0.5)';

// Home Menu and Notebook widths
export const MAIN_MENU_WIDTH = 300;
export const NOTEBOOK_WIDTH = 400;

export const MAX_CONTENT_WIDTH = 400;   // Width past which content is no longer stretched to fill its container

// The small screen map stack, read from the bottom of the screen up: the map actions along the bottom, the
// scale bar and zoom above them on the left, and the geolocate button above those. Laid out as one flex
// column in ActionButtonsSmallScreen, so all it needs from here is the screen edge inset and the row gap.
export const SMALL_SCREEN_MAP_STACK = {
  EDGE_INSET: 10,
  GAP: 6,
  // The web map's zoom in/out control is the one piece that cannot join that column - it belongs to the
  // map, so it is positioned over it and has to clear the column's height by hand
  WEB_ZOOM_CONTROLS_BOTTOM: 175,
};

export const SMALL_SCREEN_WIDTH = 600;
export const SMALL_SCREEN = width < SMALL_SCREEN_WIDTH;
export const MEDIUM_SCREEN = (width >= 600 && width < 840) || (height >= 480 && height < 900);
export const LARGE_SCREEN = width > 840 || height > 900;

export const SAMPLES_COLOR = GOLD;
export const SAMPLES_BORDER_WIDTH = 7.5;
