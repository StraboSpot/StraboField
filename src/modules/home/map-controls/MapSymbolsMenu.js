import React, {useState} from 'react';
import {FlatList, Image} from 'react-native';

import {ButtonGroup, ListItem} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import commonStyles from '../../../shared/common.styles';
import {isEmpty, toTitleCase} from '../../../shared/helpers';
import * as themes from '../../../shared/styles.constants';
import {MODAL_MIN_WIDTH, SMALL_SCREEN} from '../../../shared/styles.constants';
import FlatListItemSeparator from '../../../shared/ui/FlatListItemSeparator';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import SwitchWrapper from '../../../shared/ui/SwitchWrapper';
import {
  setFeatureTypesOff,
  setGeometryTypesOff,
  setIsShowOnly1stMeas,
  setIsShowSamplesOn,
  setLabelTypeOn,
  setTagTypeForColor,
} from '../../maps/maps.slice';
import {MAP_SYMBOLS} from '../../maps/symbology/mapSymbology.constants';
import styles from '../../measurements/measurements.styles';
import useMeasurements from '../../measurements/useMeasurements';
import {DRAW_ACTION_IMAGES} from '../drawing/drawActionButtons.constants';

const GEOMETRY_TYPE_IMAGE = {
  points: MAP_SYMBOLS.default_point,
  lines: DRAW_ACTION_IMAGES.LINE.ICON,
  polygons: DRAW_ACTION_IMAGES.POLYGON.ICON,
};

