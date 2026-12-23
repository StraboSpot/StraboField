import React, {useImperativeHandle} from 'react';
import {Platform} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import SketchModal from './SketchModal';
import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import UnsavedChangesModal from '../../shared/ui/modals/UnsavedChangesModal';
import homeReducer from '../home/home.slice';
import projectReducer from '../project/projects.slice';
import spotReducer from '../spots/spots.slice';

const mockSave = jest.fn();
const mockUseImperativeHandle = useImperativeHandle;
let mockHasStrokes = false;

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({bottom: 0, left: 0, right: 0, top: 0}),
}));
jest.mock('./Sketch', () => ({ref}) => {
  mockUseImperativeHandle(ref, () => ({hasStrokes: () => mockHasStrokes, save: mockSave}));
  return null;
});

const {DISCARD, KEEP_EDITING, SAVE} = UNSAVED_CHANGES_CHOICES;

describe('closing a sketch', () => {
  const setIsSketchModalVisible = jest.fn();
  let renderer;

  const choose = choice => ReactTestRenderer.act(async () => getPrompt().onChoose(choice));

  const getPrompt = () => renderer.root.findByType(UnsavedChangesModal).props;

  const pressClose = () => ReactTestRenderer.act(async () => {
    renderer.root.findAll(node => node.props.headerTitle === 'Sketch')[0].props.closeModal();
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    const store = configureStore({reducer: combineReducers({home: homeReducer, project: projectReducer, spot: spotReducer})});
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <Provider store={store}><SketchModal setIsSketchModalVisible={setIsSketchModalVisible}/></Provider>);
    });
  });

  afterEach(async () => {
    await ReactTestRenderer.act(async () => renderer.unmount());
    jest.restoreAllMocks();
  });

  it('closes without asking when nothing is drawn', async () => {
    mockHasStrokes = false;
    await pressClose();
    expect(getPrompt().isVisible).toBe(false);
    expect(setIsSketchModalVisible).toHaveBeenCalledWith(false);
  });

  // A save closes the sketch itself once it goes through, so choosing Save doesn't
  it.each([
    [KEEP_EDITING, 0, 0],
    [DISCARD, 0, 1],
    [SAVE, 1, 0],
  ])('asks when something is drawn (%s)', async (choice, saves, closes) => {
    mockHasStrokes = true;
    await pressClose();
    expect(getPrompt().isVisible).toBe(true);
    await choose(choice);
    expect(mockSave).toHaveBeenCalledTimes(saves);
    expect(setIsSketchModalVisible).toHaveBeenCalledTimes(closes);
  });
});
