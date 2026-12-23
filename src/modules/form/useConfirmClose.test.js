import React from 'react';
import {Platform, TextInput} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import UnsavedChangesModal from '../../shared/ui/modals/UnsavedChangesModal';
import DailyNotesModal from '../daily-notes/DailyNotesModal';
import homeReducer from '../home/home.slice';
import ImagePropertiesModal from '../images/ImagePropertiesModal';
import mapReducer from '../maps/maps.slice';
import projectReducer, {updatedProject} from '../project/projects.slice';
import AddImageOverlayModal from '../sed/AddImageOverlayModal';
import spotReducer from '../spots/spots.slice';
import TagColor from '../tags/color/TagColor';
import TagDetailModal from '../tags/detail/TagDetailModal';
import {TAG_TYPES} from '../tags/tags.constants';
import userReducer from '../user/userProfile.slice';

const mockSaveTag = jest.fn();

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({bottom: 0, left: 0, right: 0, top: 0}),
}));
jest.mock('../tags/useTags', () => () => ({deleteTag: jest.fn(), saveTag: mockSaveTag}));

const {DISCARD, KEEP_EDITING, SAVE} = UNSAVED_CHANGES_CHOICES;

const closeModal = jest.fn();
const saveUpdatedImage = jest.fn();

const dailyNote = {date: '2026-12-01T12:00:00.000Z', notes: 'Clear'};
const image = {id: 1, title: 'Outcrop'};
const overlay = {id: 1, image_opacity: 1, z_index: 7};
const tag = {id: 'tag-1', name: 'Fault', type: TAG_TYPES.CONCEPT};

describe('closing an editor with unsaved changes', () => {
  let renderer;
  let store;

  const choose = choice => ReactTestRenderer.act(async () => getPrompt().onChoose(choice));

  const getPrompt = () => renderer.root.findByType(UnsavedChangesModal).props;

  const open = async (editor) => {
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <Provider store={store}><GestureHandlerRootView>{editor}</GestureHandlerRootView></Provider>);
    });
  };

  // The outermost modal's own close, as its Close button and Android's back run it
  const pressClose = () => ReactTestRenderer.act(async () => {
    const {closeModal: close, onCancelPress} = renderer.root.findAll(node => node.props.headerTitle)[0].props;
    (close || onCancelPress)();
  });

  const type = (from, to) => ReactTestRenderer.act(async () => {
    renderer.root.findAllByType(TextInput).find(input => input.props.value === from).props.onChangeText(to);
  });

  beforeEach(() => {
    jest.clearAllMocks();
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
    store.dispatch(updatedProject({field: 'description', value: {daily_setup: [dailyNote]}}));
  });

  afterEach(async () => {
    await ReactTestRenderer.act(async () => renderer.unmount());
    jest.restoreAllMocks();
  });

  describe.each([
    ['tag', () => <TagDetailModal closeModal={closeModal} tag={tag}/>, 'Fault'],
    ['daily note', () => <DailyNotesModal closeModal={closeModal} dailyNote={dailyNote}/>, 'Clear'],
    ['image properties', () => (
      <ImagePropertiesModal
        closeModal={closeModal}
        image={image}
        isVisible
        saveUpdatedImage={saveUpdatedImage}
        setImageToView={jest.fn()}
      />
    ), 'Outcrop'],
    ['image overlay', () => <AddImageOverlayModal closeModal={closeModal} image={overlay}/>, '7'],
  ])('%s', (name, getEditor, value) => {
    it('closes without asking when nothing changed', async () => {
      await open(getEditor());
      await pressClose();
      expect(getPrompt().isVisible).toBe(false);
      expect(closeModal).toHaveBeenCalledTimes(1);
    });

    it('asks about a change, and closes only once it is let go', async () => {
      await open(getEditor());
      await type(value, '8');
      await pressClose();
      expect(getPrompt().isVisible).toBe(true);
      await choose(KEEP_EDITING);
      expect(closeModal).not.toHaveBeenCalled();
      await pressClose();
      await choose(DISCARD);
      expect(closeModal).toHaveBeenCalledTimes(1);
    });
  });

  it('saves a tag on Save', async () => {
    await open(<TagDetailModal closeModal={closeModal} tag={tag}/>);
    await type('Fault', 'Fold');
    await pressClose();
    await choose(SAVE);
    expect(mockSaveTag).toHaveBeenCalledWith(expect.objectContaining({id: 'tag-1', name: 'Fold'}));
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  it('asks about a tag with only its color changed', async () => {
    await open(<TagDetailModal closeModal={closeModal} tag={tag}/>);
    await ReactTestRenderer.act(async () => renderer.root.findByType(TagColor).props.onTempColorChange('#FF0000'));
    await pressClose();
    expect(getPrompt().isVisible).toBe(true);
  });

  it('holds Save and says why while a field is in error', async () => {
    await open(<TagDetailModal closeModal={closeModal} tag={tag}/>);
    await type('Fault', '');
    await pressClose();
    expect(getPrompt().isSaveDisabled).toBe(true);
    expect(getPrompt().message).toContain('To save, first fix:');
  });

  it('saves a daily note on Save', async () => {
    await open(<DailyNotesModal closeModal={closeModal} dailyNote={dailyNote}/>);
    await type('Clear', 'Rain');
    await pressClose();
    await choose(SAVE);
    expect(store.getState().project.project.description.daily_setup).toEqual([{...dailyNote, notes: 'Rain'}]);
  });
});
