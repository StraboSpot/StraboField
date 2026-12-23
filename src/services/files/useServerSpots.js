import {isEmpty} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import useServerRequests from '../network/useServerRequests';

const useServerSpots = () => {
  /* Data Hooks */

  const {getDatasetSpots, getDatasetSpotTimestamps, getSomeDatasetSpots} = useServerRequests();

  /* Exported Functions */

  // The Spots the server has in a dataset, in its order. One with the timestamp it has here is the same copy, so this
  // device's stands in for it, unless isAlwaysFetched says otherwise of it, and only the others are fetched. The whole
  // dataset is fetched from a custom server, which can be from before it listed timestamps, or if any Spot asked for
  // didn't come (none do when over 1000 are), as a sync takes a missing one as deleted there.
  const getServerSpots = async (datasetId, encodedLogin, {isAlwaysFetched = () => false} = {}) => {
    const getAllSpots = async () => (await getDatasetSpots(datasetId, encodedLogin))?.features || [];
    if (store.getState().connections.databaseEndpoint.isSelected) return getAllSpots();
    const listedSpots = (await getDatasetSpotTimestamps(datasetId, encodedLogin))?.spots;
    if (!listedSpots) return getAllSpots();
    // Read before the fetch, so a Spot edited here meanwhile is still stood in for by the copy the server has
    const {spots} = store.getState().spot;
    const isSameHere = ({id, modified_timestamp: timestamp}) => spots[id]?.properties.modified_timestamp === timestamp
      && !isAlwaysFetched(spots[id]);
    const spotIdsToFetch = listedSpots.filter(listed => !isSameHere(listed)).map(({id}) => id);
    const fetchedSpots = isEmpty(spotIdsToFetch) ? []
      : (await getSomeDatasetSpots(datasetId, spotIdsToFetch, encodedLogin))?.features || [];
    if (fetchedSpots.length < spotIdsToFetch.length) return getAllSpots();
    const fetchedSpotsById = new Map(fetchedSpots.map(spot => [String(spot.properties.id), spot]));
    return listedSpots.map(({id}) => fetchedSpotsById.get(String(id)) ?? spots[id]);
  };

  return {getServerSpots};
};

export default useServerSpots;
