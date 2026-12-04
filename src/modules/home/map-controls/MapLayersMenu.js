import React, {useEffect, useState} from 'react';
import {Dimensions, FlatList, Platform, Pressable, Text, View} from 'react-native';

import {Icon, ListItem} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import mapLayersMenuStyles from './mapLayersMenu.styles';
import commonStyles from '../../../shared/common.styles';
import {isEmpty} from '../../../shared/helpers';
import * as themes from '../../../shared/styles.constants';
import {SMALL_SCREEN} from '../../../shared/styles.constants';
import FlatListItemSeparator from '../../../shared/ui/FlatListItemSeparator';
import ListEmptyText from '../../../shared/ui/ListEmptyText';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import SectionDivider from '../../../shared/ui/SectionDivider';
import SliderBar from '../../../shared/ui/SliderBar';
import SwitchWrapper from '../../../shared/ui/SwitchWrapper';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {
  findCustomMap,
  getCustomMapsForDatabase,
  getLiveCustomMaps,
  getOverlayOpacity,
  isLiveCustomMapSource,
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
const listSubtitle = `${isWeb ? 'Click' : 'Tap'} a custom map to switch it on and off. Once it is on, open its `
  + 'options to make it an overlay and set its overlay opacity.';
const listItemStyle = [mapLayersMenuStyles.listItem, SMALL_SCREEN && mapLayersMenuStyles.smallScreenListItem];
const titleStyle = [
  commonStyles.listItemTitle, SMALL_SCREEN && mapLayersMenuStyles.smallScreenTitle, mapLayersMenuStyles.title,
];

const MapLayersMenu = ({onTouchOutside, visible, zoomToCustomMap}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const currentBasemap = useSelector(state => state.map.currentBasemap);
  const customEndpoint = useSelector(state => state.connections.databaseEndpoint);
  const customMaps = useSelector(state => state.map.customMaps);
  const offlineMaps = useSelector(state => state.offlineMap.offlineMaps);
  const previewedOfflineMapId = useSelector(state => state.offlineMap.previewedOfflineMapId);

  const {setCustomMapIsOverlay, setCustomMapOpacity, setCustomMapOverlayOn, showCustomMapAsBasemap} = useCustomMap();
  const isConnectionAvailable = useIsConnectionAvailable();
  const {setBasemap} = useMap();
  const {
    canSetDefaultBasemap,
    getMapTilesBbox,
    isDefaultBasemapOnline,
    setDefaultBasemap,
    setOfflineMapTiles,
    stopOfflineMapPreview,
  } = useMapsOffline();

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

  /* Side Effects */

  useEffect(() => {
    if (customEndpoint.isSelected) setMenuTitle(`Map Layers - ${customEndpoint.endpoint}`);
  }, [customEndpoint.isSelected, customEndpoint.endpoint]);

  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', ({window}) => setDimensions(window));
    return () => subscription?.remove();
  }, []);

  /* Event Handlers */

  // Moves the map without changing what is drawn on it: choosing what to show is the row's job and the
  // Basemap/Overlay choice's. Unlike the view button in Manage Custom Maps, it never shows a map that is off.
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
    // Ending a preview puts back the basemap from before it, as Manage Offline Maps does
    if (isPreviewed) return stopOfflineMapPreview();
    if (settingsMap.overlay) await setCustomMapOverlayOn(settingsMap, !isOverlayOn);
    else if (!isShown) await showCustomMapAsBasemap(customMap);
    // Turning the basemap off puts a default one back, or leaves it on when there is none with tiles to draw
    else if (!canSetDefaultBasemap) setMapIdNotTurnedOff(settingsMap.id);
    else await setDefaultBasemap();
  };

  const onOpacityDragged = (settingsMap, opacity) => {
    setOpacitiesBeingDragged({...opacitiesBeingDragged, [settingsMap.id]: opacity});
  };

  const onOpacityPicked = (settingsMap, opacity) => {
    setCustomMapOpacity(settingsMap, opacity);
    setOpacitiesBeingDragged({...opacitiesBeingDragged, [settingsMap.id]: undefined});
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

  // Follows the slider while it is being dragged, so the row and the options keep up with the thumb
  const getOpacityShown = settingsMap => opacitiesBeingDragged[settingsMap.id] ?? getOverlayOpacity(settingsMap);

  const isCurrentBasemap = map => !!currentBasemap?.id && map.id === currentBasemap.id;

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
    return !!attributionText && <Text style={mapLayersMenuStyles.attributionText}>{attributionText}</Text>;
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
    // A download with no tiles has nothing to draw, so it can't be picked, as in Manage Offline Maps. One already
    // on screen can still be turned off.
    const hasNoTiles = isOffline && customMap.count === 0;
    // Says how a tap shows the map, which the outline alone cannot: an outlined map may be either. A map that is
    // off keeps its choice, so it is said dimmed, and an overlay's opacity only while it is drawn.
    const subtitleText = [
      isPreviewed ? 'Previewing offline map' : settingsMap.overlay ? 'Overlay' : 'Basemap',
      isOverlayOn && `${Math.round(getOpacityShown(settingsMap) * 100)}% opacity`,
      isOffline && (hasNoTiles ? 'No tiles downloaded' : `${customMap.count} tiles`),
    ].filter(Boolean).join(' · ');
    return (
      <View key={customMap.id + (isOffline ? 'OfflineCustomMapItem' : 'CustomMapItem')}>
        <ListItem
          containerStyle={listItemStyle}
          disabled={hasNoTiles && !isShown}
          disabledStyle={mapLayersMenuStyles.disabledListItem}
          onPress={() => onCustomMapPressed(customMap, settingsMap, {isOverlayOn, isPreviewed, isShown})}
        >
          <MapThumbnail isSelected={isShown} map={customMap}/>
          <ListItem.Content>
            <ListItem.Title
              ellipsizeMode={'tail'}
              numberOfLines={2}
              style={[titleStyle, isShown && mapLayersMenuStyles.titleOn]}
            >
              {customMap.title || customMap.name || customMap?.id}
            </ListItem.Title>
            <ListItem.Subtitle style={[mapLayersMenuStyles.subtitle, !isShown && mapLayersMenuStyles.subtitleOff]}>
              {subtitleText}
            </ListItem.Subtitle>
            {isShown && mapIdNotTurnedOff === settingsMap.id && (
              <ListItem.Subtitle style={[mapLayersMenuStyles.subtitle, mapLayersMenuStyles.subtitleOff]}>
                Can't turn off: no default basemap is downloaded
              </ListItem.Subtitle>
            )}
          </ListItem.Content>
          {/* One button in the row, so a map's name has the row to itself, most of all on a small screen. Sliders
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

  // Downloaded maps are listed in place of the live ones only when the database can't be reached, and never on web,
  // which has no local tile store. Online, picking a downloaded map would draw its tiles with nothing saying so;
  // Manage Offline Maps' preview does that with a banner, and reads the same device-wide store, so a map downloaded
  // under another project can still be looked at there.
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
        containerStyle={listItemStyle}
        key={map.id + 'DefaultMapItem'}
        onPress={onDefaultMapPressed}
      >
        <MapThumbnail isSelected={isCurrentBasemap(map)} map={map}/>
        <ListItem.Content>
          <ListItem.Title
            ellipsizeMode={'tail'}
            numberOfLines={1}
            style={[titleStyle, isCurrentBasemap(map) && mapLayersMenuStyles.titleOn]}
          >
            {map.title || map.name}
          </ListItem.Title>
          {!isDefaultBasemapOnline && (
            <ListItem.Subtitle style={mapLayersMenuStyles.defaultMapTileCount}>({map.count} tiles)</ListItem.Subtitle>
          )}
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
    <View style={mapLayersMenuStyles.mapOptions}>
      <View style={mapLayersMenuStyles.optionsRow}>
        <View style={mapLayersMenuStyles.showAsGroup}>
          <Text
            style={[
              commonStyles.listItemSubtitle,
              mapLayersMenuStyles.basemapLabel,
              !settingsMap.overlay && mapLayersMenuStyles.pickedLabel,
            ]}
          >
            Basemap
          </Text>
          <SwitchWrapper
            accessibilityLabel={'Draw this map over the basemap instead of as the basemap'}
            onValueChange={val => setCustomMapIsOverlay(customMap, settingsMap, val)}
            value={!!settingsMap.overlay}
          />
          <Text
            style={[
              commonStyles.listItemSubtitle,
              mapLayersMenuStyles.overlayLabel,
              !!settingsMap.overlay && mapLayersMenuStyles.pickedLabel,
            ]}
          >
            Overlay
          </Text>
        </View>
        {/* Only where there is somewhere to go: a map states its extent, a Mapbox style covers the world and has
         none, so a map that cannot be centered on carries no button that would do nothing. Labeled, since the
         options have room for it. A downloaded map always has somewhere: its tiles. */}
        {(isOffline ? customMap.count > 0 : !isEmpty(customMap.bbox)) && (
          <Pressable
            accessibilityRole={'button'}
            onPress={() => (isOffline ? onCenterOnOfflineMap(customMap) : onCenterOnCustomMap(customMap))}
            style={mapLayersMenuStyles.centerButton}
          >
            <Icon
              color={themes.PRIMARY_ACCENT_COLOR}
              name={'map-search-outline'}
              size={20}
              type={'material-community'}
            />
            <Text style={mapLayersMenuStyles.centerLabel}>Center on Map</Text>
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
      <View style={mapLayersMenuStyles.opacityRow}>
        <Text style={commonStyles.listItemSubtitle}>Overlay Opacity {Math.round(opacity * 100)}%</Text>
        <View style={mapLayersMenuStyles.slider}>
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
      overlayStyleOverride={mapLayersMenuStyles.menu}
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
        contentContainerStyle={mapLayersMenuStyles.listContent}
        style={mapLayersMenuStyles.list}
      />
    </ModalWrapper>
  );
};

export default MapLayersMenu;
