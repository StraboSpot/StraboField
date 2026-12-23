import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Platform, StyleSheet, Text, View} from 'react-native';

import {Button, Icon} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import syncConflictStyles from './syncConflict.styles';
import {
  DatasetNameComparison,
  getProjectPartTitle,
  ProjectPartComparison,
  SpotConflictComparison,
} from './SyncConflictComparison';
import useDatasetDeleteConflicts from './useDatasetDeleteConflicts';
import useDatasetNameConflicts from './useDatasetNameConflicts';
import useProjectConflicts from './useProjectConflicts';
import useSpotConflicts from './useSpotConflicts';
import {getPartValue, KEEP_BOTH_PART_TYPES} from '../../../services/files/projectMerge.helpers';
import {getChoiceKeys, getConflictedServerSpots, getSpotMerge} from '../../../services/files/spotMerge.helpers';
import {
  isDatasetInConflict,
  selectConflictedSpots,
  selectIsProjectMissingOnServer,
} from '../../../services/files/syncConflicts.helpers';
import useUpload from '../../../services/files/useUpload';
import commonStyles from '../../../shared/common.styles';
import {isSameId, pluralize} from '../../../shared/helpers';
import {
  PRIMARY_ACCENT_COLOR,
  SECONDARY_TEXT_COLOR,
  SMALL_TEXT_SIZE,
  WARNING_COLOR,
} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import SectionDivider from '../../../shared/ui/SectionDivider';
import ConnectionRequiredMessage from '../../../shared/ui/text/ConnectionRequiredMessage';
import useResetState from '../../../store/useResetState';
import {
  choseUploadProjectAgain,
  clearConflictedDatasetId,
  keptMissingProjectOnDevice,
  requestedSyncNow,
} from '../../connections/connections.slice';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';
import {selectHasUnsavedEdits} from '../../home/useUnsavedEdit';
import {getSpotsCount} from '../../spots/spots.helpers';
import {BACKUP_ICON_NAMES, ICON_TYPE} from '../backup/backup.constants';
import useDeleteDataset from '../datasets/useDeleteDataset';
import useProject from '../useProject';

