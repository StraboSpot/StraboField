import React from 'react';
import {View} from 'react-native';

import {SAMPLES_QUERY} from './query/sampleQuery.constants';
import {getSpotsWithSamplesMatching} from './query/sampleQuery.helpers';
import SamplesSectionList from './SamplesSectionList';
import {isEmpty} from '../../shared/helpers';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import ListQueryBar from '../../shared/ui/query/ListQueryBar';
import useListQuery from '../../shared/ui/query/useListQuery';
import ActiveDatasetsSummary from '../project/datasets/ActiveDatasetsSummary';
import useSpotsListed from '../spots/query/useSpotsListed';
import useSpots from '../spots/useSpots';

const Samples = ({canPickReadOnly, checkedItems, isCheckedList, onChecked, openDatasetsPage, openSpotInNotebook}) => {
  /* Data Hooks */

  const {getActiveSpotsObj} = useSpots();
  const {barProps, getScopeText, query} = useListQuery(SAMPLES_QUERY);

  /* Local State */

  const activeSpotsObj = getActiveSpotsObj();
  const activeSpots = Object.values(activeSpotsObj);
  const spotsWithSamples = activeSpots.filter(spot => !isEmpty(spot.properties.samples) && !spot.properties.isSample);
  const spotsWithSamplesListed = useSpotsListed(spotsWithSamples, query, getSpotsWithSamplesMatching);

  /* Derived Variables */

  let samplesCount = 0;
  let dataSectioned;
  if (!isEmpty(spotsWithSamplesListed)) {
    dataSectioned = spotsWithSamplesListed.map((s) => {
      samplesCount += s.properties?.samples?.length;
      return {title: s.properties?.name, data: s.properties?.samples, spot: s};
    });
  }

  const scopeText = getScopeText(samplesCount);
  const scopeSuffix = scopeText ? ` ${scopeText}` : '';
  const filterPrefix = scopeText ? 'Filtered Results: ' : '';

  /* View */

  return (
    <View style={{flex: 1}}>
      {!isEmpty(spotsWithSamples) && (
        <View style={{paddingBottom: 10}}>
          <ListQueryBar {...barProps}/>
        </View>
      )}
      {isEmpty(spotsWithSamplesListed) ? (
        <>
          <ActiveDatasetsSummary openDatasetsPage={openDatasetsPage}/>
          <ListEmptyText text={`No Samples${scopeSuffix}`}/>
        </>
      ) : (
        <View style={{flex: 1}}>
          <ActiveDatasetsSummary
            countText={`${filterPrefix}${samplesCount + (samplesCount === 1 ? ' Sample' : ' Samples')}${scopeSuffix}`}
            openDatasetsPage={openDatasetsPage}
          />
          <SamplesSectionList
            canPickReadOnly={canPickReadOnly}
            checkedItems={checkedItems}
            dataSectioned={dataSectioned}
            isCheckedList={isCheckedList}
            listEmptyText={`No Samples${scopeSuffix}`}
            onChecked={onChecked}
            openSpotInNotebook={openSpotInNotebook}
          />
        </View>
      )}
    </View>
  );
};

export default Samples;
