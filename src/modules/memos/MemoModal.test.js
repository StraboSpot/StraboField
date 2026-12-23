import React from 'react';
import {Platform, TextInput} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import MemoModal from './MemoModal';
import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import UnsavedChangesModal from '../../shared/ui/modals/UnsavedChangesModal';
import homeReducer, {setActiveModal, setModalValues} from '../home/home.slice';
import mapReducer from '../maps/maps.slice';
import {PAGE_KEYS} from '../page/pageKeys.constants';
import projectReducer, {updatedProject} from '../project/projects.slice';
import spotReducer from '../spots/spots.slice';
import userReducer from '../user/userProfile.slice';

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({bottom: 0, left: 0, right: 0, top: 0}),
}));
jest.mock('./MemoImages', () => () => null);
jest.mock('./MemoSpots', () => () => null);
jest.mock('./MemoTags', () => () => null);

const memo = {id: 'memo-1', notes: 'Clear', report_privacy: 'private', report_type: 'daily_notes', subject: 'Day 3'};

describe('leaving a memo', () => {
  let renderer;
  let store;

  const choose = choice => ReactTestRenderer.act(async () => getPrompt().onChoose(choice));

  const getPrompt = () => renderer.root.findByType(UnsavedChangesModal).props;

  const getSavedSubject = () => store.getState().project.project.reports[0].subject;

  const isMemoOpen = () => store.getState().home.activeModal === PAGE_KEYS.MEMOS;

  const pressClose = () => ReactTestRenderer.act(async () => {
    renderer.root.findAll(node => node.props.headerTitle === 'Update Memo' && node.props.closeModal)[0]
      .props.closeModal();
  });

  const typeSubject = subject => ReactTestRenderer.act(async () => {
    renderer.root.findAllByType(TextInput).find(input => input.props.value === memo.subject)
      .props.onChangeText(subject);
  });

  beforeEach(async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    store = configureStore({
      reducer: combineReducers({
        home: homeReducer,
        map: mapReducer,
        project: projectReducer,
        spot: spotReducer,
        user: userReducer,
      }),
    });
    store.dispatch(updatedProject({field: 'reports', value: [memo]}));
    store.dispatch(setModalValues(memo));
    store.dispatch(setActiveModal({modal: PAGE_KEYS.MEMOS}));
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(<Provider store={store}><MemoModal/></Provider>);
    });
  });

  afterEach(async () => {
    await ReactTestRenderer.act(async () => renderer.unmount());
    jest.restoreAllMocks();
  });

  it('closes a memo with no changes without asking', async () => {
    await pressClose();
    expect(getPrompt().isVisible).toBe(false);
    expect(isMemoOpen()).toBe(false);
  });

  it('asks about changes and stays open on Keep Editing', async () => {
    await typeSubject('Day 4');
    await pressClose();
    expect(getPrompt().isVisible).toBe(true);
    await choose(UNSAVED_CHANGES_CHOICES.KEEP_EDITING);
    expect(getPrompt().isVisible).toBe(false);
    expect(isMemoOpen()).toBe(true);
    expect(getSavedSubject()).toBe('Day 3');
  });

  it('closes without saving on Discard', async () => {
    await typeSubject('Day 4');
    await pressClose();
    await choose(UNSAVED_CHANGES_CHOICES.DISCARD);
    expect(isMemoOpen()).toBe(false);
    expect(getSavedSubject()).toBe('Day 3');
  });

  it('saves and closes on Save', async () => {
    await typeSubject('Day 4');
    await pressClose();
    await choose(UNSAVED_CHANGES_CHOICES.SAVE);
    expect(isMemoOpen()).toBe(false);
    expect(getSavedSubject()).toBe('Day 4');
  });
});
