import React, {useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';

import {Button, Icon} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import {BACKUP_ICON_NAMES, ICON_TYPE} from './backup.constants';
import useDownload from '../../../services/files/useDownload';
import useUpload from '../../../services/files/useUpload';
import commonStyles from '../../../shared/common.styles';
import {PRIMARY_ACCENT_COLOR, SMALL_TEXT_SIZE, WARNING_COLOR} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import SectionDivider from '../../../shared/ui/SectionDivider';

// Each dataset in conflict with Keep Device and Keep Server, shown by Resolve Conflicts and by an upload that found
// conflicts before sending anything. onLastResolved runs once there are none left.
const SyncConflictChoices = ({onLastResolved}) => {
  /* Data Hooks */

  const conflictedDatasetIds = useSelector(state => state.connections.conflictedDatasetIds);
  const datasets = useSelector(state => state.project.datasets);

  const {keepServerConflict} = useDownload();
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
      else await keepServerConflict(datasetId);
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

  /* View */

  return (
    <>
      <Text style={[commonStyles.listItemTitle, styles.intro]}>
        These items were changed on both this device and the server. Choose which copy to keep for each.
        The copy you don't keep will be overwritten.
      </Text>
      {conflictedDatasetIds.map((id) => {
        const isResolving = String(resolvingId) === String(id);
        return (
          <View key={id}>
            <SectionDivider
              dividerText={'Dataset: ' + (datasets[id]?.name || id)}
              leftIcon={<Icon color={WARNING_COLOR} name={BACKUP_ICON_NAMES.CONFLICT} size={18} type={ICON_TYPE}/>}
            />
            {isResolving ? (
              <View style={styles.resolvingRow}>
                <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
                <Text style={[commonStyles.listItemTitle, {paddingLeft: 8}]}>Resolving…</Text>
              </View>
            )
              : (
                <View style={styles.buttonRow}>
                  <Button
                    buttonStyle={styles.button}
                    disabled={!!resolvingId}
                    onPress={() => handleResolve(id, 'device')}
                    title={'Keep Device'}
                    titleStyle={styles.buttonTitle}
                    type={'outline'}
                  />
                  <Button
                    buttonStyle={styles.button}
                    disabled={!!resolvingId}
                    onPress={() => handleResolve(id, 'server')}
                    title={'Keep Server'}
                    titleStyle={styles.buttonTitle}
                    type={'outline'}
                  />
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
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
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
