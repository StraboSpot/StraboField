import React from 'react';

import {act, create} from 'react-test-renderer';

import useUpload from './useUpload';

const mockServer = {
  addDatasetToProject: jest.fn(),
  deleteAllSpotsInDataset: jest.fn(),
  updateDataset: jest.fn(),
  updateDatasetSpots: jest.fn(),
};
let mockState;

jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: selector => selector(mockState),
}));
jest.mock('@sayem314/react-native-keep-awake', () => ({activateKeepAwake: jest.fn(), deactivateKeepAwake: jest.fn()}));
jest.mock('../network/useServerRequests', () => () => mockServer);
jest.mock('./useUploadImages', () => () => ({initializeImageUpload: jest.fn()}));
jest.mock('./useAutoSave', () => ({useAutoSaveNow: () => ({autoSaveNow: jest.fn()})}));
jest.mock('../../modules/project/useProject', () => () => ({checkValidDateTime: jest.fn()}));
jest.mock('../../shared/ui/alert', () => jest.fn());
jest.mock('../../store/ConfigureStore', () => ({store: {getState: () => mockState}}));

const makeSpot = id => ({properties: {id: id, modified_timestamp: 1}, type: 'Feature'});

const getHook = () => {
  let hookApi;
  const Probe = () => {
    hookApi = useUpload();
    return null;
  };
  act(() => {
    create(<Probe/>);
  });
  return hookApi;
};

const setState = (dataset, spots) => {
  mockState = {
    project: {datasets: {[dataset.id]: dataset}, project: {id: 1}},
    spot: {spots: spots},
    user: {encoded_login: 'login'},
  };
};

beforeEach(() => {
  Object.values(mockServer).forEach(mock => mock.mockReset());
  mockServer.updateDataset.mockResolvedValue({modified_on_server: true});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('uploading a dataset\'s Spots', () => {
  it('leaves the server\'s Spots alone when none of the dataset\'s Spots are on the device', async () => {
    setState({id: 10, name: 'Field', spotIds: [1, 2]}, {});
    await expect(getHook().uploadDatasets()).rejects.toThrow('None of the 2 Spots in Field were found');
    expect(mockServer.deleteAllSpotsInDataset).not.toHaveBeenCalled();
    expect(mockServer.updateDatasetSpots).not.toHaveBeenCalled();
  });

  it('empties the server\'s copy of a dataset that has no Spots', async () => {
    setState({id: 10, name: 'Field', spotIds: []}, {1: makeSpot(1)});
    await getHook().uploadDatasets();
    expect(mockServer.deleteAllSpotsInDataset).toHaveBeenCalledWith(10);
  });

  it('finds a Spot whose id the dataset holds as a string', async () => {
    setState({id: 10, name: 'Field', spotIds: ['5']}, {5: makeSpot(5)});
    await getHook().uploadDatasets();
    expect(mockServer.deleteAllSpotsInDataset).not.toHaveBeenCalled();
    expect(mockServer.updateDatasetSpots).toHaveBeenCalledWith(10, {features: [makeSpot(5)], type: 'FeatureCollection'});
  });
});
