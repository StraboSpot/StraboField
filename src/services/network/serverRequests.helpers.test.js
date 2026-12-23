import {Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';

import {getRequest, handleResponse, isAuthenticationError} from './serverRequests.helpers';
import connectionsReducer from '../../modules/connections/connections.slice';
import homeReducer from '../../modules/home/home.slice';
import userReducer from '../../modules/user/userProfile.slice';

let mockStore;

jest.mock('../../store/ConfigureStore', () => ({store: {dispatch: action => mockStore.dispatch(action),
  getState: () => mockStore.getState()}}));

const refusedResponse = {
  headers: {get: () => 'application/json'},
  ok: false,
  status: 401,
  text: async () => '',
  url: 'https://strabospot.org/db/project/1',
};

// A request refused with the login the app still holds
const requestRefused = async () => {
  mockStore = configureStore({
    preloadedState: {user: {...userReducer(undefined, {type: 'init'}), encoded_login: 'login', isAuthenticated: true}},
    reducer: combineReducers({connections: connectionsReducer, home: homeReducer, user: userReducer}),
  });
  global.fetch = jest.fn().mockResolvedValue(refusedResponse);
  let error;
  try {
    await getRequest(refusedResponse.url, {token: 'login', type: 'basic'});
  }
  catch (err) {
    error = err;
  }
  expect(isAuthenticationError(error)).toBe(true);
  return {home: mockStore.getState().home, user: mockStore.getState().user};
};

// The caller tells by the code what to do about it. A 409 without one is an error as any other.
it('gives back what the server says of a save it refused as changed since', async () => {
  const answer = body => handleResponse({...refusedResponse, status: 409, text: async () => JSON.stringify(body)});
  mockStore = configureStore({reducer: combineReducers({connections: connectionsReducer})});
  expect(await answer({code: 'changed', Error: 'Changed.'})).toEqual({code: 'changed', Error: 'Changed.'});
  await expect(answer({Error: 'Conflict.'})).rejects.toBe('Conflict.');
});

// Native asks for the password again in place, keeping the map and unsynced data
it('asks to log in again when the login is refused', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  const {home, user} = await requestRefused();
  expect(home.isSessionExpiredModalVisible).toBe(true);
  expect(user.isAuthenticated).toBe(true);
});

// Web has no password to ask for: its login comes from opening the app from strabospot.org
it('signs out on web when the login is refused', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const {home, user} = await requestRefused();
  expect(home.isSessionExpiredModalVisible).toBe(false);
  expect(user.isAuthenticated).toBe(false);
});
