import React from 'react';
import {Pressable, Text} from 'react-native';

import commonStyles from '../../../shared/common.styles';
import {joinNamesWithMore} from '../../../shared/helpers';
import {DARKGREY} from '../../../shared/styles.constants';
import BulletedText, {keepTogether} from '../../../shared/ui/BulletedText';
import useProject from '../useProject';

// The count is what the list is about, so it's bold, and the sources it's drawn from are grey beside it
const countTextStyle = [commonStyles.standardDescriptionText, {fontWeight: 'bold', textAlign: 'center'}];
const sourceTextStyle = [commonStyles.standardDescriptionText, {color: DARKGREY, textAlign: 'center'}];

// Names the active datasets above a list drawn from them, so a record in a dataset that's switched off doesn't look
// missing. Pressing it opens the Datasets page, unless the list can't be left mid-edit and passes no openDatasetsPage.
// A list that also draws on something outside the datasets names it in extraSourceText, with a label of its own so
// it doesn't read as one more dataset, e.g. 'Project Memos'. A list showing only that other source, such as
// the Images page filtered to memos, passes isDatasetsHidden. countBreakdown follows countText, its parts separated
// by bullets, e.g. ['8 in Spots', '6 in Memos'].
const ActiveDatasetsSummary = ({countBreakdown, countText, extraSourceText, isDatasetsHidden, openDatasetsPage}) => {
  /* Data Hooks */

  const {getActiveDatasets} = useProject();

  /* Derived Variables */

  const activeDatasets = getActiveDatasets();
  let datasetsText = 'No Active Datasets';
  if (activeDatasets.length === 1) datasetsText = `Dataset: ${activeDatasets[0].name}`;
  // Past a few names, say how many more there are rather than letting the line cut off with no hint of how many;
  // pressing the summary opens the Datasets page, which lists them all
  else if (activeDatasets.length > 1) datasetsText = `Datasets: ${joinNamesWithMore(activeDatasets.map(d => d.name))}`;

  /* Render Functions */

  const renderSources = () => {
    if (isDatasetsHidden) return !!extraSourceText && <Text style={sourceTextStyle}>{extraSourceText}</Text>;
    if (extraSourceText) {
      return (
        <BulletedText
          isLeadBulleted
          lead={datasetsText}
          leadNumberOfLines={2}
          parts={[extraSourceText]}
          textStyle={sourceTextStyle}
        />
      );
    }
    return <Text numberOfLines={2} style={sourceTextStyle}>{datasetsText}</Text>;
  };

  const renderCount = () => {
    if (countBreakdown) {
      return <BulletedText lead={keepTogether(`${countText}:`)} parts={countBreakdown} textStyle={countTextStyle}/>;
    }
    return !!countText && <Text style={countTextStyle}>{countText}</Text>;
  };

  /* View */

  return (
    <Pressable
      disabled={!openDatasetsPage || isDatasetsHidden}
      onPress={openDatasetsPage}
      style={{paddingBottom: 10, paddingHorizontal: 10}}
    >
      {renderSources()}
      {renderCount()}
    </Pressable>
  );
};

export default ActiveDatasetsSummary;
