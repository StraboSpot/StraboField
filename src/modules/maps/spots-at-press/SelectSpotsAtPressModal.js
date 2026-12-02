import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Text, useWindowDimensions, View} from 'react-native';

import {useSelector} from 'react-redux';

import {SPOT_THUMBNAIL_SIZE} from './spotsAtPress.constants';
import commonStyles from '../../../shared/common.styles';
import {isEmpty} from '../../../shared/helpers';
import {MAX_CONTENT_WIDTH} from '../../../shared/styles.constants';
import FlatListItemSeparator from '../../../shared/ui/FlatListItemSeparator';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import SpotsListItem from '../../spots/SpotsListItem';
import useCustomOverlaysToDraw from '../layers/useCustomOverlaysToDraw';
import {getAttributionText} from '../maps.helpers';

const ROW_BATCH_SIZE = 10;
// The shortest a row can be: its thumbnail with the row's padding above and below. A row with tags under the name is
// taller, so this many rows can only overfill the screen, never leave a gap below them.
const ROW_MIN_HEIGHT = SPOT_THUMBNAIL_SIZE + 2 * commonStyles.listItem.padding;

// Modal letting the user pick which of several Spots at a map press to act on: to select, when no one of them is
// plainly meant (see getSpotMeantAtPress), or to edit, which always asks. Lists spots in the order given, each in
// front of its picture of the map from mapBackgroundUris, by Spot id, a point placed where it lies in pointsView, the
// view the points' picture is of, when there is one. onVisibleSpotsChange is given the ids of the Spots whose
// rows are on screen whenever they may have changed, so their pictures can be taken first.
// A row takes a while to build, so the modal opens with only as many as could fill the screen, and the rest are added
// a batch at a time once it is shown, leaving room between batches for scrolling and the map backgrounds.
const SelectSpotsAtPressModal = ({
                                   closeModal,
                                   headerTitle,
                                   mapBackgroundUris,
                                   onSpotPress,
                                   onVisibleSpotsChange,
                                   pointsView,
                                   spots,
                                 }) => {
  /* Data Hooks */

  const currentBasemap = useSelector(state => state.map.currentBasemap);
  const currentImageBasemap = useSelector(state => state.map.currentImageBasemap);
  const stratSection = useSelector(state => state.map.stratSection);

  const overlaysToDraw = useCustomOverlaysToDraw();
  const {height: windowHeight} = useWindowDimensions();

  /* Local State */

  const listYRef = useRef(0);   // Where the rows start, below the text above them
  // The latest press handlers, so the rows can be given one press handler that never changes. A new one would redraw
  // every row each time a map background arrives, rather than only the row it is for.
  const pressHandlersRef = useRef({closeModal, onSpotPress});
  const rowLayoutsRef = useRef({});   // By Spot id, each row's top and height within the rows
  const scrollRef = useRef({height: windowHeight, offset: 0});   // The window until the list is first scrolled
  const [isShown, setIsShown] = useState(false);   // The modal has finished opening
  const [rowCount, setRowCount] = useState(Math.ceil(windowHeight / ROW_MIN_HEIGHT));

  /* Derived Variables */

  pressHandlersRef.current = {closeModal, onSpotPress};

  // Credit for the maps in the backgrounds, once there is one: the basemap and the overlays drawn over it. An image
  // basemap or a strat section draws only the user's own images.
  const attributionText = isEmpty(mapBackgroundUris) || currentImageBasemap || stratSection ? ''
    : getAttributionText([currentBasemap, ...overlaysToDraw.map(({map}) => map)].filter(Boolean));

  /* Derived State */

  const handleSpotPressed = useCallback((spot) => {
    pressHandlersRef.current.onSpotPress(spot);
    pressHandlersRef.current.closeModal();
  }, []);

  /* Side Effects */

  useEffect(() => {
    if (!isShown || rowCount >= spots.length) return;
    const timer = setTimeout(() => setRowCount(count => count + ROW_BATCH_SIZE), 0);
    return () => clearTimeout(timer);
  }, [isShown, rowCount, spots.length]);

  /* Event Handlers */

  const handleListLayout = (e) => {
    listYRef.current = e.nativeEvent.layout.y;
    reportVisibleSpots();
  };

  const handleRowLayout = (spot, e) => {
    rowLayoutsRef.current[spot.properties.id] = e.nativeEvent.layout;
    reportVisibleSpots();
  };

  const handleScroll = (e) => {
    scrollRef.current = {height: e.nativeEvent.layoutMeasurement.height, offset: e.nativeEvent.contentOffset.y};
    reportVisibleSpots();
  };

  /* Logic Helpers */

  const reportVisibleSpots = () => {
    const {height, offset} = scrollRef.current;
    const visibleSpotIds = spots.filter((spot) => {
      const row = rowLayoutsRef.current[spot.properties.id];
      if (!row) return false;
      const rowTop = listYRef.current + row.y;
      return rowTop < offset + height && rowTop + row.height > offset;
    }).map(spot => spot.properties.id);
    onVisibleSpotsChange(visibleSpotIds);
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={closeModal}
      headerTitle={headerTitle}
      isVisible={true}   // Mounted only while open
      onScroll={handleScroll}
      onShow={() => setIsShown(true)}
      overlayStyleOverride={{maxWidth: '95%', width: MAX_CONTENT_WIDTH}}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton={true}
    >
      <Text style={[commonStyles.standardDescriptionText, {padding: 10, textAlign: 'center'}]}>
        There are {spots.length} Spots at this point on the map.
      </Text>
      <View onLayout={handleListLayout}>
        {spots.slice(0, rowCount).map((spot, index) => (
          <React.Fragment key={spot.properties.id.toString()}>
            {index > 0 && <FlatListItemSeparator/>}
            <View onLayout={e => handleRowLayout(spot, e)}>
              <SpotsListItem
                doShowMapThumbnail={true}
                doShowTags={true}
                mapBackgroundUri={mapBackgroundUris[spot.properties.id]}
                onPress={handleSpotPressed}
                pointsView={pointsView}
                spot={spot}
              />
            </View>
          </React.Fragment>
        ))}
      </View>
      {!!attributionText && <Text style={commonStyles.attributionText}>{attributionText}</Text>}
    </ModalWrapper>
  );
};

export default SelectSpotsAtPressModal;
