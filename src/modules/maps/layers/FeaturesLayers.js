import React, {useMemo, useState} from 'react';

import MapboxGL from '@rnmapbox/maps';
import {useSelector} from 'react-redux';

import FeatureHalosLayers from './FeatureHalosLayers';
import FeaturesNotSelectedLayers from './FeaturesNotSelectedLayers';
import FeaturesSelectedLayers from './FeaturesSelectedLayers';
import SampleLayers from './SampleLayers';
import {isEmpty} from '../../../shared/helpers';
import useProject from '../../project/useProject';
import useMapFeatures from '../features/useMapFeatures';
import {MAP_MODES} from '../maps.constants';
import FeaturesReadOnlyLayers from './FeaturesReadOnlyLayers';
import {getUniqFeatures} from './layers.helpers';
import {STRAT_PATTERNS} from '../strat-section/stratSection.constants';
import {MAP_SYMBOLS} from '../symbology/mapSymbology.constants';
import useMapSymbology from '../symbology/useMapSymbology';

const FeaturesLayers = ({mapMode, spotsNotSelected, spotsSelected}) => {
  /* Data Hooks */

  const featureTypesOff = useSelector(state => state.map.featureTypesOff) || [];
  const geometryTypesOff = useSelector(state => state.map.geometryTypesOff) || [];
  const isDragIntervalMode = useSelector(state => state.map.isDragIntervalMode);
  const isShowOnly1stMeas = useSelector(state => state.map.isShowOnly1stMeas);
  const labelTypeOn = useSelector(state => state.map.labelTypeOn);
  const stratSection = useSelector(state => state.map.stratSection);
  const tagTypeForColor = useSelector(state => state.map.tagTypeForColor);
  const tags = useSelector(state => state.project.project?.tags);  // Read by addSymbology for the tag colors

  const {getSpotsAsFeatures} = useMapFeatures();
  const {addSymbology} = useMapSymbology();
  const {isSpotInReadOnlyDataset} = useProject();

  /* Local State */

  const [symbols, setSymbol] = useState({...MAP_SYMBOLS, ...STRAT_PATTERNS});

  /* Derived Variables */

  // Get selected and not selected Spots as features, split into multiple features if multiple orientations
  const featuresNotSelected = useMemo(() => {
      console.log('Getting Spots Not Selected as Features...');
      return getSpotsAsFeatures(addSymbology(spotsNotSelected));
    },
    [spotsNotSelected, stratSection, featureTypesOff, geometryTypesOff, isShowOnly1stMeas, labelTypeOn, tagTypeForColor,
      tags]);

  const featuresSelected = useMemo(() => {
    console.log('Getting Spots Selected as Features...');
    return getSpotsAsFeatures(addSymbology(spotsSelected));
  }, [spotsSelected, stratSection, featureTypesOff, geometryTypesOff, isShowOnly1stMeas, labelTypeOn, tagTypeForColor,
    tags]);

  // Selected point Spots need to be shown in the Unselected Features Layer
  // so we have a point for the selected halo to be around
  const features = [...featuresNotSelected, ...featuresSelected?.filter(spot => spot.geometry.type === 'Point') || []];

  // If in Edit Mode split into Editiable and Read Only features
  const featuresEditable = [];
  const featuresReadOnly = [];
  if (mapMode === MAP_MODES.EDIT) {
    features.forEach((f) => {
      if (isSpotInReadOnlyDataset(f.properties.id)) featuresReadOnly.push(f);
      else featuresEditable.push(f);
    });
  }

  const featuresNotSelectedUniq = getUniqFeatures(featuresNotSelected);
  const featuresSelectedUniq = getUniqFeatures(featuresSelected);

  /* View */

  return (
    <>
      <MapboxGL.Images
        images={symbols}
        onImageMissing={(imageKey) => {
          setSymbol({...symbols, [imageKey]: symbols.default_point});
        }}
      />

      {/* Not Selected Feature Layers (polygons, then lines, then point icons) */}
      {isEmpty(featuresReadOnly) ? <FeaturesNotSelectedLayers features={features}/> : (
        <>
          {/* Editable & Read Only Features Layers */}
          <FeaturesNotSelectedLayers features={featuresEditable}/>
          <FeaturesReadOnlyLayers features={featuresReadOnly}/>
        </>
      )}

      {/* Selected Features Layer */}
      <FeaturesSelectedLayers featuresSelected={isDragIntervalMode ? [] : featuresSelected}/>

      {/* Halos + sample starbursts, pinned just below the point icons (pointLayerNotSelected). Full stack, bottom
       to top: polygons, lines, selected-point halo, tag/geologic color halo, sample starburst, point icon.
       Declared after the feature layers so the point layer exists as the pin anchor. Halos use unique features so
       they are not stacked on top of each other. */}
      <FeatureHalosLayers
        featuresNotSelected={featuresNotSelectedUniq}
        featuresSelected={isDragIntervalMode ? [] : featuresSelectedUniq}
      />
      <SampleLayers features={features}/>
    </>
  );
};

export default FeaturesLayers;