const MapSymbolsMenu = ({onTouchOutside, visible}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const featureTypesOff = useSelector(state => state.map.featureTypesOff) || [];
  const geometryTypesOff = useSelector(state => state.map.geometryTypesOff) || [];
  const isShowOnly1stMeas = useSelector(state => state.map.isShowOnly1stMeas);
  const isShowSamplesOn = useSelector(state => state.map.isShowSamplesOn);
  const labelTypeOn = useSelector(state => state.map.labelTypeOn);
  const mapSymbols = useSelector(state => state.map.mapSymbols);
  const tagTypeForColor = useSelector(state => state.map.tagTypeForColor);

  const {getMeasurementLabel} = useMeasurements();

  /* Local State */

  const [isFeatureTypesExpanded, setFeatureTypesExpanded] = useState(true);
  const [isGeometryTypesExpanded, setGeometryTypesExpanded] = useState(true);

  /* Event Handlers */

  const handleShowOnly1stMeas = () => dispatch(setIsShowOnly1stMeas(!isShowOnly1stMeas));

  const handleShowSamplesOn = () => dispatch(setIsShowSamplesOn(!isShowSamplesOn));

  /* Logic Helpers */

  const getSymbolImages = (type) => {
    const matchingKeys = Object.keys(MAP_SYMBOLS).filter(key => key.startsWith(type));
    return matchingKeys.length > 0 ? matchingKeys.map(key => MAP_SYMBOLS[key]) : [MAP_SYMBOLS.default_point];
  };

  const getSymbolTitle = symbol => toTitleCase(getMeasurementLabel(symbol));

  const toggleFeatureTypesOff = (featureType) => {
    let featureTypesOffCopy = [...featureTypesOff];
    const i = featureTypesOffCopy.indexOf(featureType);
    if (i === -1) featureTypesOffCopy.push(featureType);
    else featureTypesOffCopy.splice(i, 1);
    dispatch(setFeatureTypesOff(featureTypesOffCopy));
  };

  const toggleGeometryTypesOff = (geometryType) => {
    let geometryTypesOffCopy = [...geometryTypesOff];
    const i = geometryTypesOffCopy.indexOf(geometryType);
    if (i === -1) geometryTypesOffCopy.push(geometryType);
    else geometryTypesOffCopy.splice(i, 1);
    dispatch(setGeometryTypesOff(geometryTypesOffCopy));
  };

  const toggleLabelTypeOn = () => {
    if (labelTypeOn) dispatch(setLabelTypeOn(undefined));
    else dispatch(setLabelTypeOn('dipOrName'));
  };

  const toggleShowTagColor = () => {
    if (tagTypeForColor) dispatch(setTagTypeForColor(undefined));
    else dispatch(setTagTypeForColor('geologic_unit'));
  };

  /* Render Functions */

  const renderGeometryTypesList = ({item}) => {
    return (
      <ListItem containerStyle={commonStyles.listItemFormField} key={item}>
        <>
          <ListItem.Content
            style={{paddingLeft: 20, justifyContent: 'flex-start', alignItems: 'center', flexDirection: 'row'}}>
            <ListItem.Title style={commonStyles.listItemTitle}>{getSymbolTitle(item)}</ListItem.Title>
            <Image resizeMode={'contain'} source={GEOMETRY_TYPE_IMAGE[item]} style={{height: 24, width: 24}}/>
          </ListItem.Content>
          <SwitchWrapper onValueChange={() => toggleGeometryTypesOff(item)} value={!geometryTypesOff.includes(item)}/>
        </>
      </ListItem>
    );
  };

  const renderSymbolsList = ({item}) => {
    return (
      <ListItem containerStyle={commonStyles.listItemFormField} key={item}>
        <>
          <ListItem.Content
            style={{paddingLeft: 20, justifyContent: 'flex-start', alignItems: 'center', flexDirection: 'row'}}>
            <ListItem.Title style={commonStyles.listItemTitle}>{getSymbolTitle(item)}</ListItem.Title>
            {getSymbolImages(item).map((source, i) => (
              <Image key={i} resizeMode={'contain'} source={source} style={{height: 20, width: 24}}/>
            ))}
          </ListItem.Content>
          <SwitchWrapper onValueChange={() => toggleFeatureTypesOff(item)} value={!featureTypesOff.includes(item)}/>
        </>
      </ListItem>
    );
  };

  /* View */

  return (
    <ModalWrapper
      closeModal={onTouchOutside}
      fullscreen={SMALL_SCREEN}
      headerTitle={'Map Symbols'}
      isVisible={visible}
      onBackdropPress={onTouchOutside}
      overlayStyleOverride={{...overlayStyles.overlayMapMenuPosition, height: 'auto', width: MODAL_MIN_WIDTH}}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton={SMALL_SCREEN}
    >
      <FlatList
        ListHeaderComponent={
          <>
            {!isEmpty(mapSymbols) && (
              <>
                <ListItem.Accordion
                  containerStyle={commonStyles.listItemFormField}
                  content={
                    <ListItem.Content>
                      <ListItem.Title style={commonStyles.listItemTitle}>Feature Types</ListItem.Title>
                    </ListItem.Content>
                  }
                  isExpanded={isFeatureTypesExpanded}
                  key={'feature_types'}
                  onPress={() => setFeatureTypesExpanded(!isFeatureTypesExpanded)}
                >
                  <FlatListItemSeparator/>
                  <FlatList
                    ItemSeparatorComponent={FlatListItemSeparator}
                    data={mapSymbols}
                    keyExtractor={item => item}
                    renderItem={renderSymbolsList}
                  />
                </ListItem.Accordion>
              </>
            )}

            <ListItem.Accordion
              containerStyle={commonStyles.listItemFormField}
              content={
                <ListItem.Content>
                  <ListItem.Title style={commonStyles.listItemTitle}>Geometry Types</ListItem.Title>
                </ListItem.Content>
              }
              isExpanded={isGeometryTypesExpanded}
              key={'geometry_types'}
              onPress={() => setGeometryTypesExpanded(!isGeometryTypesExpanded)}
            >
              <FlatListItemSeparator/>
              <FlatList
                ItemSeparatorComponent={FlatListItemSeparator}
                data={['points', 'lines', 'polygons']}
                keyExtractor={item => item}
                renderItem={renderGeometryTypesList}
              />
            </ListItem.Accordion>

            <FlatListItemSeparator/>

            <ListItem containerStyle={commonStyles.listItemFormField} key={'spotLabels'}>
              <>
                <ListItem.Content>
                  <ListItem.Title style={commonStyles.listItemTitle}>Labels</ListItem.Title>
                </ListItem.Content>
                <SwitchWrapper onValueChange={toggleLabelTypeOn} value={labelTypeOn !== undefined}/>
              </>
            </ListItem>
            {labelTypeOn && (
              <ButtonGroup
                buttonStyle={{paddingVertical: 4}}
                buttons={['Dip/Plunge\nor Name', 'Dip/Plunge\nOnly', 'Spot Name\nOnly']}
                // Two-line labels outgrow the fixed 40pt height at larger Dynamic Type sizes, so let it grow
                containerStyle={[styles.measurementDetailSwitches, {height: 'auto', minHeight: 40}]}
                onPress={i => dispatch(setLabelTypeOn(i === 0 ? 'dipOrName' : i === 1 ? 'dip' : 'name'))}
                selectedButtonStyle={{backgroundColor: themes.PRIMARY_ACCENT_COLOR}}
                selectedIndex={labelTypeOn === 'dipOrName' ? 0 : labelTypeOn === 'dip' ? 1 : 2}
                textStyle={{color: themes.PRIMARY_ACCENT_COLOR, fontSize: themes.SMALL_TEXT_SIZE, textAlign: 'center'}}
              />
            )}

            <FlatListItemSeparator/>

            <ListItem containerStyle={commonStyles.listItemFormField} key={'Only1stMeas'}>
              <>
                <ListItem.Content>
                  <ListItem.Title style={commonStyles.listItemTitle}>Only 1st Measurements</ListItem.Title>
                </ListItem.Content>
                <SwitchWrapper onValueChange={handleShowOnly1stMeas} value={isShowOnly1stMeas}/>
              </>
            </ListItem>

            <FlatListItemSeparator/>

            <ListItem containerStyle={commonStyles.listItemFormField} key={'tag_color'}>
              <>
                <ListItem.Content>
                  <ListItem.Title style={commonStyles.listItemTitle}>Geologic Unit / Tag Colors</ListItem.Title>
                </ListItem.Content>
                <SwitchWrapper onValueChange={toggleShowTagColor} value={tagTypeForColor !== undefined}/>
              </>
            </ListItem>
            {tagTypeForColor && (
              <ButtonGroup
                buttons={['Geologic Unit', 'Tag']}
                containerStyle={styles.measurementDetailSwitches}
                onPress={i => dispatch(setTagTypeForColor(i === 0 ? 'geologic_unit' : 'tag'))}
                selectedButtonStyle={{backgroundColor: themes.PRIMARY_ACCENT_COLOR}}
                selectedIndex={tagTypeForColor === 'geologic_unit' ? 0 : 1}
                textStyle={{color: themes.PRIMARY_ACCENT_COLOR, fontSize: themes.SMALL_TEXT_SIZE}}
              />
            )}

            <FlatListItemSeparator/>

            <ListItem containerStyle={commonStyles.listItemFormField} key={'samples'}>
              <>
                <ListItem.Content>
                  <ListItem.Title style={commonStyles.listItemTitle}>Show Samples</ListItem.Title>
                </ListItem.Content>
                <SwitchWrapper onValueChange={handleShowSamplesOn} value={isShowSamplesOn}/>
              </>
            </ListItem>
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

export default MapSymbolsMenu;
