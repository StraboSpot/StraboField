import React, {useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';

import {Button, Icon} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import syncConflictStyles from './syncConflict.styles';
import SyncConflictComparison from './SyncConflictComparison';
import useDownload from '../../../services/files/useDownload';
import useUpload from '../../../services/files/useUpload';
import commonStyles from '../../../shared/common.styles';
import {PRIMARY_ACCENT_COLOR, SMALL_TEXT_SIZE, WARNING_COLOR} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import SectionDivider from '../../../shared/ui/SectionDivider';
import ConnectionRequiredMessage from '../../../shared/ui/text/ConnectionRequiredMessage';
import {clearConflictedDatasetId, removePendingDatasetId} from '../../connections/connections.slice';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {BACKUP_ICON_NAMES, ICON_TYPE} from '../backup/backup.constants';
import useDeleteDataset from '../datasets/useDeleteDataset';
import useProject from '../useProject';

// Each dataset in conflict with Keep Device and Keep Server, shown by Resolve Conflicts and by an upload that found
// conflicts before sending anything. onLastResolved runs once there are none left.
const SyncConflictChoices = ({onLastResolved}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const conflictedDatasetIds = useSelector(state => state.connections.conflictedDatasetIds);
  const datasets = useSelector(state => state.project.datasets);

  const {deleteDataset, getDatasetDeleteCheck} = useDeleteDataset();
  const isConnectionAvailable = useIsConnectionAvailable();
  const {keepServerConflict} = useDownload();
  const {isReadOnlyDataset} = useProject();
  const {keepDeviceConflict} = useUpload();

  /* Derived Variables */

  // Total conflicts across all datasets, so we know when the last one is resolved. The project never
  // conflicts (the server merges project-level data), so only datasets appear here.
  const conflictCount = conflictedDatasetIds.length;

  /* Local State */

  // Id currently being resolved, so we can disable that row's buttons and show a spinner.
  const [resolvingId, setResolvingId] = useState(null);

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

  /* Logic Helpers */

  // The server's copy the user chose to keep has since been deleted there, so they choose again: delete the dataset
  // here too, or upload this copy to put it back. Returns whether the conflict was resolved.
  const resolveDeletedOnServer = async (datasetId) => {
    const dataset = datasets[datasetId];
    if (!dataset) return clearDeletedDataset(datasetId);  // Deleted here too, so nothing is left to choose between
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
    else if (choice === 'delete') return await deleteDataset(dataset) && clearDeletedDataset(datasetId);
    return choice !== 'cancel';
  };

  // Only an edit queues a dataset, so a deleted one's own entries stay until taken off here
  const clearDeletedDataset = (datasetId) => {
    dispatch(removePendingDatasetId(datasetId));
    dispatch(clearConflictedDatasetId(datasetId));
    return true;
  };

  /* View */

  return (
    <>
      <Text style={[commonStyles.listItemTitle, styles.intro]}>
        These items were changed on both this device and the server. Choose which copy to keep for each.
        The copy you don't keep will be overwritten.
      </Text>
      {/* Either choice goes to the server */}
      {!isConnectionAvailable && conflictCount > 0 && <ConnectionRequiredMessage actionText={'resolve conflicts'}/>}
      {conflictedDatasetIds.map((id) => {
        const isResolving = String(resolvingId) === String(id);
        return (
          <View key={id}>
            <SectionDivider
              dividerText={'Dataset: ' + (datasets[id]?.name || id)}
              leftIcon={<Icon color={WARNING_COLOR} name={BACKUP_ICON_NAMES.CONFLICT} size={18} type={ICON_TYPE}/>}
            />
            <SyncConflictComparison datasetId={id}/>
            {isResolving ? (
              <View style={styles.resolvingRow}>
                <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
                <Text style={[commonStyles.listItemTitle, {paddingLeft: 8}]}>Resolving…</Text>
              </View>
            )
              : (
                // Each under the column of the copy it keeps
                <View style={[syncConflictStyles.columnsRow, styles.buttonRow]}>
                  <View style={syncConflictStyles.labelCell}/>
                  <View style={syncConflictStyles.buttonCell}>
                    <Button
                      buttonStyle={styles.button}
                      disabled={!!resolvingId || !isConnectionAvailable}
                      onPress={() => handleResolve(id, 'device')}
                      title={'Keep Device'}
                      titleStyle={styles.buttonTitle}
                      type={'outline'}
                    />
                  </View>
                  <View style={syncConflictStyles.buttonCell}>
                    <Button
                      buttonStyle={styles.button}
                      disabled={!!resolvingId || !isConnectionAvailable}
                      onPress={() => handleResolve(id, 'server')}
                      title={'Keep Server'}
                      titleStyle={styles.buttonTitle}
                      type={'outline'}
                    />
                  </View>
                </View>
              )}
          </View>
        );
      })}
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
