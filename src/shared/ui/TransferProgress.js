import React, {useEffect, useRef} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';

import {Icon} from '@rn-vui/base';

import {TRANSFER_DIRECTION} from '../../modules/connections/connections.constants';
import {MEDIUMGREY, POSITIVE_COLOR, PRIMARY_ACCENT_COLOR, WARNING_COLOR} from '../styles.constants';

// The progress of a project transfer, the same in each modal that runs one: a sync (SyncModal) and a project download
// (StatusModal). While it runs, the modal shows TransferChecklist, a list of its steps in the order they run, and the
// transfer says as each one ends. A step done one part at a time, such as a download's datasets, lists its parts under
// it with TransferSubsteps. Once it ends, the modal shows TransferSummary in its place: what it did, a row each,
// with an arrow for the way it went, and a warning for each thing that didn't stop it. A new transfer, such as opening
// a project from the device, gets the same look by giving its modal a list of steps and reporting each one as it ends.

// The width of a step's icon and the gap after it, so what sits under a step lines up with its text
export const STEP_ICON_WIDTH = 34;

// How many substeps show before their list scrolls, and the set height of each row, which it scrolls by
const MAX_VISIBLE_SUBSTEPS = 6;
const SUBSTEP_ROW_HEIGHT = 28;

// The state of a step, as its icon shows it and a screen reader says it
const STEP_STATE = {DONE: 'done', RUNNING: 'running', WAITING: 'waiting'};

// The icon of a step done or waiting. One running shows a spinner.
const STEP_ICONS = {
  [STEP_STATE.DONE]: {color: POSITIVE_COLOR, name: 'checkmark-circle'},
  [STEP_STATE.WAITING]: {color: MEDIUMGREY, name: 'ellipse-outline'},
};

// The arrow before a row of the summary, by the way it went
const DIRECTION_ICONS = {
  [TRANSFER_DIRECTION.RECEIVED]: {color: PRIMARY_ACCENT_COLOR, name: 'arrow-down', type: 'ionicon'},
  [TRANSFER_DIRECTION.SENT]: {color: PRIMARY_ACCENT_COLOR, name: 'arrow-up', type: 'ionicon'},
};

const WARNING_ICON = {color: WARNING_COLOR, name: 'alert-circle-outline', type: 'ionicon'};

const styles = StyleSheet.create({
  checklist: {
    alignSelf: 'center',
    paddingVertical: 10,
  },
  iconRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 3,
  },
  iconRowText: {
    flexShrink: 1,
  },
  stepIcon: {
    alignItems: 'center',
    width: STEP_ICON_WIDTH,
  },
  stepRow: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingVertical: 6,
  },
  // Lets a long label be cut short rather than push the row wider than the modal
  stepText: {
    flexShrink: 1,
  },
  substepRow: {
    alignItems: 'center',
    flexDirection: 'row',
    height: SUBSTEP_ROW_HEIGHT,
  },
  substeps: {
    maxHeight: MAX_VISIBLE_SUBSTEPS * SUBSTEP_ROW_HEIGHT,
  },
  // Under its step, the icons lined up with the step's label
  substepsContent: {
    paddingLeft: STEP_ICON_WIDTH,
  },
  summary: {
    alignSelf: 'center',
    paddingBottom: 10,
  },
  waitingMessage: {
    textAlign: 'center',
  },
  waitingStepText: {
    color: MEDIUMGREY,
  },
});

// Done once said to be; running if it is the first step not yet done, as they run in order, unless none is running yet
const getStepState = (steps, doneStepKeys, key, isWaitingForSync) => {
  if (doneStepKeys.includes(key)) return STEP_STATE.DONE;
  const runningStep = steps.find(step => !doneStepKeys.includes(step.key));
  return !isWaitingForSync && runningStep?.key === key ? STEP_STATE.RUNNING : STEP_STATE.WAITING;
};

// A line of a result, after an icon when there is one ({color, name, type})
export const IconRow = ({icon, text}) => (
  <View style={styles.iconRow}>
    {icon && <Icon {...icon} size={18}/>}
    <Text style={styles.iconRowText}>{text}</Text>
  </View>
);

// A step with an icon for its state: a check once done, a spinner while running, a hollow circle until then. A
// substep's row is smaller and a set height, its label kept to one line, so its list can scroll by whole rows.
const StepRow = ({isSubstep, label, stepState}) => (
  <View accessibilityLabel={`${label}: ${stepState}`} style={isSubstep ? styles.substepRow : styles.stepRow}>
    <View style={styles.stepIcon}>
      {stepState === STEP_STATE.RUNNING ? <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
        : <Icon {...STEP_ICONS[stepState]} size={isSubstep ? 18 : 22} type={'ionicon'}/>}
    </View>
    <Text
      numberOfLines={isSubstep ? 1 : undefined}
      style={[styles.stepText, stepState === STEP_STATE.WAITING && styles.waitingStepText]}
    >
      {label}
    </Text>
  </View>
);

// The steps ({key, label}) in the order they run. None runs while waiting for a sync already running.
// renderUnderStep(key) gives what to show under a step, such as its progress or TransferSubsteps, lined up with its
// label.
export const TransferChecklist = ({doneStepKeys, isWaitingForSync, renderUnderStep, steps}) => (
  <View style={styles.checklist}>
    {isWaitingForSync && <Text style={styles.waitingMessage}>Waiting for the sync already running...</Text>}
    {steps.map(({key, label}) => (
      <View key={key}>
        <StepRow label={label} stepState={getStepState(steps, doneStepKeys, key, isWaitingForSync)}/>
        {renderUnderStep?.(key)}
      </View>
    ))}
  </View>
);

// A step done one part at a time, such as each dataset of a download, its parts ({key, label}) listed under it like
// steps. Past MAX_VISIBLE_SUBSTEPS the list scrolls, following the one running so it stays in sight.
export const TransferSubsteps = ({doneKeys, steps}) => {
  const scrollRef = useRef(null);
  const runningIndex = steps.findIndex(step => !doneKeys.includes(step.key));

  // Keeps the running one as the last row in sight. Once all are done (-1), the list stays where it is.
  useEffect(() => {
    if (runningIndex >= MAX_VISIBLE_SUBSTEPS) {
      scrollRef.current?.scrollTo({y: (runningIndex - MAX_VISIBLE_SUBSTEPS + 1) * SUBSTEP_ROW_HEIGHT});
    }
  }, [runningIndex]);

  return (
    // Inside the modal's own scrolling list, which Android scrolls instead unless told otherwise
    <ScrollView
      contentContainerStyle={styles.substepsContent}
      nestedScrollEnabled
      ref={scrollRef}
      style={styles.substeps}
    >
      {steps.map(({key, label}) => (
        <StepRow isSubstep key={key} label={label} stepState={getStepState(steps, doneKeys, key)}/>
      ))}
    </ScrollView>
  );
};

// What the transfer did ({direction, text}, a direction of TRANSFER_DIRECTION or none), then what didn't stop it
export const TransferSummary = ({items = [], warnings = []}) => (items.length > 0 || warnings.length > 0) && (
  <View style={styles.summary}>
    {items.map(({direction, text}) => <IconRow icon={DIRECTION_ICONS[direction]} key={text} text={text}/>)}
    {warnings.map(warning => <IconRow icon={WARNING_ICON} key={warning} text={warning}/>)}
  </View>
);
