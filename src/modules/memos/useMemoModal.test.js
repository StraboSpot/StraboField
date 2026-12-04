import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useMemoModal from './useMemoModal';
import homeReducer from '../home/home.slice';
import mainMenuReducer from '../main-menu-panel/mainMenuPanel.slice';
import projectReducer from '../project/projects.slice';
import userReducer from '../user/userProfile.slice';

// Whether closing asks about unsaved changes is all that matters here, not the native dialog
jest.mock('../../shared/ui/alert', () => jest.fn());
const mockAlert = require('../../shared/ui/alert');

beforeEach(() => mockAlert.mockClear());

const COLLABORATOR_ID = 7;
const ownersMemo = {id: 'memo-a', modified_timestamp: 1, straboUserId: 3, subject: 'Owner\'s memo'};
const otherMemo = {id: 'memo-b', modified_timestamp: 1, straboUserId: 3, subject: 'Another memo'};

// The hook's functions are exercised through a probe holding a real store - what matters is the state they leave
// behind. The probe is rendered first and acted on afterwards, or it is never rendered.
const renderMemoModalApi = (openMemo) => {
  const store = configureStore({
    preloadedState: {
      home: {...homeReducer(undefined, {type: 'init'}), modalValues: openMemo},
      project: {...projectReducer(undefined, {type: 'init'}), project: {reports: [ownersMemo, otherMemo]}},
      user: {...userReducer(undefined, {type: 'init'}), name: 'Collaborator', straboUserId: COLLABORATOR_ID},
    },
    reducer: {home: homeReducer, mainMenu: mainMenuReducer, project: projectReducer, user: userReducer},
  });
  let memoModalApi;
  const Probe = () => {
    memoModalApi = useMemoModal({openSpotInNotebook: jest.fn()});
    return null;
  };
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(
      <Provider store={store}>
        <Probe/>
      </Provider>,
    );
  });
  return {getMemoModalApi: () => memoModalApi, store: store};
};

describe('handleSaveComment', () => {
  // Any collaborator may comment, so a comment on someone else's memo, which opens to read, still saves
  it('saves a comment on a saved memo to the project at once, signed by its author', () => {
    const {getMemoModalApi, store} = renderMemoModalApi(ownersMemo);
    ReactTestRenderer.act(() => getMemoModalApi().handleSaveComment('Looks like a fault'));
    const [savedMemo, untouchedMemo] = store.getState().project.project.reports;
    expect(savedMemo.comments).toEqual([expect.objectContaining(
      {name: 'Collaborator', straboUserId: COLLABORATOR_ID, text: 'Looks like a fault'})]);
    expect(typeof savedMemo.comments[0].id).toBe('string');  // An app-owned id, so a UUID
    expect(savedMemo.modified_timestamp).toBeGreaterThan(ownersMemo.modified_timestamp);
    expect(savedMemo.subject).toBe(ownersMemo.subject);
    expect(untouchedMemo).toBe(otherMemo);
    expect(getMemoModalApi().comments).toEqual(savedMemo.comments);
  });

  it('adds each comment after the ones already on the memo', () => {
    const earlierComment = {created_timestamp: 1, id: 'comment-1', name: 'Owner', straboUserId: 3, text: 'First'};
    const {getMemoModalApi, store} = renderMemoModalApi({...ownersMemo, comments: [earlierComment]});
    ReactTestRenderer.act(() => getMemoModalApi().handleSaveComment('Second'));
    ReactTestRenderer.act(() => getMemoModalApi().handleSaveComment('Third'));
    const savedComments = store.getState().project.project.reports[0].comments;
    expect(savedComments.map(comment => comment.text)).toEqual(['First', 'Second', 'Third']);
  });

  // A memo not saved yet isn't in the project, so its comments wait to be saved with it
  it('holds a comment on a new memo in the modal rather than saving it', () => {
    const {getMemoModalApi, store} = renderMemoModalApi({});
    ReactTestRenderer.act(() => getMemoModalApi().handleSaveComment('Before the memo is saved'));
    expect(getMemoModalApi().comments.map(comment => comment.text)).toEqual(['Before the memo is saved']);
    expect(store.getState().project.project.reports).toEqual([ownersMemo, otherMemo]);
  });
});

describe('confirmCloseModal', () => {
  const getAlertTitles = () => mockAlert.mock.calls.map(([title]) => title);

  // The comment is all there is to lose, so closing asks rather than dropping it
  it('asks before closing a new memo holding only a comment', () => {
    const {getMemoModalApi} = renderMemoModalApi({});
    ReactTestRenderer.act(() => getMemoModalApi().handleSaveComment('Before the memo is saved'));
    expect(getMemoModalApi().hasUnsavedChanges).toBe(true);
    ReactTestRenderer.act(() => getMemoModalApi().confirmCloseModal());
    expect(getAlertTitles()).toEqual(['Unsaved Changes']);
  });

  // A saved memo's comment went into the project when it was added, so there is nothing left to save
  it('closes a saved memo without asking after a comment', () => {
    const {getMemoModalApi} = renderMemoModalApi(ownersMemo);
    ReactTestRenderer.act(() => getMemoModalApi().handleSaveComment('Looks like a fault'));
    expect(getMemoModalApi().hasUnsavedChanges).toBe(false);
    ReactTestRenderer.act(() => getMemoModalApi().confirmCloseModal());
    expect(getAlertTitles()).toEqual([]);
  });
});
