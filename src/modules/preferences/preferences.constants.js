import {Platform} from 'react-native';

import {MAP_MODES} from '../maps/maps.constants';

const PLACE_BUTTON_TEXT = Platform.OS === 'web' ? 'Click to Place' : 'Tap to Place';

export const DEFAULT_GEOMETRIES = [MAP_MODES.DRAW.POINT, MAP_MODES.DRAW.LINE, MAP_MODES.DRAW.POLYGON];

export const TAP_FREEHAND_BUTTONS_TEXT = [PLACE_BUTTON_TEXT, 'Freehand'];

export const POINT_BUTTONS_TEXT = [PLACE_BUTTON_TEXT, 'Add to Current Location'];
