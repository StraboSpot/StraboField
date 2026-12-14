import React from 'react';

import {ListItem} from '@rn-vui/base';

import {getFabricTitle} from './fabrics.helpers';
import commonStyles from '../../shared/common.styles';

const FabricListItem = ({
                          editFabric,
                          fabric,
                        }) => {
  /* View */

  return (
    <ListItem
      containerStyle={commonStyles.listItem}
      key={fabric.id}
      onPress={() => editFabric(fabric)}
    >
      <ListItem.Content style={{overflow: 'hidden'}}>
        <ListItem.Title style={commonStyles.listItemTitle}>
          {fabric.label || getFabricTitle(fabric)}
        </ListItem.Title>
      </ListItem.Content>
      <ListItem.Chevron/>
    </ListItem>
  );
};

export default FabricListItem;
