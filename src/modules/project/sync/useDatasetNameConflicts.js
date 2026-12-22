import {useDispatch, useSelector} from 'react-redux';

import {resolvedDatasetName} from '../../connections/connections.slice';
import {addedDataset, updatedDatasetProperties} from '../projects.slice';

// The user's choice for a dataset renamed differently on this device and on the server, given as
// connections.conflictedDatasetNames holds it ({datasetId, serverName}). Either choice only changes this device, and
// counts as a change to the dataset, so the next sync sends it: this device's name in place of the server's, or nothing
// new for the server's.
const useDatasetNameConflicts = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const datasets = useSelector(state => state.project.datasets);

  /* Exported Functions */

  // Added again as a new object, which counts as changing it
  const keepDeviceName = ({datasetId}) => {
    dispatch(addedDataset({...datasets[datasetId]}));
    dispatch(resolvedDatasetName(datasetId));
  };

  const keepServerName = ({datasetId, serverName}) => {
    dispatch(updatedDatasetProperties({id: datasetId, name: serverName}));
    dispatch(resolvedDatasetName(datasetId));
  };

  return {
    keepDeviceName,
    keepServerName,
  };
};

export default useDatasetNameConflicts;
