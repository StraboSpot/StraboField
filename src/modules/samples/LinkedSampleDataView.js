import React from 'react';
import {ScrollView, Text, View} from 'react-native';

import {getLinkedDataEntries} from './samples.helpers';
import sampleStyles from './samples.styles';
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

// What StraboMicro or StraboExperimental holds for a linked sample, shown read only. It is that app's own payload,
// with no form to lay it out, so it is shown as it comes: each value under its key, and anything nested under a
// heading of its own. The basic values come first, in a card of label and value rows, then each group under a heading
// with a card of its own. A group inside a group is indented under a title in its parent's card.
const LinkedSampleDataView = ({data}) => {
  /* Logic Helpers */

  // A key ending in id is split before it, and id reads as ID, so sampleid reads as Sample ID. The other app's keys
  // run words together with no break to split them at, so the ones it is known to send are spelled out here.
  const getKeyLabel = key => toTitleCase(String(key).trim()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/(\w)id$/i, '$1 id')
    .split(' ')
    .map(word => KNOWN_WORDS[word.toLowerCase()] || word)
    .join(' '))
    .replace(/\bId\b/g, 'ID')
    .replace(/\bIgsn\b/g, 'IGSN');

  /* Render Functions */

  // A list of plain values, like a list of tags, reads as one value rather than a numbered row for each
  const isListOfValues = value => Array.isArray(value) && value.every(item => item === null || typeof item !== 'object');

  const renderRow = (key, value, isFirst) => (
    <View key={key} style={[sampleStyles.dataRow, !isFirst && sampleStyles.dataRowSeparator]}>
      <Text style={sampleStyles.dataLabel}>{getKeyLabel(key)}</Text>
      <Text selectable style={sampleStyles.dataValue}>
        {isListOfValues(value) ? value.filter(item => !isEmpty(item)).join(', ') : String(value)}
      </Text>
    </View>
  );

  // The rows and groups inside a card
  const renderCardContent = value => getLinkedDataEntries(value)
    .filter(([, v]) => !isEmpty(v))
    .map(([key, v], i) => {
      if (typeof v === 'object' && !isListOfValues(v)) {
        return (
          <View key={key} style={[sampleStyles.dataGroup, i > 0 && {marginTop: 10}]}>
            <Text style={sampleStyles.dataGroupTitle}>{getKeyLabel(key)}</Text>
            {renderCardContent(v)}
          </View>
        );
      }
      return renderRow(key, v, i === 0);
    });

  // The basic values in one card, then each group under a heading with a card of its own
  const renderSections = (value) => {
    const entries = getLinkedDataEntries(value).filter(([, v]) => !isEmpty(v));
    const isGroup = ([, v]) => typeof v === 'object' && !isListOfValues(v);
    const basicValues = Object.fromEntries(entries.filter(entry => !isGroup(entry)));
    return (
      <>
        {!isEmpty(basicValues) && <View style={sampleStyles.dataCard}>{renderCardContent(basicValues)}</View>}
        {entries.filter(isGroup).map(([key, v]) => (
          <View key={key}>
            <SectionDivider dividerText={getKeyLabel(key)}/>
            <View style={sampleStyles.dataCard}>{renderCardContent(v)}</View>
          </View>
        ))}
      </>
    );
  };

  /* View */

  // The data can arrive as JSON text rather than an object, so it is read as an object when it parses as one
  const getDataObject = () => {
    if (typeof data !== 'string') return data;
    try {
      const parsed = JSON.parse(data);
      return parsed && typeof parsed === 'object' ? parsed : data;
    }
    catch {
      return data;
    }
  };

  const dataObject = getDataObject();

  if (isEmpty(dataObject)) return <ListEmptyText text={'No data'}/>;

  return (
    <ScrollView contentContainerStyle={{paddingBottom: 200, paddingTop: 5}}>
      {typeof dataObject === 'object' ? renderSections(dataObject)
        : <View style={sampleStyles.dataCard}>{renderRow('value', dataObject, true)}</View>}
    </ScrollView>
  );
};

export default LinkedSampleDataView;
