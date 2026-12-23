import React from 'react';

import {act, create} from 'react-test-renderer';

import {handleAuthenticationError, postRequest} from './serverRequests.helpers';
import useServerRequests from './useServerRequests';

const mockState = {
  connections: {databaseEndpoint: {endpoint: '', isSelected: false}},
  user: {encoded_login: 'login'},
};

jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
  useSelector: selector => selector(mockState),
}));
jest.mock('./serverRequests.helpers', () => ({
  getDeviceIdHeader: () => ({}),
  handleAuthenticationError: jest.fn(() => Promise.reject('Login refused')),
  postRequest: jest.fn(),
}));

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

// One from before the check might store the timestamp with the project
it('sends the timestamp the server\'s project is expected to have, but not to a custom server', () => {
  const getSentBody = () => postRequest.mock.calls.at(-1)[1];
  getHook().updateProject({id: 1}, 7);
  expect(getSentBody()).toEqual({expected_modified_timestamp: 7, id: 1});
  getHook().updateProject({id: 1});
  expect(getSentBody()).toEqual({id: 1});
  jest.replaceProperty(mockState.connections, 'databaseEndpoint', {endpoint: 'http://192.168.1.10/db', isSelected: true});
  getHook().updateProject({id: 1}, 7);
  expect(getSentBody()).toEqual({id: 1});
  jest.restoreAllMocks();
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

describe('uploadImage', () => {
  const requests = [];

  // Stands in for XMLHttpRequest, letting a test answer the upload with any status
  class FakeXMLHttpRequest {
    constructor() {
      this.listeners = {};
      this.upload = {addEventListener: jest.fn()};
      requests.push(this);
    }

    addEventListener(name, listener) {
      this.listeners[name] = listener;
    }

    open() {}

    send() {}

    setRequestHeader() {}

    answer(status) {
      this.status = status;
      this.response = '{}';
      this.listeners.load();
    }
  }

  const realXMLHttpRequest = global.XMLHttpRequest;
  beforeAll(() => {
    global.XMLHttpRequest = FakeXMLHttpRequest;
  });
  afterAll(() => {
    global.XMLHttpRequest = realXMLHttpRequest;
  });
  beforeEach(() => {
    handleAuthenticationError.mockClear();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  let xhr;
  const startUpload = () => {
    const upload = getHook().uploadImage(new FormData());
    xhr = requests.at(-1);
    return upload;
  };

  it('resolves when the server stores the file', async () => {
    const upload = startUpload();
    xhr.answer(201);
    await expect(upload).resolves.toBe('{}');
  });

  it.each([500, 502, 504])('rejects a %i rather than counting the image as uploaded', async (status) => {
    const upload = startUpload();
    xhr.answer(status);
    await expect(upload).rejects.toThrow(`The server answered ${status}`);
  });

  it('says when the image is too large', async () => {
    const upload = startUpload();
    xhr.answer(413);
    await expect(upload).rejects.toThrow('too large');
  });

  it('hands a 401 to the shared sign-in handling', async () => {
    const upload = startUpload();
    xhr.answer(401);
    await expect(upload).rejects.toBe('Login refused');
    expect(handleAuthenticationError).toHaveBeenCalledWith('https://strabospot.org/db/image',
      {token: 'login', type: 'basic'});
  });

  it('rejects a connection that fails or stalls', async () => {
    const failed = startUpload();
    xhr.listeners.error('offline');
    await expect(failed).rejects.toThrow('could not be sent');
    const stalled = startUpload();
    expect(xhr.timeout).toBeGreaterThan(0);
    xhr.listeners.timeout();
    await expect(stalled).rejects.toThrow('timed out');
  });
});
