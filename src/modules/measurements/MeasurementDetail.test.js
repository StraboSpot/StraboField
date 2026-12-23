import React from 'react';
import {Platform, TextInput} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {ToastProvider} from 'react-native-toast-notifications';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import MeasurementDetail from './MeasurementDetail';
import MeasurementItem from './MeasurementItem';
import AddButton from '../../shared/ui/buttons/AddButton';
import {UNSAVED_CHANGES_CHOICES} from '../../shared/ui/modals/unsavedChanges.constants';
import {COMPASS_TOGGLE_BUTTONS} from '../compass/compass.constants';
import compassReducer from '../compass/compass.slice';
import homeReducer from '../home/home.slice';
import mapReducer from '../maps/maps.slice';
import {LeavePageContext} from '../notebook-panel/LeavePageContext';
import notebookReducer from '../notebook-panel/notebook.slice';
import useLeavePage from '../notebook-panel/useLeavePage';
import {MODAL_KEYS} from '../page/pageKeys.constants';
import projectReducer from '../project/projects.slice';
import spotReducer, {editedOrCreatedSpot, setSelectedAttributes, setSelectedSpot} from '../spots/spots.slice';
import userReducer from '../user/userProfile.slice';

jest.mock('./useMeasurements', () => () => ({
  deleteMeasurements: jest.fn(),
  getMeasurementText: () => '',
}));
jest.mock('./MeasurementItem', () => () => null);
jest.mock('../spots/useSpots', () => () => ({isSpotReadOnly: () => false}));

const {DISCARD, KEEP_EDITING, SAVE} = UNSAVED_CHANGES_CHOICES;

const line = {id: 'line-1', plunge: 10, trend: 20, type: 'linear_orientation'};
const plane = {associated_orientation: [line], dip: 40, id: 'plane-1', strike: 350, type: 'planar_orientation'};
const spot = {
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {id: 1, name: 'Spot 1', orientation_data: [plane]},
  type: 'Feature',
};

// Both of these leave the measurement on screen for another, so they ask about its changes as leaving the page does
describe('leaving a changed measurement for an associated one', () => {
  let gate;
  let renderer;
  let store;

  const choose = choice => ReactTestRenderer.act(async () => gate.leavePromptProps.onChoose(choice));

  const getSavedDip = () => getSavedPlane().dip;

  const getSavedPlane = () => store.getState().spot.spots[1].properties.orientation_data[0];

  const getSelectedId = () => renderer.root.findAllByType(MeasurementItem)[0].props.selectedIds[0];

  // The compass opened for a line, which is what goes with a plane
  const isAddingLine = () => store.getState().home.activeModal === MODAL_KEYS.NOTEBOOK.MEASUREMENTS
    && store.getState().compass.measurementTypes[0] === COMPASS_TOGGLE_BUTTONS.LINEAR;

  const pressAdd = () => ReactTestRenderer.act(async () => {
    renderer.root.findByType(AddButton).props.onPress();
  });

  const press = i => ReactTestRenderer.act(async () => {
    renderer.root.findAllByType(MeasurementItem)[i].props.onPress();
  });

  const pressLine = () => press(1);

  const pressPlane = () => press(0);

  const type = (from, to) => ReactTestRenderer.act(async () => {
    renderer.root.findAllByType(TextInput).find(input => input.props.value === from).props.onChangeText(to);
  });

  const typeDip = dip => type('40', dip);

  beforeEach(async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    store = configureStore({
      reducer: combineReducers({
        compass: compassReducer,
        home: homeReducer,
        map: mapReducer,
        notebook: notebookReducer,
        project: projectReducer,
        spot: spotReducer,
        user: userReducer,
      }),
    });
    store.dispatch(editedOrCreatedSpot(spot));
    store.dispatch(setSelectedSpot(spot));
    store.dispatch(setSelectedAttributes([plane]));
    const Page = () => {
      gate = useLeavePage();
      return <LeavePageContext.Provider value={gate}><MeasurementDetail closeDetailView={jest.fn()}/></LeavePageContext.Provider>;
    };
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <Provider store={store}>
          <ToastProvider><GestureHandlerRootView><Page/></GestureHandlerRootView></ToastProvider>
        </Provider>);
    });
  });

  afterEach(async () => {
    await ReactTestRenderer.act(async () => renderer.unmount());
    jest.restoreAllMocks();
  });

  it('adds one without asking when nothing changed', async () => {
    await pressAdd();
    expect(gate.leavePromptProps.isVisible).toBe(false);
    expect(isAddingLine()).toBe(true);
  });

  it.each([
    [KEEP_EDITING, false, 40],
    [DISCARD, true, 40],
    [SAVE, true, 55],
  ])('asks before adding one (%s)', async (choice, isAdded, savedDip) => {
    await typeDip('55');
    await pressAdd();
    expect(gate.leavePromptProps.isVisible).toBe(true);
    expect(isAddingLine()).toBe(false);
    await choose(choice);
    expect(isAddingLine()).toBe(isAdded);
    expect(getSavedDip()).toBe(savedDip);
  });

  it.each([
    [KEEP_EDITING, 'plane-1', 40],
    [DISCARD, 'line-1', 40],
    [SAVE, 'line-1', 55],
  ])('asks before switching to one (%s)', async (choice, selectedId, savedDip) => {
    await typeDip('55');
    await pressLine();
    expect(getSelectedId()).toBe('plane-1');
    await choose(choice);
    expect(getSelectedId()).toBe(selectedId);
    expect(getSavedDip()).toBe(savedDip);
  });

  // The second tap lands before the prompt has covered the button
  it.each([DISCARD, SAVE])('goes ahead after a double tap (%s)', async (choice) => {
    await typeDip('55');
    await ReactTestRenderer.act(async () => {
      const {onPress} = renderer.root.findByType(AddButton).props;
      onPress();
      onPress();
    });
    await choose(choice);
    expect(isAddingLine()).toBe(true);
  });

  it('shows what was saved behind the compass', async () => {
    await typeDip('55');
    await pressAdd();
    await choose(SAVE);
    expect(renderer.root.findAllByType(TextInput).map(input => input.props.value)).toContain('55');
  });

  it('keeps a saved line when the plane it goes with is saved after it', async () => {
    await pressLine();
    await type('10', '15');
    await pressPlane();
    await choose(SAVE);
    expect(getSelectedId()).toBe('plane-1');
    await typeDip('55');
    await pressLine();
    await choose(SAVE);
    expect(getSavedPlane()).toMatchObject({associated_orientation: [{plunge: 15}], dip: 55});
  });
});
