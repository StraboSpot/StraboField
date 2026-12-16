import React from 'react';
import {FlatList, View} from 'react-native';

import {SPOTS_QUERY} from './query/spotQuery.constants';
import useSpotsListed from './query/useSpotsListed';
import SpotsListItem from './SpotsListItem';
import useSpots from './useSpots';
import {isEmpty} from '../../shared/helpers';
import FlatListItemSeparator from '../../shared/ui/FlatListItemSeparator';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import ListQueryBar from '../../shared/ui/query/ListQueryBar';
import useListQuery from '../../shared/ui/query/useListQuery';
import ActiveDatasetsSummary from '../project/datasets/ActiveDatasetsSummary';

const SpotsList = ({canPickReadOnly, checkedItems, isCheckedList, onChecked, onPress, openDatasetsPage}) => {
  // console.log('Rendering SpotsList...');

  /* Data Hooks */

  const {getVisibleSpots} = useSpots();
  const {barProps, getScopeText, query} = useListQuery(SPOTS_QUERY);

  /* Local State */

  const activeSpots = getVisibleSpots();
  const spotsListed = useSpotsListed(activeSpots, query);

  /* Derived Variables */

  const countText = `${spotsListed.length} ${spotsListed.length === 1 ? 'Spot' : 'Spots'}`;
  const scopeText = getScopeText();
  const scopeSuffix = scopeText ? ` ${scopeText}` : '';
  const filterPrefix = scopeText ? 'Filtered Results: ' : '';

  /* View */

  return (
    <View style={{flex: 1}}>
      {!isEmpty(activeSpots) && (
        <View style={{paddingBottom: 10}}>
          <ListQueryBar {...barProps}/>
        </View>
      )}
      <View style={{flex: 1}}>
        <FlatList
          ItemSeparatorComponent={FlatListItemSeparator}
          ListEmptyComponent={<ListEmptyText text={`No Spots${scopeSuffix}`}/>}
          ListHeaderComponent={(
            <ActiveDatasetsSummary
              countText={!isEmpty(spotsListed) && `${filterPrefix}${countText}${scopeSuffix}`}
              openDatasetsPage={openDatasetsPage}
            />
          )}
          data={spotsListed}
          keyExtractor={spot => spot.properties.id.toString()}
          renderItem={({item}) => (
            <SpotsListItem
              canPickReadOnly={canPickReadOnly}
              doShowTags={true}
              isCheckedList={isCheckedList}
              isItemChecked={checkedItems && checkedItems.find(i => i === item?.properties?.id)}
              onChecked={onChecked}
              onPress={onPress}
              spot={item}
            />
          )}
        />
      </View>
    </View>
  );
};

export default SpotsList;
