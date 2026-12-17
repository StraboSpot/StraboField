import {StyleSheet} from 'react-native';

import {LIGHTGREY, LIST_BORDER_COLOR, SMALL_TEXT_SIZE, WARNING_COLOR} from '../../../shared/styles.constants';

// The comparison and the Keep Device / Keep Server buttons below it share the cell styles, so each button sits under
// the copy it keeps: a label, then this device, then the server
const syncConflictStyles = StyleSheet.create({
  // As wide as valueCell, without its line
  buttonCell: {
    flex: 3,
    paddingHorizontal: 6,
  },
  columnTitle: {
    fontWeight: 'bold',
    textAlign: 'center',
  },
  columnsRow: {
    flexDirection: 'row',
  },
  headerRow: {
    borderBottomColor: LIST_BORDER_COLOR,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
  },
  labelCell: {
    flex: 2,
    paddingRight: 6,
  },
  // The Resolve Conflicts button, in the status modal and the sync modal
  resolveConflictsButton: {
    borderColor: WARNING_COLOR,
    borderRadius: 8,
    paddingHorizontal: 12,
  },
  resolveConflictsTitle: {
    color: WARNING_COLOR,
    fontSize: SMALL_TEXT_SIZE,
  },
  sectionTitle: {
    fontWeight: 'bold',
    paddingTop: 10,
  },
  spotBand: {
    backgroundColor: LIGHTGREY,
    borderTopColor: LIST_BORDER_COLOR,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  // A line down each side of the device's column keeps the two copies apart
  valueCell: {
    borderLeftColor: LIST_BORDER_COLOR,
    borderLeftWidth: StyleSheet.hairlineWidth,
    flex: 3,
    paddingHorizontal: 6,
  },
});

export default syncConflictStyles;
