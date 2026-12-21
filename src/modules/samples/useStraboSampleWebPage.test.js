import React from 'react';

import {act, create} from 'react-test-renderer';

import useStraboSampleWebPage from './useStraboSampleWebPage';
import {openUrl} from '../../shared/helpers';

const spotId = 1756000000002;
const strabosamplesId = '17944282066385';

const mockState = {
  connections: {isOnline: {isInternetReachable: true}},
  project: {datasets: {}, sampleSpotIdsToUpload: []},
  user: {straboUserId: 3086},
};

jest.mock('react-redux', () => ({useSelector: selector => selector(mockState)}));
// The server has the link on this Spot, and signs the user in to the website with a token
const mockGetSignedInWebUrl = jest.fn(async path => `https://strabospot.org/auto_login?token=t&next=${path}`);
jest.mock('../../services/network/useServerRequests', () => () => ({
  getSignedInWebUrl: mockGetSignedInWebUrl,
  getStraboSample: async () => ({subsystem_links: [{reference_id: 1756000000002, subsystem: 'field'}]}),
}));
jest.mock('../project/useProject', () => () => ({getDatasetIdFromSpotId: () => 12}));
jest.mock('../user/useUserProfile', () => () => ({getStraboUserId: jest.fn()}));
jest.mock('../../shared/helpers', () => ({
  ...jest.requireActual('../../shared/helpers'),
  openUrl: jest.fn(async () => {}),
}));
const mockAlert = jest.fn();
jest.mock('../../shared/ui/alert', () => (...args) => mockAlert(...args));

const getHook = () => {
  let hookApi;
  const Probe = () => {
    hookApi = useStraboSampleWebPage();
    return null;
  };
  act(() => {
    create(<Probe/>);
  });
  return hookApi;
};

beforeEach(() => {
  mockAlert.mockClear();
  mockGetSignedInWebUrl.mockClear();
  mockState.project.datasets = {};
  mockState.project.sampleSpotIdsToUpload = [];
  openUrl.mockClear();
});

describe('openStraboSampleWebPage', () => {
  it('opens the sample page signed in, as IGSN Data does', async () => {
    await getHook().openStraboSampleWebPage(strabosamplesId, spotId);
    expect(mockGetSignedInWebUrl).toHaveBeenCalledWith('/samples/3086/17944282066385');
    expect(openUrl).toHaveBeenCalledWith('https://strabospot.org/auto_login?token=t&next=/samples/3086/17944282066385');
    expect(mockAlert).not.toHaveBeenCalled();
  });

  it('opens a collaborator\'s sample under the owner of its dataset', async () => {
    mockState.project.datasets = {12: {id: 12, owner_straboUserId: 4100}};
    await getHook().openStraboSampleWebPage(strabosamplesId, spotId);
    expect(mockGetSignedInWebUrl).toHaveBeenCalledWith('/samples/4100/17944282066385');
  });

  it('asks for no sign-in token when the page will not open', async () => {
    mockState.project.sampleSpotIdsToUpload = [spotId];
    await getHook().openStraboSampleWebPage(strabosamplesId, spotId);
    expect(mockGetSignedInWebUrl).not.toHaveBeenCalled();
    expect(openUrl).not.toHaveBeenCalled();
    expect(mockAlert).toHaveBeenCalledWith('Changes Not Uploaded', expect.any(String));
  });
});
