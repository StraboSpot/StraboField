import React from 'react';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import useSampleModal from './useSampleModal';
import homeReducer, {setActiveModal} from '../home/home.slice';
import {selectHasUnsavedEdits} from '../home/useUnsavedEdit';
import mapReducer from '../maps/maps.slice';
import {MODAL_KEYS} from '../page/pageKeys.constants';
import projectReducer from '../project/projects.slice';
import spotReducer, {editedOrCreatedSpot, setSelectedSpot} from '../spots/spots.slice';
import userReducer from '../user/userProfile.slice';

jest.mock('react-native-toast-notifications', () => ({useToast: () => ({show: jest.fn()})}));
jest.mock('../maps/view/useMapLocation', () => () => ({setPointAtCurrentLocation: jest.fn()}));
jest.mock('../spots/useSpots', () => () => ({checkSampleName: jest.fn(), getNewSpotName: () => 'Spot 1'}));
jest.mock('../tags/useTags', () => () => ({addSpotToTags: jest.fn()}));
jest.mock('./useSamples', () => () => ({createRichSample: jest.fn()}));

const getSpot = id => ({geometry: {coordinates: [0, 0], type: 'Point'}, properties: {id: id, name: 'Spot ' + id}});

describe('closing a new sample', () => {
  let hookApi;
  let renderer;
  let store;

  const isOpen = modalKey => store.getState().home.activeModal === modalKey;

  const openSample = (modalKey) => {
    store = configureStore({
      reducer: combineReducers({
        home: homeReducer,
        map: mapReducer,
        project: projectReducer,
        spot: spotReducer,
        user: userReducer,
      }),
    });
    store.dispatch(editedOrCreatedSpot(getSpot(1)));
    store.dispatch(setSelectedSpot(getSpot(1)));
    store.dispatch(setActiveModal({modal: modalKey}));
    const Probe = () => {
      hookApi = useSampleModal({openSpotInNotebook: jest.fn(), zoomToCurrentLocation: jest.fn()});
      return null;
    };
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(<Provider store={store}><Probe/></Provider>);
    });
    hookApi.formRef.current = {dirty: false, errors: {}, values: {}};
  };

  afterEach(() => ReactTestRenderer.act(() => renderer.unmount()));

  it.each([MODAL_KEYS.SHORTCUTS.SAMPLE, MODAL_KEYS.NOTEBOOK.SAMPLES])('asks about changes (%s)', async (modalKey) => {
    openSample(modalKey);
    hookApi.formRef.current.dirty = true;
    await ReactTestRenderer.act(async () => {
      hookApi.confirmClose();
    });
    expect(hookApi.promptProps.isVisible).toBe(true);
    expect(isOpen(modalKey)).toBe(true);
  });

  it('asks, and holds syncs, when only a geologic unit was checked', async () => {
    openSample(MODAL_KEYS.NOTEBOOK.SAMPLES);
    expect(selectHasUnsavedEdits(store.getState())).toBe(false);
    ReactTestRenderer.act(() => hookApi.handleTagChecked('unit-1'));
    expect(selectHasUnsavedEdits(store.getState())).toBe(true);
    await ReactTestRenderer.act(async () => {
      hookApi.confirmClose();
    });
    expect(hookApi.promptProps.isVisible).toBe(true);
  });

  it('closes without asking when nothing changed', async () => {
    openSample(MODAL_KEYS.SHORTCUTS.SAMPLE);
    await ReactTestRenderer.act(async () => {
      hookApi.confirmClose();
    });
    expect(hookApi.promptProps.isVisible).toBe(false);
    expect(isOpen(null)).toBe(true);
  });

  // As saving from the shortcut does, with the form still holding what is being saved
  it('does not ask when the shortcut\'s save selects the Spot it made', async () => {
    openSample(MODAL_KEYS.SHORTCUTS.SAMPLE);
    hookApi.formRef.current.dirty = true;
    await ReactTestRenderer.act(async () => {
      store.dispatch(setSelectedSpot(getSpot(2)));
    });
    expect(hookApi.promptProps.isVisible).toBe(false);
    expect(isOpen(null)).toBe(true);
  });
});
