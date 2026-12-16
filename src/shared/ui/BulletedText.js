import React, {useState} from 'react';
import {Text, View} from 'react-native';

const COLUMN_GAP = 4;
const NON_BREAKING_SPACE = String.fromCharCode(160);

// The text with its spaces made non-breaking, so it never wraps within itself
export const keepTogether = text => text.replace(/ /g, NON_BREAKING_SPACE);

// Text parts separated by bullets, wrapping only between parts. The lead may wrap within itself, up to
// leadNumberOfLines; every other part is held together by non-breaking spaces and never shrinks, so one that doesn't
// fit moves to the next line whole. No line starts or ends with a bullet: each bullet sits in front of its part, so
// it never ends a line, and is hidden when its part starts one. Hidden rather than removed, as dropping it could fit
// the part back on the line above and the two would take turns. It's hidden with opacity on a Text of its own: a
// transparent color on nested Text is drawn anyway on Android, where transparent reads as no color set.
// Which parts start a line is worked out from the widths, the same way the row wraps, not from where each part
// lands: on web a layout is only reported when something changes size, and a part that moves to another line as
// the row narrows - a side panel sliding open - keeps its size.
const BulletedText = ({isLeadBulleted, lead, leadNumberOfLines, parts, textStyle}) => {
  /* Local State */

  const [rowWidth, setRowWidth] = useState(undefined);
  const [widths, setWidths] = useState({});

  /* Derived Variables */

  const lineStartKeys = new Set();
  if (rowWidth) {
    let lineWidth = 0;
    ['lead', ...parts.map((part, index) => index)].forEach((key) => {
      const width = widths[key] || 0;
      if (lineWidth > 0 && lineWidth + COLUMN_GAP + width > rowWidth) {
        lineStartKeys.add(key);
        lineWidth = width;
      }
      else lineWidth += (lineWidth > 0 ? COLUMN_GAP : 0) + width;
    });
  }

  /* Event Handlers */

  const handleLayout = (key, width) => {
    setWidths(prevState => prevState[key] === width ? prevState : {...prevState, [key]: width});
  };

  /* View */

  return (
    <View
      onLayout={({nativeEvent}) => setRowWidth(nativeEvent.layout.width)}
      style={{
        alignItems: 'flex-start',
        columnGap: COLUMN_GAP,
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
      }}
    >
      <Text
        numberOfLines={leadNumberOfLines}
        onLayout={({nativeEvent}) => handleLayout('lead', nativeEvent.layout.width)}
        style={[textStyle, {flexShrink: 1}]}
      >
        {lead}
      </Text>
      {parts.map((part, index) => {
        const isBulleted = index > 0 || isLeadBulleted;
        return (
          // Keyed by place, as widths are, so a part whose count changes is updated rather than remounted
          <View
            key={index}
            onLayout={({nativeEvent}) => handleLayout(index, nativeEvent.layout.width)}
            style={{flexDirection: 'row', flexShrink: 0}}
          >
            {isBulleted && (
              <Text style={[textStyle, lineStartKeys.has(index) && {opacity: 0}]}>{keepTogether('· ')}</Text>
            )}
            <Text style={textStyle}>{keepTogether(part)}</Text>
          </View>
        );
      })}
    </View>
  );
};

export default BulletedText;
