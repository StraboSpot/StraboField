import React from 'react';

import {act, create} from 'react-test-renderer';

import {postRequest} from './serverRequests.helpers';
import useServerRequests from './useServerRequests';

const mockState = {
  connections: {databaseEndpoint: {endpoint: '', isSelected: false}},
  user: {encoded_login: 'login'},
};

jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: selector => selector(mockState),
}));
jest.mock('./serverRequests.helpers', () => ({postRequest: jest.fn()}));

const getHook = () => {
  let hookApi;
  const Probe = () => {
    hookApi = useServerRequests();
    return null;
  };
  act(() => {
    create(<Probe/>);
  });
  return hookApi;
};

const samplePath = '/samples/3086/17944282066385';
const samplePage = 'https://strabospot.org/samples/3086/17944282066385';

beforeEach(() => {
  postRequest.mockReset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('getSignedInWebUrl', () => {
  it('signs in through auto_login and goes on to the page', async () => {
    postRequest.mockResolvedValue({expires_in: 60, token: 'a+b/c'});
    expect(await getHook().getSignedInWebUrl(samplePath)).toBe('https://strabospot.org/auto_login?token=a%2Bb%2Fc'
      + '&next=%2Fsamples%2F3086%2F17944282066385');
    expect(postRequest).toHaveBeenCalledWith('https://strabospot.org/db/webLoginToken', {},
      {token: 'login', type: 'basic'});
  });

  it('opens the page itself when the server gives no token', async () => {
    postRequest.mockResolvedValue({});
    expect(await getHook().getSignedInWebUrl(samplePath)).toBe(samplePage);
  });

  it('opens the page itself when the token request fails', async () => {
    postRequest.mockRejectedValue(new Error('Network timeout'));
    expect(await getHook().getSignedInWebUrl(samplePath)).toBe(samplePage);
  });
});
