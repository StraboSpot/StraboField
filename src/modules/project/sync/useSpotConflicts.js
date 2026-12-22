import {useDispatch} from 'react-redux';

import {
  getConflictedServerSpots,
  getSpotMerge,
  getSpotWithImagesInConflict,
} from '../../../services/files/spotMerge.helpers';
import {isEmpty} from '../../../shared/helpers';
import {store} from '../../../store/ConfigureStore';
import {removedConflictedSpots} from '../../connections/connections.slice';
import useImageFileVersions from '../../images/useImageFileVersions';
import {getLatestTimestamp} from '../../spots/spots.helpers';
import {addedSpotsFromServer, editedOrCreatedSpots} from '../../spots/spots.slice';
import {addedDataset, keptDeviceSpots, keptServerSpots} from '../projects.slice';

// The user's choice for Spots changed on both this device and the server, each given as connections.conflictedSpots
// holds it ({datasetId, serverSpot, spotId}). A Spot that can be merged (getSpotMerge) takes the copy chosen only for
// the features changed on both sides, and every other change from both; one that can't is kept whole. Either choice only
// changes this device, with the server's copy the merge kept, so it works offline, and the next sync or upload sends
// what is to go up.
const useSpotConflicts = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const {discardImageFilesOf, keepDeviceImageFiles} = useImageFileVersions();

  /* Internal Functions */

  // The merged Spots (withMerges) go up. The file of an image in conflict follows the side taken for it, and no other
  // file is settled: one redrawn only on the server is the server's. The Spots are loaded first, as what a sync brings
  // is, so the files of images taken from the server are known to be behind.
  const keepMergedSpots = (conflicts, getSide) => {
    if (isEmpty(conflicts)) return;
    const {spots} = store.getState().spot;
    const getImagesTakenFrom = side => conflicts.map(({serverSpot, spotMerge}) => getSpotWithImagesInConflict(
      serverSpot, spotMerge.conflicts.filter(({choiceKey}) => getSide(choiceKey) === side)));
    keepDeviceImageFiles(conflicts.map(({spotId}) => spots[spotId]), getImagesTakenFrom('device'));
    discardImageFilesOf(getImagesTakenFrom('server'));
    const mergedSpots = conflicts.map(({spotMerge}) => spotMerge.spot);
    dispatch(addedSpotsFromServer(mergedSpots));
    sendOverServer(conflicts, mergedSpots);
  };

  // The Spots given go up over the server's copies: each is recorded as changed since the server's copy and stamped
  // later than both, so the server takes it over its own
  const sendOverServer = (conflicts, spotsToSend) => {
    dispatch(keptDeviceSpots(conflicts));
    if (isEmpty(spotsToSend)) return;
    const laterThan = getLatestTimestamp([...spotsToSend, ...conflicts.map(({serverSpot}) => serverSpot)]);
    dispatch(editedOrCreatedSpots(spotsToSend, {laterThan: laterThan}));
  };

  // Each conflict with the Spot as merged (null when it can't be), the features in conflict taken from the side getSide
  // gives for their choiceKey
  const withMerges = (conflicts, getSide) => {
    const state = store.getState();
    const otherSpots = getConflictedServerSpots(state.connections.conflictedSpots);
    return conflicts.map(conflict => (
      {...conflict, spotMerge: getSpotMerge(state, conflict, {getSide: getSide, otherSpots: otherSpots})}));
  };

  /* Exported Functions */

  // One Spot that can be merged, with a copy chosen for each feature in conflict (choices, a 'device' or 'server' by the
  // conflict's choiceKey)
  const keepChosenFeatures = (conflict, choices) => {
    const getSide = choiceKey => choices[choiceKey];
    keepMergedSpots(withMerges([conflict], getSide), getSide);
    dispatch(removedConflictedSpots([conflict.spotId]));
  };

  // This device's copy goes up over the server's, and its image files too. A Spot deleted here has no copy to stamp, so
  // its dataset is, for the delete to go up.
  const keepDeviceSpots = (conflictsToKeep) => {
    const getSide = () => 'device';
    const conflicts = withMerges(conflictsToKeep, getSide);
    const wholeConflicts = conflicts.filter(({spotMerge}) => !spotMerge);
    const {spots} = store.getState().spot;
    const deviceSpots = wholeConflicts.map(({spotId}) => spots[spotId]).filter(Boolean);
    keepMergedSpots(conflicts.filter(({spotMerge}) => spotMerge), getSide);
    keepDeviceImageFiles(deviceSpots, getConflictedServerSpots(wholeConflicts));
    sendOverServer(wholeConflicts, deviceSpots);
    const datasetIdsOfDeletes = new Set(
      wholeConflicts.filter(({spotId}) => !spots[spotId]).map(({datasetId}) => datasetId));
    datasetIdsOfDeletes.forEach((datasetId) => {
      const dataset = store.getState().project.datasets[datasetId];
      if (dataset) dispatch(addedDataset({...dataset}));
    });
    dispatch(removedConflictedSpots(conflicts.map(({spotId}) => spotId)));
  };

  // The server's copy replaces this device's, image files included, or, deleted there, the Spot leaves its dataset here
  // too. What was changed, deleted or moved here is dropped rather than sent, but for what a merged Spot keeps of it.
  const keepServerSpots = (conflictsToKeep) => {
    const getSide = () => 'server';
    const conflicts = withMerges(conflictsToKeep, getSide);
    const mergedConflicts = conflicts.filter(({spotMerge}) => spotMerge && !spotMerge.isServerCopy);
    const wholeConflicts = conflicts.filter(conflict => !mergedConflicts.includes(conflict));
    const serverSpots = getConflictedServerSpots(wholeConflicts);
    keepMergedSpots(mergedConflicts, getSide);
    discardImageFilesOf(serverSpots);
    if (!isEmpty(serverSpots)) dispatch(addedSpotsFromServer(serverSpots));
    dispatch(keptServerSpots(wholeConflicts.map(({datasetId, serverSpot, spotId}) => (
      {datasetId: datasetId, isOnServer: !!serverSpot, spotId: serverSpot?.properties.id ?? spotId}))));
    dispatch(removedConflictedSpots(conflicts.map(({spotId}) => spotId)));
  };

  return {
    keepChosenFeatures,
    keepDeviceSpots,
    keepServerSpots,
  };
};

export default useSpotConflicts;