// Every choice a sync leaves the user. onLastResolved(isSyncNeeded) runs once the last is made, saying whether any still
// has to go up, for the caller to send. Closed before then, those made are sent with a sync of their own.
const SyncConflictChoices = ({onLastResolved}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const conflictedDatasetDeletes = useSelector(state => state.connections.conflictedDatasetDeletes);
  const conflictedDatasetIds = useSelector(state => state.connections.conflictedDatasetIds);
  const conflictedDatasetNames = useSelector(state => state.connections.conflictedDatasetNames);
  const conflictedProjectParts = useSelector(state => state.connections.conflictedProjectParts);
  const conflictedSpots = useSelector(selectConflictedSpots);
  const datasets = useSelector(state => state.project.datasets);
  const expectedServerCopies = useSelector(state => state.project.expectedServerCopies);
  const hasUnsavedEdits = useSelector(selectHasUnsavedEdits);
  const isAutoSyncing = useSelector(state => state.connections.isAutoSyncing);
  const isProjectMissingOnServer = useSelector(selectIsProjectMissingOnServer);
  const movedSpotsToUpload = useSelector(state => state.project.movedSpotsToUpload);
  const project = useSelector(state => state.project.project);
  const spots = useSelector(state => state.spot.spots);

  const {bringBackDataset, keepDatasetDeleted} = useDatasetDeleteConflicts();
  const {keepDeviceName, keepServerName} = useDatasetNameConflicts();
  const {deleteDataset, getDatasetDeleteCheck} = useDeleteDataset();
  const isConnectionAvailable = useIsConnectionAvailable();
  const {isReadOnlyDataset} = useProject();
  const {keepBothParts, keepDevicePart, keepServerPart} = useProjectConflicts();
  const {clearProject} = useResetState();
  const {keepChosenFeatures, keepDeviceSpots, keepServerSpots} = useSpotConflicts();
  const {settleIfBackOnServer, uploadDatasetAgain} = useUpload();

  /* Local State */

  // A choice made here changed only this device, so a sync still has to send it
  const isSyncNeededRef = useRef(false);

  // The copies chosen so far for the features of each Spot with several in conflict: Spot id → choiceKey → 'device' or
  // 'server'. Nothing changes until all of a Spot's are chosen.
  const [featureChoices, setFeatureChoices] = useState({});

  // Id currently being resolved, so we can disable that row's buttons and show a spinner.
  const [resolvingId, setResolvingId] = useState(null);

  /* Derived Variables */

  // A dataset kept whole, one side or the other, takes its name and Spots in conflict with it, so they aren't asked
  // about apart
  const isShown = conflict => !isDatasetInConflict(conflictedDatasetIds, conflict.datasetId);
  const shownNameConflicts = conflictedDatasetNames.filter(isShown);
  const shownSpotConflicts = conflictedSpots.filter(isShown);
  const changeConflictCount = conflictedProjectParts.length + shownNameConflicts.length + shownSpotConflicts.length;
  // Every choice left, so we know when the last one is made
  const conflictCount = changeConflictCount + conflictedDatasetDeletes.length + conflictedDatasetIds.length
    + (isProjectMissingOnServer ? 1 : 0);
  const projectName = project?.description?.project_name;
  // Each choice waits for one being made, and for a running sync, which can still find more conflicts and is sending
  // what a dataset's choice would send. Unsaved changes come first too, or saving them after would go over the copy chosen
  const isChoiceBlocked = !!resolvingId || isAutoSyncing || hasUnsavedEdits;
  const isWeb = Platform.OS === 'web';
  // The name and Spots in conflict of each dataset, those with a name in conflict first, then in the order found
  const datasetIdsWithConflicts = [
    ...new Set([...shownNameConflicts, ...shownSpotConflicts].map(({datasetId}) => String(datasetId)))];
  const conflictsByDataset = datasetIdsWithConflicts.map(datasetId => ({
    datasetId: datasetId,
    nameConflict: shownNameConflicts.find(conflict => isSameId(conflict.datasetId, datasetId)),
    spotConflicts: shownSpotConflicts.filter(conflict => isSameId(conflict.datasetId, datasetId)),
  }));

  // The features in conflict of each Spot that can be merged, by Spot id, worked out as the Spot is now, as it can have
  // been edited since the conflict was found
  const featureConflicts = useMemo(() => {
    const state = {project: {datasets, expectedServerCopies, movedSpotsToUpload}, spot: {spots}};
    const otherSpots = getConflictedServerSpots(conflictedSpots);
    return Object.fromEntries(conflictedSpots.map(conflict => (
      [conflict.spotId, getSpotMerge(state, conflict, {otherSpots: otherSpots})?.conflicts])));
  }, [conflictedSpots, datasets, expectedServerCopies, movedSpotsToUpload, spots]);

  /* Side Effects */

  // Closed before the last choice, what the choices changed goes up with a sync of its own, with auto sync off as well
  useEffect(() => () => {
    if (isSyncNeededRef.current) dispatch(requestedSyncNow());
  }, []);

  /* Event Handlers */

  // Can be changed until the last of the Spot's features has its copy chosen, which settles the Spot
  const handleChooseFeature = (conflict, choiceKey, keep) => {
    const choices = {...featureChoices[conflict.spotId], [choiceKey]: keep};
    if (!getChoiceKeys(featureConflicts[conflict.spotId]).every(key => choices[key])) {
      setFeatureChoices({...featureChoices, [conflict.spotId]: choices});
      return;
    }
    keepChosenFeatures(conflict, choices);
    finishDatasetChoices({spotConflicts: [conflict]});
  };

  // Asked first, as nothing of it is left anywhere after. One since deleted here too has nothing left to delete.
  const handleDeleteDatasetPressed = (datasetId) => {
    const dataset = datasets[datasetId];
    if (!dataset) {
      settleDataset(datasetId, () => dispatch(clearConflictedDatasetId(datasetId)));
      return;
    }
    const spotsText = pluralize(getSpotsCount(dataset.spotIds, spots), 'Spot');
    alert('Delete It Here Too?',
      `${dataset.name} and its ${spotsText} will be deleted from this device, with any changes made here.`
      + ' This can\'t be undone.',
      [{text: 'Cancel', style: 'cancel'}, {
        text: 'Delete', style: 'destructive', onPress: () => settleDataset(datasetId, () => deleteDatasetHere(dataset)),
      }]);
  };

  // Web only, where the project is the server's: deleted there, it is deleted here too, and anything else in conflict
  // goes with it. Asked first, as nothing of it is left anywhere after.
  const handleLeaveDeletedPressed = () => {
    alert('Leave It Deleted?',
      'This project will be deleted here too, with any changes made here since it was deleted on the server.',
      [{text: 'Cancel', style: 'cancel'}, {
        text: 'Delete', style: 'destructive', onPress: () => {
          // Gone with the project, so there is nothing left to send
          isSyncNeededRef.current = false;
          clearProject();
          finishChoices();
        },
      }]);
  };

  // Changes only this device, so it needs no connection and nothing to wait for
  const handleResolveDatasetDelete = (serverDataset, choose) => {
    choose(serverDataset);
    isSyncNeededRef.current = true;
    if (conflictCount <= 1) finishChoices();
  };

  // Asked first, as the changes made on the server go with it
  const handleKeepDatasetDeletedPressed = (serverDataset) => {
    alert('Delete It There Too?',
      `${serverDataset.name} will be deleted from the server, with the changes made to it there. This can't be undone.`,
      [{text: 'Cancel', style: 'cancel'}, {
        text: 'Delete', style: 'destructive', onPress: () => handleResolveDatasetDelete(serverDataset, keepDatasetDeleted),
      }]);
  };

  // Uploading it again changes nothing until a sync sends it all; keeping it on this device stops syncing it
  const handleResolveMissingProject = (keep) => {
    if (keep === 'upload') {
      dispatch(choseUploadProjectAgain());
      isSyncNeededRef.current = true;
    }
    else dispatch(keptMissingProjectOnDevice());
    if (conflictCount <= 1) finishChoices();
  };

  // Changes only this device, with the server's value the merge kept, so it needs no connection and nothing to wait for
  const handleResolveProjectPart = (part, keep) => {
    if (keep === 'both') keepBothParts(part);
    else if (keep === 'device') keepDevicePart(part);
    else keepServerPart(part);
    isSyncNeededRef.current = true;
    if (conflictCount <= 1) finishChoices();
  };

  // Changes only this device, with the server's copy the merge kept, so it needs no connection and nothing to wait for
  const handleResolveInDataset = ({nameConflict, spotConflicts = []}, keep) => {
    const isKeepingDevice = keep === 'device';
    if (nameConflict) (isKeepingDevice ? keepDeviceName : keepServerName)(nameConflict);
    if (spotConflicts.length) (isKeepingDevice ? keepDeviceSpots : keepServerSpots)(spotConflicts);
    finishDatasetChoices({nameConflict, spotConflicts});
  };

  /* Logic Helpers */

  // Checked with the server first: put back there meanwhile, it isn't deleted, and the next sync merges the two. Returns
  // whether that settled it.
  const deleteDatasetHere = async (dataset) => {
    if (await settleIfBackOnServer(dataset.id)) return true;
    if (!await deleteDataset(dataset)) return false;
    dispatch(clearConflictedDatasetId(dataset.id));
    return true;
  };

  // The last choice is made, so the caller goes on, told whether one still has to go up, which is then its to send
  const finishChoices = () => {
    const isSyncNeeded = isSyncNeededRef.current;
    isSyncNeededRef.current = false;
    onLastResolved(isSyncNeeded);
  };

  // What was chosen for a Spot's features says nothing of a later conflict in it
  const finishDatasetChoices = ({nameConflict, spotConflicts}) => {
    const settledSpotIds = spotConflicts.map(({spotId}) => String(spotId));
    setFeatureChoices(Object.fromEntries(
      Object.entries(featureChoices).filter(([spotId]) => !settledSpotIds.includes(spotId))));
    isSyncNeededRef.current = true;
    if (conflictCount <= spotConflicts.length + (nameConflict ? 1 : 0)) finishChoices();
  };

  // Runs the user's choice for a dataset the server no longer has. One returning false leaves it in conflict.
  const settleDataset = async (datasetId, choose) => {
    setResolvingId(datasetId);
    try {
      if (await choose() === false) return;
      if (conflictCount <= 1) finishChoices();
    }
    catch (err) {
      console.error('Error resolving sync conflict:', err);
      alert('Conflict Not Resolved', err.message);
    }
    finally {
      setResolvingId(null);
    }
  };

  /* Render Functions */

  // Keep Device and Keep Server, each under the column of the copy it keeps. One chosen but not yet applied
  // (chosenSide) is filled in.
  const renderChoiceButtons = ({chosenSide, isDisabled, onKeepDevice, onKeepServer, titleEnd = ''}) => (
    <View style={[syncConflictStyles.columnsRow, styles.buttonRow]}>
      <View style={syncConflictStyles.labelCell}/>
      <View style={syncConflictStyles.buttonCell}>
        <Button
          buttonStyle={[styles.button, chosenSide === 'device' && styles.chosenButton]}
          disabled={isDisabled}
          onPress={onKeepDevice}
          title={'Keep Device' + titleEnd}
          titleStyle={[styles.buttonTitle, chosenSide === 'device' && styles.chosenButtonTitle]}
          type={'outline'}
        />
      </View>
      <View style={syncConflictStyles.buttonCell}>
        <Button
          buttonStyle={[styles.button, chosenSide === 'server' && styles.chosenButton]}
          disabled={isDisabled}
          onPress={onKeepServer}
          title={'Keep Server' + titleEnd}
          titleStyle={[styles.buttonTitle, chosenSide === 'server' && styles.chosenButtonTitle]}
          type={'outline'}
        />
      </View>
    </View>
  );

  const renderConflictDivider = text => (
    <SectionDivider
      dividerText={text}
      leftIcon={<Icon color={WARNING_COLOR} name={BACKUP_ICON_NAMES.CONFLICT} size={18} type={ICON_TYPE}/>}
    />
  );

  const renderDatasetDivider = datasetId => (
    renderConflictDivider('Dataset: ' + (datasets[datasetId]?.name || datasetId)));

  const renderDeletedDataset = serverDataset => (
    <View key={'deleted-' + serverDataset.id}>
      {renderConflictDivider('Dataset: ' + serverDataset.name)}
      <Text style={[commonStyles.listItemTitle, styles.intro]}>
        {'This dataset was deleted on this device, but it has changed on the server since. Bring it back to keep the '
          + 'server\'s copy, or delete it there too.'}
      </Text>
      <View style={styles.missingButtonRow}>
        <Button
          buttonStyle={styles.button}
          disabled={isChoiceBlocked}
          onPress={() => handleResolveDatasetDelete(serverDataset, bringBackDataset)}
          title={'Bring It Back'}
          titleStyle={styles.buttonTitle}
          type={'outline'}
        />
        <Button
          buttonStyle={styles.button}
          disabled={isChoiceBlocked}
          onPress={() => handleKeepDatasetDeletedPressed(serverDataset)}
          title={'Delete There Too'}
          titleStyle={styles.buttonTitle}
          type={'outline'}
        />
      </View>
    </View>
  );

  // One that can't be deleted says why in a toast, which a modal would hide, so it is said here instead, with only the
  // upload offered
  const renderMissingDataset = (id) => {
    const dataset = datasets[id];
    const cantDeleteReason = dataset && (isReadOnlyDataset(id) ? `${dataset.name} is read only.`
      : getDatasetDeleteCheck(dataset).readOnlyMessage);
    const isDisabled = isChoiceBlocked || !isConnectionAvailable;
    return (
      <View key={id}>
        {renderDatasetDivider(id)}
        <Text style={[commonStyles.listItemTitle, styles.intro]}>
          {'This dataset is no longer on the server. It may have been deleted there. Upload it again to put it back'
            + (cantDeleteReason ? `. It can't be deleted here: ${cantDeleteReason}` : ', or delete it here too.')}
        </Text>
        {String(resolvingId) === String(id) ? (
          <View style={styles.resolvingRow}>
            <ActivityIndicator color={PRIMARY_ACCENT_COLOR} size={'small'}/>
            <Text style={[commonStyles.listItemTitle, {paddingLeft: 8}]}>Resolving…</Text>
          </View>
        ) : (
          <View style={styles.missingButtonRow}>
            <Button
              buttonStyle={styles.button}
              disabled={isDisabled}
              onPress={() => settleDataset(id, () => uploadDatasetAgain(id))}
              title={'Upload It Again'}
              titleStyle={styles.buttonTitle}
              type={'outline'}
            />
            {!cantDeleteReason && (
              <Button
                buttonStyle={styles.button}
                disabled={isDisabled}
                onPress={() => handleDeleteDatasetPressed(id)}
                title={'Delete Here Too'}
                titleStyle={styles.buttonTitle}
                type={'outline'}
              />
            )}
          </View>
        )}
      </View>
    );
  };

  // The web works on the server's copy, so it can't keep the project apart from the server: it puts it back there or
  // deletes it here too
  const renderMissingProject = () => (
    <View>
      {renderConflictDivider('Project: ' + projectName)}
      <Text style={[commonStyles.listItemTitle, styles.intro]}>
        {'This project is no longer on the server. It may have been deleted there. Upload it again to put it back'
          + (isWeb ? ', or leave it deleted to delete it here too.'
            : ', or keep it on this device only and stop syncing it.')}
      </Text>
      <View style={styles.missingButtonRow}>
        <Button
          buttonStyle={styles.button}
          disabled={isChoiceBlocked}
          onPress={() => handleResolveMissingProject('upload')}
          title={'Upload It Again'}
          titleStyle={styles.buttonTitle}
          type={'outline'}
        />
        <Button
          buttonStyle={styles.button}
          disabled={isChoiceBlocked}
          onPress={isWeb ? handleLeaveDeletedPressed : () => handleResolveMissingProject('device')}
          title={isWeb ? 'Leave It Deleted' : 'Keep on This Device'}
          titleStyle={styles.buttonTitle}
          type={'outline'}
        />
      </View>
    </View>
  );

  // Keep Both, for an item on both sides that both copies of can be kept, goes under the other two
  const renderProjectPartConflict = (part) => {
    const isKeepBothOffered = KEEP_BOTH_PART_TYPES.includes(part.type) && part.server !== undefined
      && getPartValue(project, part) !== undefined;
    return (
      <View key={[part.type, part.templateKey, part.key, part.id].join('/')}>
        {renderConflictDivider('Project: ' + getProjectPartTitle(part))}
        <ProjectPartComparison part={part}/>
        {renderChoiceButtons({
          isDisabled: isChoiceBlocked,
          onKeepDevice: () => handleResolveProjectPart(part, 'device'),
          onKeepServer: () => handleResolveProjectPart(part, 'server'),
        })}
        {isKeepBothOffered && (
          <View style={styles.keepBothRow}>
            <Button
              buttonStyle={styles.button}
              disabled={isChoiceBlocked}
              onPress={() => handleResolveProjectPart(part, 'both')}
              title={'Keep Both'}
              titleStyle={styles.buttonTitle}
              type={'outline'}
            />
          </View>
        )}
      </View>
    );
  };

  // With several to choose for, its name among them, one pair settles all of the dataset's at once
  const renderConflictsInDataset = ({datasetId, nameConflict, spotConflicts}) => (
    <View key={'inside-' + datasetId}>
      {renderDatasetDivider(datasetId)}
      {spotConflicts.length + (nameConflict ? 1 : 0) > 1 && renderChoiceButtons({
        isDisabled: isChoiceBlocked,
        onKeepDevice: () => handleResolveInDataset({nameConflict, spotConflicts}, 'device'),
        onKeepServer: () => handleResolveInDataset({nameConflict, spotConflicts}, 'server'),
        titleEnd: ' for Dataset',
      })}
      {nameConflict && (
        <>
          <DatasetNameComparison deviceName={datasets[datasetId]?.name} serverName={nameConflict.serverName}/>
          {renderChoiceButtons({
            isDisabled: isChoiceBlocked,
            onKeepDevice: () => handleResolveInDataset({nameConflict}, 'device'),
            onKeepServer: () => handleResolveInDataset({nameConflict}, 'server'),
          })}
        </>
      )}
      {spotConflicts.map(conflict => (
        <View key={conflict.spotId}>
          <SpotConflictComparison
            conflict={conflict}
            conflicts={featureConflicts[conflict.spotId]}
            renderFeatureChoice={choiceKey => renderChoiceButtons({
              chosenSide: featureChoices[conflict.spotId]?.[choiceKey],
              isDisabled: isChoiceBlocked,
              onKeepDevice: () => handleChooseFeature(conflict, choiceKey, 'device'),
              onKeepServer: () => handleChooseFeature(conflict, choiceKey, 'server'),
            })}
          />
          {getChoiceKeys(featureConflicts[conflict.spotId]).length > 1 && (
            <Text style={[commonStyles.listItemTitle, styles.intro]}>
              Choose a copy for each, or one copy for all of them.
            </Text>
          )}
          {renderChoiceButtons({
            isDisabled: isChoiceBlocked,
            onKeepDevice: () => handleResolveInDataset({spotConflicts: [conflict]}, 'device'),
            onKeepServer: () => handleResolveInDataset({spotConflicts: [conflict]}, 'server'),
            titleEnd: getChoiceKeys(featureConflicts[conflict.spotId]).length > 1 ? ' for All' : '',
          })}
        </View>
      ))}
    </View>
  );

  /* View */

  return (
    <>
      {hasUnsavedEdits && conflictCount > 0 && (
        <Text style={[commonStyles.listItemTitle, styles.intro]}>
          You have unsaved changes. Save or discard them before resolving conflicts.
        </Text>
      )}
      {isProjectMissingOnServer && renderMissingProject()}
      {/* A dataset's choices need the server; the rest change only this device, and sync after */}
      {!isConnectionAvailable && conflictedDatasetIds.length > 0 && (
        <ConnectionRequiredMessage actionText={'resolve conflicts'}/>
      )}
      {conflictedDatasetIds.map(renderMissingDataset)}
      {conflictedDatasetDeletes.map(renderDeletedDataset)}
      {changeConflictCount > 0 && (
        <Text style={[commonStyles.listItemTitle, styles.intro]}>
          These items were changed on both this device and the server. Choose which copy to keep for each.
          What you don't keep of the items shown will be overwritten.
        </Text>
      )}
      {isAutoSyncing && conflictCount > 0 && (
        <Text style={[commonStyles.listItemTitle, styles.intro]}>Waiting for the sync to finish…</Text>
      )}
      {conflictedProjectParts.map(renderProjectPartConflict)}
      {conflictsByDataset.map(renderConflictsInDataset)}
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
  chosenButton: {
    backgroundColor: PRIMARY_ACCENT_COLOR,
  },
  chosenButtonTitle: {
    color: SECONDARY_TEXT_COLOR,
  },
  intro: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  keepBothRow: {
    alignItems: 'center',
    paddingBottom: 10,
  },
  missingButtonRow: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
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
