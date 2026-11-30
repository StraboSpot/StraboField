import React, {useEffect, useState} from 'react';
import {Dimensions, FlatList, Platform, Pressable, Text, View} from 'react-native';

import {Icon, ListItem} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import commonStyles from '../../../shared/common.styles';
import {isEmpty} from '../../../shared/helpers';
import * as themes from '../../../shared/styles.constants';
import {SMALL_SCREEN} from '../../../shared/styles.constants';
import FlatListItemSeparator from '../../../shared/ui/FlatListItemSeparator';
import ListEmptyText from '../../../shared/ui/ListEmptyText';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import SectionDivider from '../../../shared/ui/SectionDivider';
import SliderBar from '../../../shared/ui/SliderBar';
import SwitchWrapper from '../../../shared/ui/SwitchWrapper';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {
  findCustomMap, getCustomMapsForDatabase, getLiveCustomMaps, getOverlayOpacity, isLiveCustomMapSource,
} from '../../maps/custom-maps/customMaps.helpers';
import useCustomMap from '../../maps/custom-maps/useCustomMap';
import {BASEMAPS} from '../../maps/maps.constants';
import {getAttributionText, isDefaultMap} from '../../maps/maps.helpers';
import MapThumbnail from '../../maps/MapThumbnail';
import {isPreviewedMap} from '../../maps/offline-maps/offlineMaps.helpers';
import {clearedOfflineMapPreview} from '../../maps/offline-maps/offlineMaps.slice';
import useMapsOffline from '../../maps/offline-maps/useMapsOffline';
import useMap from '../../maps/useMap';

// Web has no local tile store, so offline maps are never listed and every basemap comes from its online tile URL.
const isWeb = Platform.OS === 'web';
const listItemStyle = {paddingHorizontal: 10, paddingVertical: 5};
const listSubtitle = `${isWeb ? 'Click' : 'Tap'} a custom map to switch it on and off. Once it is on, open its `
  + 'options to make it an overlay and set its overlay opacity.';
