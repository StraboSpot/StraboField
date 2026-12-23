import * as turf from '@turf/turf';
import {useToast} from 'react-native-toast-notifications';
import {useDispatch, useSelector, useStore} from 'react-redux';

import {getSpotsToReopenGap} from './stratSection.helpers';
import useStratSectionCalculations from './useStratSectionCalculations';
import {getNewUUID, isEmpty, isSameId} from '../../../shared/helpers';
import useForm from '../../form/useForm';
import {setActiveDatasets} from '../../project/projects.slice';
import {editedOrCreatedSpots} from '../../spots/spots.slice';
import useSpots from '../../spots/useSpots';
import {clearedSpotsInMapExtentIds} from '../maps.slice';

const useStratSection = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const activeDatasetsIds = useSelector(state => state.project.activeDatasetsIds);
  const datasets = useSelector(state => state.project.datasets) || {};
  const store = useStore();
  const stratSection = useSelector(state => state.map.stratSection);

  const {getSurvey} = useForm();
  const {
    deleteSpot,
    getAllIntervalSpotsOnStratSection,
    getAllSpotsOnStratSection,
    getReadOnlyDeleteMessage,
    getSpotWithThisStratSection,
  } = useSpots();
  const {calculateIntervalGeometry, moveSpotsUpOrDownByPixels} = useStratSectionCalculations();
  const toast = useToast();

  /* Exported Functions */

  // Intervals on a strat section can belong to datasets other than the active ones, and an inactive interval
  // is simply not drawn, so the section opens with gaps in the column or empty altogether. Turn those
  // datasets on so the section is whole, and tell the user which ones were turned on and why.
  const activateDatasetsWithIntervals = (stratSectionId) => {
    const intervals = getAllIntervalSpotsOnStratSection(stratSectionId);
    const datasetsToActivate = Object.values(datasets).filter(
      dataset => !activeDatasetsIds.some(id => isSameId(id, dataset.id))
        && intervals.some(interval => dataset.spotIds?.some(id => isSameId(id, interval.properties.id))));
    if (isEmpty(datasetsToActivate)) return;

    datasetsToActivate.forEach(dataset => dispatch(setActiveDatasets({bool: true, dataset: dataset.id})));
    dispatch(clearedSpotsInMapExtentIds());
    const datasetNames = datasetsToActivate.map(dataset => dataset.name).join(', ');
    toast.show(`${datasetsToActivate.length === 1 ? 'Dataset' : 'Datasets'} ${datasetNames} turned on`
      + ' to show all the intervals on this strat section.', {duration: 5000});
  };

  // Create a new strat section interval, separating the fields to their respective objects
  const createInterval = (stratSectionId, data) => {
    let geojsonObj = {};
    geojsonObj.properties = {
      'strat_section_id': stratSectionId,
      'surface_feature': {'surface_feature_type': 'strat_interval'},
      'sed': {},
    };
    if (data.interval_type) geojsonObj.properties.sed.character = data.interval_type;

    // Interval fields in Add Interval
    const intervalSurvey = getSurvey(['sed', 'interval']);
    const intervalFieldNames = intervalSurvey.map(f => f.name);
    const intervalFieldNamesFiltered = intervalFieldNames.filter(n => n !== 'interval_type');
    const intervalFields = intervalFieldNamesFiltered.reduce((acc, name) => {
      if (data?.[name]) acc[name] = data[name];
      return acc;
    }, {});
    if (!isEmpty(intervalFields)) geojsonObj.properties.sed.interval = intervalFields;

    // Bedding fields in Add Interval
    const beddingSurvey = getSurvey(['sed', 'bedding']);
    const beddingFieldNames = beddingSurvey.map(f => f.name);
    let beddingFields = [];
    Object.entries(data).map(([key, value]) => {
      if (key.slice(-2) !== '_1' && beddingFieldNames.includes(key)) {
        if (!beddingFields[0]) beddingFields.push({});
        beddingFields[0][key] = value;
      }
      else if (key.slice(-2) === '_1' && beddingFieldNames.includes(key.slice(0, -2))) {
        if (!beddingFields[0]) beddingFields.push({});
        if (!beddingFields[1]) beddingFields.push({});
        beddingFields[1][key.slice(0, -2)] = value;
      }
    });
    if (!isEmpty(beddingFields)) geojsonObj.properties.sed.bedding = {'beds': beddingFields};

    const beddingSharedSurvey = data.interval_type === 'interbedded' || data.interval_type === 'bed_mixed_lit'
      ? getSurvey(['sed', 'bedding_shared_interbedded'])
      : getSurvey(['sed', 'bedding_shared_package']);
    const beddingSharedFieldNames = beddingSharedSurvey.map(f => f.name);
    let beddingSharedFields = beddingSharedFieldNames.reduce((acc, name) => {
      if (data?.[name]) acc[name] = data[name];
      return acc;
    }, {});
    if (!isEmpty(beddingSharedFields)) {
      if (!geojsonObj.properties.sed.bedding) geojsonObj.properties.sed.bedding = {};
      geojsonObj.properties.sed.bedding = {...geojsonObj.properties.sed.bedding, ...beddingSharedFields};
    }

    // Lithology fields in Add Interval (only fields from Lithology & Texture needed)
    const lithologiesLithologySurvey = getSurvey(['sed', 'lithology']);
    const lithologiesTextureSurvey = getSurvey(['sed', 'texture']);
    const lithologiesLithologyFieldNames = lithologiesLithologySurvey.map(f => f.name);
    const lithologiesTextureFieldNames = lithologiesTextureSurvey.map(f => f.name);
    const lithologiesFieldNames = [...lithologiesLithologyFieldNames, ...lithologiesTextureFieldNames];
    let lithologiesFields = [];
    Object.entries(data).map(([key, value]) => {
      if (key.slice(-2) !== '_1' && lithologiesFieldNames.includes(key)) {
        if (!lithologiesFields[0]) lithologiesFields.push({});
        lithologiesFields[0][key] = value;
      }
      else if (key.slice(-2) === '_1' && lithologiesFieldNames.includes(key.slice(0, -2))) {
        if (!lithologiesFields[0]) lithologiesFields.push({});
        if (!lithologiesFields[1]) lithologiesFields.push({});
        lithologiesFields[1][key.slice(0, -2)] = value;
      }
    });
    if (!isEmpty(lithologiesFields)) {
      geojsonObj.properties.sed.lithologies = lithologiesFields.map(l => ({...l, id: getNewUUID()}));
    }

    geojsonObj.geometry = calculateIntervalGeometry(stratSectionId, geojsonObj.properties.sed);
    return geojsonObj;
  };

  // Move intervals and Spots in column to close gap after target interval deleted. The gap is closed first, from the
  // column as it stands, so only for an interval that deleteSpot will go on to delete - otherwise the column would
  // shift around an interval still in place. Undoing the delete opens the gap again.
  const deleteInterval = (targetInterval) => {
    // deleteSpot refuses when getReadOnlyDeleteMessage has a reason
    const isDeleteAllowed = !getReadOnlyDeleteMessage(targetInterval);
    const stratSectionId = targetInterval.properties.strat_section_id;
    let onUndone;
    if (isDeleteAllowed && turf.getGeom(targetInterval)) {
      const targetIntervalExtent = turf.bbox(targetInterval);
      const targetIntervalHeight = targetIntervalExtent[3] - targetIntervalExtent[1];
      const isCore = isNegativeColumn();
      const spotsBefore = getAllSpotsOnStratSection(stratSectionId);
      // For core: move spots below the deleted interval up (less negative) to close the gap.
      // For normal: move spots above the deleted interval down to close the gap.
      const movedSpotIds = moveSpotsUpOrDownByPixels(stratSectionId, targetIntervalExtent[isCore ? 1 : 3],
        isCore ? targetIntervalHeight : -targetIntervalHeight, targetInterval.properties.id);
      onUndone = () => {
        const spotsNow = Object.values(store.getState().spot.spots)
          .filter(spot => isSameId(spot.properties.strat_section_id, stratSectionId));
        dispatch(editedOrCreatedSpots(
          getSpotsToReopenGap({interval: targetInterval, isCore, movedSpotIds, spotsBefore, spotsNow})));
      };
    }
    // Called either way: when the delete isn't allowed, it is what tells the user why
    deleteSpot(targetInterval, {onUndone: onUndone});
  };

  const getStratSectionSettings = (stratSectionId) => {
    const spot = getSpotWithThisStratSection(stratSectionId);
    return spot && spot.properties && spot.properties.sed
    && spot.properties.sed.strat_section ? spot.properties.sed.strat_section : undefined;
  };

  const isNegativeColumn = () => stratSection?.section_type === 'core';

  const orderStratSectionIntervals = (intervals) => {
    const orderedIntervals = [];
    intervals.forEach((interval) => {
      let i = 0;
      while (i <= orderedIntervals.length) {
        if (i === orderedIntervals.length) {
          orderedIntervals.push(interval);
          break;
        }
        else {
          const newExtent = turf.bbox(interval);
          const curExtent = turf.bbox(orderedIntervals[i]);
          if (newExtent[3] >= curExtent[3]) {
            orderedIntervals.splice(i, 0, interval);
            break;
          }
          const nextExtent = turf.bbox(orderedIntervals[i]);
          if (newExtent[3] < curExtent[3] && newExtent[3] >= nextExtent[3]) {
            orderedIntervals.splice(i, 0, interval);
            break;
          }
        }
        i++;
      }
    });
    return orderedIntervals;
  };

  return {
    activateDatasetsWithIntervals,
    createInterval,
    deleteInterval,
    getStratSectionSettings,
    isNegativeColumn,
    orderStratSectionIntervals,
  };
};

export default useStratSection;
