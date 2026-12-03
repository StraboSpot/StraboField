import React from 'react';
import {ScrollView, Text, View} from 'react-native';

import commonStyles from '../../shared/common.styles';
import {isEmpty, toTitleCase} from '../../shared/helpers';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import SectionDivider from '../../shared/ui/SectionDivider';

// Run-together words in StraboMicro's keys, and its misspelling of sample, as they should read
const KNOWN_WORDS = {
  mainsamplingpurpose: 'main sampling purpose',
  materialtype: 'material type',
  sampledescription: 'sample description',
  samplenotes: 'sample notes',
  smple: 'sample',
};

// StraboExperimental's sample_json repeats the sample's other fields as JSON text, so it isn't shown
const HIDDEN_KEYS = ['sample_json', 'samplejson'];

// What StraboMicro or StraboExperimental holds for a linked sample, shown read only. It is that app's own payload,
// with no form to lay it out, so it is shown as it comes: each value under its key, and anything nested under a
// heading of its own.
const LinkedSampleDataView = ({data}) => {
  /* Logic Helpers */

  // A key ending in id is split before it, and id reads as ID, so sampleid reads as Sample ID. The other app's keys
  // run words together with no break to split them at, so the ones it is known to send are spelled out here.
  const getKeyLabel = key => toTitleCase(String(key)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/(\w)id$/i, '$1 id')
    .split(' ')
    .map(word => KNOWN_WORDS[word.toLowerCase()] || word)
    .join(' '))
    .replace(/\bId\b/g, 'ID')
    .replace(/\bIgsn\b/g, 'IGSN');

  /* Render Functions */

  const renderEntry = ([key, value], depth) => {
    if (isEmpty(value) || (depth === 0 && HIDDEN_KEYS.includes(String(key).toLowerCase()))) return null;
    if (typeof value === 'object') {
      return (
        <View key={key} style={{paddingLeft: depth > 0 ? 10 : 0}}>
          <SectionDivider dividerText={getKeyLabel(key)}/>
          {renderEntries(value, depth + 1)}
        </View>
      );
    }
    return (
      <Text key={key} style={[commonStyles.listItemTitle, {paddingHorizontal: 10, paddingVertical: 2}]}>
        <Text style={{fontWeight: 'bold'}}>{getKeyLabel(key)}: </Text>{String(value)}
      </Text>
    );
  };

  // An array's items are numbered from 1, as a reader counts them
  const renderEntries = (value, depth) => Object.entries(value)
    .map(([key, v]) => renderEntry([Array.isArray(value) ? Number(key) + 1 : key, v], depth));

  /* View */

  if (isEmpty(data)) return <ListEmptyText text={'No data'}/>;

  return (
    <ScrollView contentContainerStyle={{paddingBottom: 200, paddingTop: 5}}>
      {typeof data === 'object' ? renderEntries(data, 0) : renderEntry(['value', data], 0)}
    </ScrollView>
  );
};

export default LinkedSampleDataView;