const menuStyle = {...overlayStyles.overlayMapMenuPosition, height: '80%'};
// Options take the width of the list rather than lining up under the map's name: there are only ever one map's
// worth open, so nothing is gained by indenting them, and the slider wants every pixel it can get.
// Web sets these apart differently: its small text is 10px against 14, and its switch is a plain checkbox, so
// the rows come out tighter than on a device and need the gap between the map and its options put back by hand.
const mapOptionsStyle = {
  paddingBottom: 10,
  paddingHorizontal: SMALL_SCREEN ? 20 : 10,
  paddingTop: isWeb ? 10 : 0,
};
const centerButtonStyle = {alignItems: 'center', flexDirection: 'row'};
const centerLabelStyle = {
  color: themes.PRIMARY_ACCENT_COLOR,
  fontSize: themes.SMALL_TEXT_SIZE,
  paddingLeft: 5,
};
const opacityRowStyle = {alignItems: 'center', flexDirection: 'row', paddingTop: isWeb ? 2 : 8};
const optionsRowStyle = {alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between'};
const showAsGroupStyle = {alignItems: 'center', flexDirection: 'row'};
// Spaced from the switch only, so Basemap starts in line with the thumbnail and the opacity label below
const basemapLabelStyle = {paddingRight: 8};
const overlayLabelStyle = {paddingLeft: 8};
// The side the switch is set to reads darker, so the switch says which it is without being on or off
const pickedLabelStyle = {color: themes.PRIMARY_TEXT_COLOR};
const sliderStyle = {flex: 1, paddingLeft: 10};
const subtitleStyle = {paddingTop: 2};
const subtitleOffStyle = {color: themes.MEDIUMGREY};
const smallScreenItemStyle = SMALL_SCREEN && {minHeight: 50, paddingHorizontal: 20, paddingVertical: 8};
const smallScreenTitleStyle = SMALL_SCREEN && {fontSize: 16, fontWeight: '500'};
// ListItem.Content lays its children out with alignItems flex-start, which sizes a title to its own text rather
// than to the row. Without a width to fill there is nothing for numberOfLines to trim against, so a long name
// runs on under the button beside it instead of ending in an ellipsis.
const titleStyle = {width: '100%'};
const attributionTextStyle = {
  color: themes.DARKGREY,
  fontSize: themes.SMALL_TEXT_SIZE,
  paddingBottom: 10,
  paddingHorizontal: 20,
  paddingTop: 20,
  textAlign: 'center',
};

const MapLayersMenu = ({onTouchOutside, visible, zoomToCustomMap}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const currentBasemap = useSelector(state => state.map.currentBasemap);
  const customEndpoint = useSelector(state => state.connections.databaseEndpoint);
  const customMaps = useSelector(state => state.map.customMaps);
  // The default basemaps are on the internet whichever database is selected. The custom maps listed are the
  // selected database's, so they follow useIsConnectionAvailable instead.
  const {isInternetReachable} = useSelector(state => state.connections.isOnline);
  const offlineMaps = useSelector(state => state.offlineMap.offlineMaps);
  const previewedOfflineMapId = useSelector(state => state.offlineMap.previewedOfflineMapId);

  const {setCustomMapIsOverlay, setCustomMapOpacity, setCustomMapOverlayOn} = useCustomMap();
  const isConnectionAvailable = useIsConnectionAvailable();
  const {setBasemap} = useMap();
  const {getMapTilesBbox, setOfflineMapTiles, stopOfflineMapPreview} = useMapsOffline();

  /* Local State */

  const [dimensions, setDimensions] = useState(Dimensions.get('window'));
  // The custom basemap a tap could not turn off, offline with no default basemap downloaded to put in its place.
  // Said under the map, since the tap otherwise looks like it did nothing; cleared by the next tap on any map.
  const [mapIdNotTurnedOff, setMapIdNotTurnedOff] = useState();
  const [menuTitle, setMenuTitle] = useState('Map Layers');
  // Held only while a slider is being dragged, so the percentage keeps up with the thumb. The map is redrawn, and
  // the project written, when the drag ends rather than at every step of it.
  const [opacitiesBeingDragged, setOpacitiesBeingDragged] = useState({});
  // The one map whose options are open, so the list stays a list of maps rather than a stack of control panels
  const [optionsMapIdShown, setOptionsMapIdShown] = useState();

  /* Derived Variables */

  const isDefaultBasemapOnline = isWeb || isInternetReachable;

  /* Side Effects */

  useEffect(() => {
    if (customEndpoint.isSelected) setMenuTitle(`Map Layers - ${customEndpoint.endpoint}`);
  }, [customEndpoint.isSelected, customEndpoint.endpoint]);

  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', ({window}) => setDimensions(window));
    return () => subscription?.remove();
  }, []);

  /* Event Handlers */

  // Moves the map without changing what is drawn on it, which is the one thing this menu could not do: choosing
  // what to show is already the row's job and the Basemap/Overlay choice's. So it leaves an overlay exactly
  // that, rather than making it the basemap the way the same button does in Manage Custom Maps.
  const onCenterOnCustomMap = (customMap) => {
    zoomToCustomMap?.(customMap.bbox);
    SMALL_SCREEN && onTouchOutside();
  };

  // Offline, a map is only what was downloaded of it, so it is framed by its tiles rather than its stated
  // extent - which is the whole map, most of it blank here, and which a Mapbox style does not have at all.
  const onCenterOnOfflineMap = async (offlineMap) => {
    try {
      const bbox = await getMapTilesBbox(offlineMap.id);
      if (isEmpty(bbox)) return console.warn('No tiles found to center on for', offlineMap.id);
      onCenterOnCustomMap({bbox: bbox.join(',')});
    }
    catch (err) {
      console.error('Error centering on offline map', err);
    }
  };

  // A tap switches a custom map on and off as its Basemap/Overlay choice says, never changing that choice
  const onCustomMapPressed = async (customMap, settingsMap, {isOverlayOn, isPreviewed, isShown}) => {
    clearRowStates();
    // Ending a preview puts back the basemap from before it, as Manage Offline Maps does. No overlay is drawn
    // during a preview, so showing one ends it too.
    if (isPreviewed || (previewedOfflineMapId && settingsMap.overlay)) await stopOfflineMapPreview();
    if (isPreviewed) return;
    if (settingsMap.overlay) setCustomMapOverlayOn(settingsMap, !isOverlayOn);
    else if (!isShown) await onSetBasemap(customMap);
    // Turning the basemap off puts a default one back, or leaves it on when there is none with tiles to draw
    else if (!isDefaultBasemapOnline && !getOfflineDefaultBasemap()) setMapIdNotTurnedOff(settingsMap.id);
    else await setDefaultBasemap();
  };

  const onOpacityDragged = (settingsMap, opacity) => {
    setOpacitiesBeingDragged({...opacitiesBeingDragged, [settingsMap.id]: opacity});
  };

  const onOpacityPicked = (settingsMap, opacity) => {
    setCustomMapOpacity(settingsMap, opacity);
    setOpacitiesBeingDragged({...opacitiesBeingDragged, [settingsMap.id]: undefined});
  };

  // Picking a map here ends any offline map preview, since both of these set a basemap of their own
  const onSetBasemap = async (customMap) => {
    dispatch(clearedOfflineMapPreview());
    if (isWeb || (isConnectionAvailable && customMap.url)) await setBasemap(customMap.id);
    else await setOfflineMapTiles(customMap);
  };

  // Options are only open on a map on screen, and it stays on screen, drawn the other way: the basemap becomes an
  // overlay over the default basemap, and the overlay becomes the basemap.
  const onShowAsPicked = async (customMap, settingsMap, isOverlay) => {
    if (isOverlay) await setDefaultBasemap();
    setCustomMapIsOverlay(settingsMap, isOverlay);
    if (!isOverlay) await onSetBasemap(customMap);
  };

  const onToggleOptionsShown = (settingsMap) => {
    setOptionsMapIdShown(optionsMapIdShown === settingsMap.id ? undefined : settingsMap.id);
  };

  /* Logic Helpers */

  // A tap on any map may take the one with open options off screen, and leaves the can't-turn-off note out of date
  const clearRowStates = () => {
    setOptionsMapIdShown(undefined);
    setMapIdNotTurnedOff(undefined);
  };

  // Offline, the first default basemap with tiles downloaded to the device, which is Topo if it has them
  const getOfflineDefaultBasemap = () => BASEMAPS.map(map => offlineMaps[map.id]).find(map => map?.count > 0);

  // Follows the slider while it is being dragged, so the row and the options keep up with the thumb
  const getOpacityShown = settingsMap => opacitiesBeingDragged[settingsMap.id] ?? getOverlayOpacity(settingsMap);

  const isCurrentBasemap = map => !!currentBasemap?.id && map.id === currentBasemap.id;

  // Puts a default basemap back in place of a custom map: Mapbox Topo online, and offline a downloaded one. With
  // none downloaded it is Topo anyway, since a map made an overlay cannot stay the basemap too.
  const setDefaultBasemap = async () => {
    const offlineDefaultMap = !isDefaultBasemapOnline && getOfflineDefaultBasemap();
    if (offlineDefaultMap) await setOfflineMapTiles(offlineDefaultMap);
    else await setBasemap(null);
  };

  const setMap = async (map) => {
    dispatch(clearedOfflineMapPreview());
    await setBasemap(map.id);
    SMALL_SCREEN && onTouchOutside();
  };

  /* Render Functions */

  // Credit for the maps listed and for the tiles drawn beside their names. The map's own attribution control
  // speaks only for the map being rendered, and the thumbnails here include tiles bundled with the app.
  const renderAttribution = () => {
    const attributionText = getAttributionText(
      [...BASEMAPS, ...getLiveCustomMaps(customMaps), ...Object.values(offlineMaps)]);
    return !!attributionText && <Text style={attributionTextStyle}>{attributionText}</Text>;
  };

  // Shown as the basemap, or drawn over whichever basemap is showing, as its Basemap/Overlay choice says. A map
  // downloaded under another project is not in the project, so its settings are kept on the downloaded copy instead.
  const renderCustomMapItem = (customMap, isOffline) => {
    const settingsMap = isOffline ? findCustomMap(customMaps, customMap) || customMap : customMap;
    // A previewed map is the basemap until the preview stops, so it shows as that and not as an overlay, and no
    // overlay is drawn over it. Overlay settings are left alone and apply again once the preview stops.
    const isPreviewed = isPreviewedMap(customMap, previewedOfflineMapId);
    const isOverlayOn = !!settingsMap.overlay && !!settingsMap.isViewable && !previewedOfflineMapId;
    // Outlined whenever the map is on screen, whichever way it is drawn, so the outline answers what a tap did
    const isShown = isCurrentBasemap(customMap) || isPreviewed || isOverlayOn;
    // Options are only for a map on screen, and none while previewed: the preview draws the map as the basemap
    // whatever it is set to, and starting it already centers on the map.
    const hasOptions = isShown && !isPreviewed;
    const isOptionsShown = hasOptions && optionsMapIdShown === settingsMap.id;
    // Says how a tap shows the map, which the outline alone cannot: an outlined map may be either. A map that is
    // off keeps its choice, so it is said dimmed, and an overlay's opacity only while it is drawn.
    const subtitleText = [
      isPreviewed ? 'Previewing offline map' : settingsMap.overlay ? 'Overlay' : 'Basemap',
      isOverlayOn && `${Math.round(getOpacityShown(settingsMap) * 100)}% opacity`,
      isOffline && `${customMap.count} tiles`,
    ].filter(Boolean).join(' · ');
    return (
      <View key={customMap.id + (isOffline ? 'OfflineCustomMapItem' : 'CustomMapItem')}>
        <ListItem
          containerStyle={[listItemStyle, smallScreenItemStyle]}
          onPress={() => onCustomMapPressed(customMap, settingsMap, {isOverlayOn, isPreviewed, isShown})}
        >
          <MapThumbnail isSelected={isShown} map={customMap}/>
          <ListItem.Content>
            <ListItem.Title
              ellipsizeMode={'tail'}
              numberOfLines={2}
              style={[commonStyles.listItemTitle, smallScreenTitleStyle, titleStyle]}
            >
              {customMap.title || customMap.name || customMap?.id}
            </ListItem.Title>
            <ListItem.Subtitle style={[commonStyles.listItemSubtitle, subtitleStyle, !isShown && subtitleOffStyle]}>
              {subtitleText}
            </ListItem.Subtitle>
            {isShown && mapIdNotTurnedOff === settingsMap.id && (
              <ListItem.Subtitle style={[commonStyles.listItemSubtitle, subtitleStyle, subtitleOffStyle]}>
                Can't turn off: no default basemap is downloaded
              </ListItem.Subtitle>
            )}
          </ListItem.Content>
          {/* One button in the row instead of the three that used to be, so a map's name has the row to itself.
           What those three did is no narrower on a small screen, which is where the name lost most. Sliders
           rather than a chevron, which is kept for collapsing groups of maps; filled while the options are open. */}
          {hasOptions && (
            <Icon
              accessibilityLabel={isOptionsShown ? 'Hide this map\'s options' : 'Show this map\'s options'}
              color={themes.PRIMARY_ACCENT_COLOR}
              name={isOptionsShown ? 'options' : 'options-outline'}
              onPress={() => onToggleOptionsShown(settingsMap)}
              type={'ionicon'}
            />
          )}
        </ListItem>
        {isOptionsShown && renderMapOptions(customMap, settingsMap, isOverlayOn, isOffline)}
      </View>
    );
  };

  // Downloaded maps stand in for the live ones only when there is nothing to serve those: web has no local tile
  // store, and while the tiles can be reached, picking a downloaded map would show its tiles with nothing saying
  // so. Previewing from Manage Offline Maps is that, with a label, and it reads the same device-wide store, so a
  // map downloaded under another project is still reachable.
  const renderCustomMapListForConnection = () => isWeb || isConnectionAvailable ? renderCustomMapsList()
    : renderOfflineCustomMapsList();

  const renderCustomMapsList = () => {
    const sectionTitle = 'Custom Maps';
    const customMapsToDisplay = getCustomMapsForDatabase(customMaps, customEndpoint.isSelected)
      .filter(customMap => isLiveCustomMapSource(customMap.source));

    return (
      <View key={'CustomMapsList'}>
        <SectionDivider dividerText={sectionTitle} subtitle={listSubtitle}/>
        <FlatList
          ItemSeparatorComponent={FlatListItemSeparator}
          ListEmptyComponent={<ListEmptyText text={`No ${sectionTitle}`}/>}
          data={customMapsToDisplay}
          keyExtractor={item => item.id + 'CustomMap'}
          renderItem={({item}) => renderCustomMapItem(item)}
        />
      </View>
    );
  };

  const renderDefaultBasemapsList = () => {
    let sectionTitle = 'Default Basemaps';
    let mapsToDisplay = BASEMAPS;
    if (!isDefaultBasemapOnline) {
      mapsToDisplay = Object.values(offlineMaps).filter(isDefaultMap);
      sectionTitle = 'Offline Default Basemaps';
    }
    return (
      <View key={'DefaultMapsList'}>
        <SectionDivider dividerText={sectionTitle}/>
        <FlatList
          ItemSeparatorComponent={FlatListItemSeparator}
          ListEmptyComponent={<ListEmptyText text={`No ${sectionTitle}`}/>}
          data={mapsToDisplay}
          keyExtractor={item => item.id + 'DefaultMap'}
          renderItem={({item}) => renderDefaultMapItem(item)}
          scrollEnabled={false}
        />
      </View>
    );
  };

  const renderDefaultMapItem = (map) => {
    const onDefaultMapPressed = () => {
      clearRowStates();
      return isDefaultBasemapOnline ? setMap(map) : setOfflineMapTiles(map);
    };
    return (
      <ListItem
        containerStyle={[listItemStyle, smallScreenItemStyle]}
        key={map.id + 'DefaultMapItem'}
        onPress={onDefaultMapPressed}
      >
        <MapThumbnail isSelected={isCurrentBasemap(map)} map={map}/>
        <ListItem.Content>
          <ListItem.Title
            ellipsizeMode={'tail'}
            numberOfLines={1}
            style={[commonStyles.listItemTitle, smallScreenTitleStyle, titleStyle]}
          >
            {map.title || map.name}
          </ListItem.Title>
          {!isInternetReachable
            && <ListItem.Subtitle style={{paddingTop: 5}}>({map.count} tiles)</ListItem.Subtitle>}
        </ListItem.Content>
        {/* Only offline, where a default basemap is its downloaded tiles and so has an area to go to. Online it
         covers the world, and there is nowhere in particular to center on. */}
        {!isDefaultBasemapOnline && map.count > 0 && (
          <Icon
            accessibilityLabel={'Center on map'}
            color={themes.PRIMARY_ACCENT_COLOR}
            name={'map-search-outline'}
            onPress={() => onCenterOnOfflineMap(map)}
            type={'material-community'}
          />
        )}
      </ListItem>
    );
  };

  // Everything a map can be told to do, opened under the map it belongs to. Only one map's options are open at a
  // time, which is what lets the opacity slider simply be here for an overlay: the list cannot become a wall of
  // sliders, so the slider needs no button of its own to sit behind. The switch is labeled on both sides, since it
  // picks between the two rather than turning anything on: turning the map on and off is the row's job.
  const renderMapOptions = (customMap, settingsMap, isOverlayOn, isOffline) => (
    <View style={mapOptionsStyle}>
      <View style={optionsRowStyle}>
        <View style={showAsGroupStyle}>
          <Text style={[commonStyles.listItemSubtitle, basemapLabelStyle, !settingsMap.overlay && pickedLabelStyle]}>
            Basemap
          </Text>
          <SwitchWrapper
            accessibilityLabel={'Draw this map over the basemap instead of as the basemap'}
            onValueChange={val => onShowAsPicked(customMap, settingsMap, val)}
            value={!!settingsMap.overlay}
          />
          <Text style={[commonStyles.listItemSubtitle, overlayLabelStyle, !!settingsMap.overlay && pickedLabelStyle]}>
            Overlay
          </Text>
        </View>
        {/* Only where there is somewhere to go: a map states its extent, a Mapbox style covers the world and has
         none, so a map that cannot be centered on carries no button that would do nothing. Named now that it
         is out of the row, where the icon had to say it alone. A downloaded map always has somewhere: its tiles. */}
        {(isOffline ? customMap.count > 0 : !isEmpty(customMap.bbox)) && (
          <Pressable
            accessibilityRole={'button'}
            onPress={() => (isOffline ? onCenterOnOfflineMap(customMap) : onCenterOnCustomMap(customMap))}
            style={centerButtonStyle}
          >
            <Icon
              color={themes.PRIMARY_ACCENT_COLOR}
              name={'map-search-outline'}
              size={20}
              type={'material-community'}
            />
            <Text style={centerLabelStyle}>Center on Map</Text>
          </Pressable>
        )}
      </View>
      {isOverlayOn && renderOpacityRow(settingsMap)}
    </View>
  );

  const renderOfflineCustomMapsList = () => {
    const sectionTitle = 'Offline Custom Maps';
    // Read straight from the device-wide offline store so downloaded maps show regardless of the loaded project.
    const offlineCustomMapsToDisplay = Object.values(offlineMaps).filter(offlineMap => !isDefaultMap(offlineMap));

    return (
      <View key={'OfflineCustomMapsList'}>
        <SectionDivider dividerText={sectionTitle} subtitle={listSubtitle}/>
        <FlatList
          ItemSeparatorComponent={FlatListItemSeparator}
          ListEmptyComponent={<ListEmptyText text={`No ${sectionTitle}`}/>}
          data={offlineCustomMapsToDisplay}
          keyExtractor={item => item.id + 'OfflineCustomMap'}
          renderItem={({item}) => renderCustomMapItem(item, true)}
        />
      </View>
    );
  };

  const renderOpacityRow = (settingsMap) => {
    const opacity = getOpacityShown(settingsMap);
    return (
      <View style={opacityRowStyle}>
        <Text style={commonStyles.listItemSubtitle}>Overlay Opacity {Math.round(opacity * 100)}%</Text>
        <View style={sliderStyle}>
          <SliderBar
            isHideLabels
            maximumValue={1}
            minimumValue={0.05}
            onSlidingComplete={val => onOpacityPicked(settingsMap, val)}
            onValueChange={val => onOpacityDragged(settingsMap, val)}
            step={0.05}
            value={opacity}
          />
        </View>
      </View>
    );
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={onTouchOutside}
      fullscreen={SMALL_SCREEN}
      headerTitle={menuTitle}
      isVisible={visible}
      onBackdropPress={onTouchOutside}
      overlayStyleOverride={menuStyle}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton={SMALL_SCREEN}
    >
      <FlatList
        ListFooterComponent={renderAttribution()}
        ListHeaderComponent={
          <>
            {renderDefaultBasemapsList()}
            {renderCustomMapListForConnection()}
          </>
        }
        contentContainerStyle={{
          paddingVertical: SMALL_SCREEN ? 20 : 0,
          flexGrow: SMALL_SCREEN ? 1 : 0,
        }}
        style={{width: '100%'}}
      />
    </ModalWrapper>
  );
};

export default MapLayersMenu;
