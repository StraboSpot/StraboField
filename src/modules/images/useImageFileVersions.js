import {Platform} from 'react-native';

import {useDispatch} from 'react-redux';

import {getDiscardedFileVersions, getImagesOf, getKeptDeviceFileVersions} from './imageFileVersions.helpers';
import {isEmpty} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import {updatedImageFileVersions} from '../connections/connections.slice';

// What choosing a copy of Spots over a conflict does to their image files (imageFileVersions.helpers). Native only: the
// web keeps no files of its own.
const useImageFileVersions = () => {
  /* Data Hooks */

  const dispatch = useDispatch();

  /* Internal Functions */

  const recordFileVersions = (fileVersions) => {
    if (Platform.OS !== 'web' && !isEmpty(fileVersions)) dispatch(updatedImageFileVersions(fileVersions));
  };

  /* Exported Functions */

  // The server's copy of these Spots replaces this device's: called before it does, while this device's are still there
  const discardImageFilesOf = (serverSpots) => {
    const {connections, spot} = store.getState();
    const deviceSpots = serverSpots.map(serverSpot => spot.spots[serverSpot.properties.id]).filter(Boolean);
    recordFileVersions(getDiscardedFileVersions(getImagesOf(deviceSpots), getImagesOf(serverSpots),
      connections.imageFileVersions));
  };

  // This device's copy of these Spots is kept over the server's
  const keepDeviceImageFiles = (deviceSpots, serverSpots) => {
    recordFileVersions(getKeptDeviceFileVersions(getImagesOf(deviceSpots), getImagesOf(serverSpots),
      store.getState().connections.imageFileVersions, Date.now()));
  };

  return {
    discardImageFilesOf,
    keepDeviceImageFiles,
  };
};

export default useImageFileVersions;
