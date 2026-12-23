import {useDispatch} from 'react-redux';

import {resolvedDatasetDelete, setLastSyncedDatasets} from '../../connections/connections.slice';
import {confirmedDatasetDelete, undidDatasetDelete} from '../projects.slice';

// The user's choice for a dataset deleted here that changed on the server since, given as
// connections.conflictedDatasetDeletes holds it, as the server lists it. Either choice only changes this device: the
// next sync deletes it on the server, or brings it back down.
const useDatasetDeleteConflicts = () => {
  /* Data Hooks */

  const dispatch = useDispatch();

  /* Exported Functions */

  const bringBackDataset = ({id}) => {
    dispatch(undidDatasetDelete(id));
    dispatch(resolvedDatasetDelete(id));
  };

  // The server's copy as the user was told of it is now the base, so one changed again after that is asked about again
  const keepDatasetDeleted = (serverDataset) => {
    dispatch(setLastSyncedDatasets([serverDataset]));
    dispatch(confirmedDatasetDelete(serverDataset.id));
    dispatch(resolvedDatasetDelete(serverDataset.id));
  };

  return {
    bringBackDataset,
    keepDatasetDeleted,
  };
};

export default useDatasetDeleteConflicts;
