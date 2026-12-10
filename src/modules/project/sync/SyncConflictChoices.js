import React, {useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';

import {Button, Icon} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import syncConflictStyles from './syncConflict.styles';
import SyncConflictComparison, {SpotConflictComparison} from './SyncConflictComparison';
import useSpotConflicts from './useSpotConflicts';
import useDownload from '../../../services/files/useDownload';
import useUpload from '../../../services/files/useUpload';
import commonStyles from '../../../shared/common.styles';
import {PRIMARY_ACCENT_COLOR, SMALL_TEXT_SIZE, WARNING_COLOR} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import SectionDivider from '../../../shared/ui/SectionDivider';
import ConnectionRequiredMessage from '../../../shared/ui/text/ConnectionRequiredMessage';
import {clearConflictedDatasetId} from '../../connections/connections.slice';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {BACKUP_ICON_NAMES, ICON_TYPE} from '../backup/backup.constants';
import useDeleteDataset from '../datasets/useDeleteDataset';
import useProject from '../useProject';

// Each dataset in conflict, kept whole, and each Spot in conflict, under its dataset, with Keep Device and Keep Server,
// shown by Resolve Conflicts and by an upload that found conflicts before sending anything. onLastResolved runs once
// there are none left. onSpotsChosen runs on each choice for Spots, which changes only this device.
const SyncConflictChoices = ({onLastResolved, onSpotsChosen = () => {}}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const conflictedDatasetIds = useSelector(state => state.connections.conflictedDatasetIds);
  const conflictedSpots = useSelector(state => state.connections.conflictedSpots);
  const datasets = useSelector(state => state.project.datasets);
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const spots = useSelector(state => state.spot.spots);

  const {deleteDataset, getDatasetDeleteCheck} = useDeleteDataset();
  const isConnectionAvailable = useIsConnectionAvailable();
  const {keepServerConflict} = useDownload();
  const {isReadOnlyDataset} = useProject();
  const {keepDeviceSpots, keepServerSpots} = useSpotConflicts();
  const {keepDeviceConflict} = useUpload();

  /* Derived Variables */

  // A dataset kept whole, one side or the other, takes its Spots in conflict with it, so they aren't asked about apart
  const isDatasetInConflict = datasetId => conflictedDatasetIds.some(id => String(id) === String(datasetId));
  const shownSpotConflicts = conflictedSpots.filter(conflict => !isDatasetInConflict(conflict.datasetId));
  // Every choice left, datasets and Spots, so we know when the last one is made. The project never conflicts (the
  // server merges project-level data).
  const conflictCount = conflictedDatasetIds.length + shownSpotConflicts.length;
  // The Spots in conflict by the dataset they are in, in the order found
  const spotConflictsByDataset = shownSpotConflicts.reduce((groups, conflict) => {
    const group = groups.find(({datasetId}) => String(datasetId) === String(conflict.datasetId));
    if (group) group.conflicts.push(conflict);
    else groups.push({conflicts: [conflict], datasetId: conflict.datasetId});
    return groups;
  }, []);

  /* Local State */

  // Id currently being resolved, so we can disable that row's buttons and show a spinner.
  const [resolvingId, setResolvingId] = useState(null);
  // Each choice waits for one being made, and for a running sync, which can still find more conflicts and is sending
  // what a dataset's choice would send
  const isChoiceBlocked = !!resolvingId || isAutoSyncing;

  /* Event Handlers */

  const handleResolve = async (datasetId, keep) => {
    setResolvingId(datasetId);
    try {
      if (keep === 'device') await keepDeviceConflict(datasetId);
      else if (!await keepServerConflict(datasetId) && !await resolveDeletedOnServer(datasetId)) return;
      if (conflictCount <= 1) onLastResolved();
    }
    catch (err) {
      console.error('Error resolving sync conflict:', err);
      alert('Conflict Not Resolved', err.message);
    }
    finally {
      setResolvingId(null);
    }
  };

  // Changes only this device, with the server's copy the merge kept, so it needs no connection and nothing to wait for
  const handleResolveSpots = (conflicts, keep) => {
    if (keep === 'device') keepDeviceSpots(conflicts);
    else keepServerSpots(conflicts);
    onSpotsChosen();
    if (conflictCount <= conflicts.length) onLastResolved();
  };

  /* Logic Helpers */

  // The server's copy the user chose to keep has since been deleted there, so they choose again: delete the dataset
  // here too, or upload this copy to put it back. Returns whether the conflict was resolved.
  const resolveDeletedOnServer = async (datasetId) => {
    const dataset = datasets[datasetId];
    if (!dataset) {  // Deleted here too, so nothing is left to choose between
      dispatch(clearConflictedDatasetId(datasetId));
      return true;
    }
    // A dataset that can't be deleted says why in a toast, which a modal would hide, so it is said here instead
    const {readOnlyMessage} = getDatasetDeleteCheck(dataset);
    const cantDeleteReason = isReadOnlyDataset(datasetId) ? `${dataset.name} is read only.` : readOnlyMessage;
    const choice = await new Promise((resolve) => {
      alert('Deleted on the Server',
        `${dataset.name} has been deleted on the server, so there is no server copy to keep.`
        + (cantDeleteReason ? ` It can't be deleted on this device: ${cantDeleteReason} Upload this device's copy to`
            + ' put it back on the server?'
          : ' Delete it on this device too, or upload this device\'s copy to put it back on the server?'),
        [
          {onPress: () => resolve('cancel'), style: 'cancel', text: 'Cancel'},
          {onPress: () => resolve('upload'), text: 'Upload This Copy'},
          ...(cantDeleteReason ? [] : [{onPress: () => resolve('delete'), style: 'destructive', text: 'Delete Here'}]),
        ]);
    });
    if (choice === 'upload') await keepDeviceConflict(datasetId);
    else if (choice === 'delete') {
      if (!await deleteDataset(dataset)) return false;
      dispatch(clearConflictedDatasetId(datasetId));
    }
    return choice !== 'cancel';
  };

  /* Render Functions */

  const renderDatasetDivider = datasetId => (
    <SectionDivider
      dividerText={'Dataset: ' + (datasets[datasetId]?.name || datasetId)}
      leftIcon={<Icon color={WARNING_COLOR} name={BACKUP_ICON_NAMES.CONFLICT} size={18} type={ICON_TYPE}/>}
    />
  );

  // Keep Device and Keep Server, each under the column of the copy it keeps
  const renderChoiceButtons = ({isDisabled, onKeepDevice, onKeepServer, titleEnd = ''}) => (
    <View style={[syncConflictStyles.columnsRow, styles.buttonRow]}>
      <View style={syncConflictStyles.labelCell}/>
      <View style={syncConflictStyles.buttonCell}>
        <Button
          buttonStyle={styles.button}
          disabled={isDisabled}
          onPress={onKeepDevice}
          title={'Keep Device' + titleEnd}
          titleStyle={styles.buttonTitle}
          type={'outline'}
        />
      </View>
      <View style={syncConflictStyles.buttonCell}>
        <Button
          buttonStyle={styles.button}
          disabled={isDisabled}
          onPress={onKeepServer}
          title={'Keep Server' + titleEnd}
          titleStyle={styles.buttonTitle}
          type={'outline'}
        />
      </View>
    </View>
  );

  const renderDatasetConflict = (id) => {
    const isResolving = String(resolvingId) === String(id);
    return (
      <View key={id}>
        {renderDatasetDivider(id)}
        <SyncConflictComparison datasetId={id}/>
        {isResolving ? (
          <View style={styles.resolvingRow}>
            <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
            <Text style={[commonStyles.listItemTitle, {paddingLeft: 8}]}>Resolving…</Text>
          </View>
        )
          : renderChoiceButtons({
            isDisabled: isChoiceBlocked || !isConnectionAvailable,
            onKeepDevice: () => handleResolve(id, 'device'),
            onKeepServer: () => handleResolve(id, 'server'),
          })}
      </View>
    );
  };

  const renderSpotConflicts = ({conflicts, datasetId}) => (
    <View key={'spots-' + datasetId}>
      {renderDatasetDivider(datasetId)}
      {conflicts.map(conflict => (
        <View key={conflict.spotId}>
          <SpotConflictComparison deviceSpot={spots[conflict.spotId] ?? null} serverSpot={conflict.serverSpot}/>
          {renderChoiceButtons({
            isDisabled: isChoiceBlocked,
            onKeepDevice: () => handleResolveSpots([conflict], 'device'),
            onKeepServer: () => handleResolveSpots([conflict], 'server'),
          })}
        </View>
      ))}
    </View>
  );

  /* View */

  return (
    <>
      <Text style={[commonStyles.listItemTitle, styles.intro]}>
        These items were changed on both this device and the server. Choose which copy to keep for each.
        The copy you don't keep will be overwritten.
      </Text>
      {/* Keeping either copy of a whole dataset goes to the server; a Spot's changes this device, and syncs after */}
      {!isConnectionAvailable && conflictedDatasetIds.length > 0 && (
        <ConnectionRequiredMessage actionText={'resolve conflicts'}/>
      )}
      {isAutoSyncing && conflictCount > 0 && (
        <Text style={[commonStyles.listItemTitle, styles.intro]}>Waiting for the sync to finish…</Text>
      )}
      {conflictedDatasetIds.map(renderDatasetConflict)}
      {shownSpotConflicts.length > 1 && renderChoiceButtons({
        isDisabled: isChoiceBlocked,
        onKeepDevice: () => handleResolveSpots(shownSpotConflicts, 'device'),
        onKeepServer: () => handleResolveSpots(shownSpotConflicts, 'server'),
        titleEnd: ' for All Spots',
      })}
      {spotConflictsByDataset.map(renderSpotConflicts)}
      {conflictCount === 0 && (
        <Text style={commonStyles.noValueText}>No sync conflicts to resolve.</Text>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  button: {
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  // Padded as the comparison above is, so the columns line up
  buttonRow: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  buttonTitle: {
    color: PRIMARY_ACCENT_COLOR,
    fontSize: SMALL_TEXT_SIZE,
  },
  intro: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  resolvingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    paddingVertical: 10,
  },
});

export default SyncConflictChoices;
