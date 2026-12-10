import {useDispatch} from 'react-redux';

import {isEmpty} from '../../../shared/helpers';
import {store} from '../../../store/ConfigureStore';
import {removedConflictedSpots} from '../../connections/connections.slice';
import useImageFileVersions from '../../images/useImageFileVersions';
import {addedSpotsFromServer, editedOrCreatedSpots} from '../../spots/spots.slice';
import {addedDataset, keptDeviceSpots, keptServerSpots} from '../projects.slice';

// The user's choice for Spots changed on both this device and the server, each given as connections.conflictedSpots
// holds it ({datasetId, serverSpot, spotId}). Either choice only changes this device, with the server's copy the merge
// kept, so it works offline, and the next sync or upload sends what is to go up.
const useSpotConflicts = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const {discardImageFilesOf, keepDeviceImageFiles} = useImageFileVersions();

  /* Exported Functions */

  // This device's copy goes up over the server's: each is recorded as changed since the server's copy and stamped now,
  // so the server takes it over its own, and its image files too. A Spot deleted here has no copy to stamp, so its
  // dataset is, for the delete to go up.
  const keepDeviceSpots = (conflicts) => {
    dispatch(keptDeviceSpots(Object.fromEntries(conflicts.map(({serverSpot, spotId}) => (
      [spotId, serverSpot?.properties.modified_timestamp ?? null])))));
    const {project: {datasets}, spot: {spots}} = store.getState();
    const deviceSpots = conflicts.map(({spotId}) => spots[spotId]).filter(Boolean);
    keepDeviceImageFiles(deviceSpots, conflicts.map(({serverSpot}) => serverSpot).filter(Boolean));
    if (!isEmpty(deviceSpots)) dispatch(editedOrCreatedSpots(deviceSpots));
    const datasetIdsOfDeletes = new Set(conflicts.filter(({spotId}) => !spots[spotId]).map(({datasetId}) => datasetId));
    datasetIdsOfDeletes.forEach((datasetId) => {
      if (datasets[datasetId]) dispatch(addedDataset({...datasets[datasetId]}));
    });
    dispatch(removedConflictedSpots(conflicts.map(({spotId}) => spotId)));
  };

  // The server's copy replaces this device's, image files included, or, deleted there, the Spot leaves its dataset here
  // too. What was changed, deleted or moved here is dropped rather than sent.
  const keepServerSpots = (conflicts) => {
    const serverSpots = conflicts.map(({serverSpot}) => serverSpot).filter(Boolean);
    discardImageFilesOf(serverSpots);
    if (!isEmpty(serverSpots)) dispatch(addedSpotsFromServer(serverSpots));
    dispatch(keptServerSpots(conflicts.map(({datasetId, serverSpot, spotId}) => (
      {datasetId: datasetId, isOnServer: !!serverSpot, spotId: serverSpot?.properties.id ?? spotId}))));
    dispatch(removedConflictedSpots(conflicts.map(({spotId}) => spotId)));
  };

  return {
    keepDeviceSpots,
    keepServerSpots,
  };
};

export default useSpotConflicts;
