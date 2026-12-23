import React from 'react';
import {TextInput} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import homeReducer from './home.slice';
import {selectHasUnsavedEdits} from './useUnsavedEdit';
import connectionsReducer from '../connections/connections.slice';
import DailyNotesModal from '../daily-notes/DailyNotesModal';
import ImagePropertiesModal from '../images/ImagePropertiesModal';
import mainMenuPanelReducer from '../main-menu-panel/mainMenuPanel.slice';
import CustomMapDetails from '../maps/custom-maps/CustomMapDetails';
import mapReducer, {selectedCustomMapToEdit} from '../maps/maps.slice';
import offlineMapReducer from '../maps/offline-maps/offlineMaps.slice';
import DatasetDetail from '../project/datasets/DatasetDetail';
import NamingConventions from '../project/NamingConventions';
import ProjectDescription from '../project/ProjectDescription';
import projectReducer from '../project/projects.slice';
import SampleModal from '../samples/SampleModal';
import AddImageOverlayModal from '../sed/AddImageOverlayModal';
import SketchModal from '../sketch/SketchModal';
import spotReducer from '../spots/spots.slice';
import TagDetailModal from '../tags/detail/TagDetailModal';
import userReducer from '../user/userProfile.slice';

jest.mock('react-native-toast-notifications', () => ({useToast: () => ({show: jest.fn()})}));
jest.mock('../../services/files/useDownload', () => () => ({}));
jest.mock('../../shared/ui/modals/ModalWrapper', () => props => props.children);
jest.mock('../main-menu-panel/side-panel/SidePanelHeader', () => () => null);
jest.mock('../maps/custom-maps/useCustomMap', () => () => ({}));
jest.mock('../maps/view/useMapLocation', () => () => ({}));
jest.mock('../project/datasets/useDatasetNeededImagesCount', () => () => [0, jest.fn(), 0]);
jest.mock('../project/datasets/useDeleteDataset', () => () => ({}));
jest.mock('../project/useProject', () => () => ({isReadOnlyDataset: () => false, isTargetDataset: () => false}));
jest.mock('../qaqc/RunQAQC', () => () => null);
jest.mock('../samples/SampleModalGeologicUnits', () => () => null);
jest.mock('../samples/SampleModalImages', () => () => null);
jest.mock('../samples/useSamples', () => () => ({}));
jest.mock('../sketch/Sketch', () => () => null);
jest.mock('../spots/useSpots', () => () => ({}));
jest.mock('../tags/color/TagColor', () => () => null);
jest.mock('../tags/useTags', () => () => ({}));

const dataset = {id: 12, name: 'Bedding', spotIds: []};
const customMap = {id: 'my-map', source: 'strabospot_mymaps', title: 'Geology'};

let renderer;

const open = (element) => {
  const store = configureStore({
    preloadedState: {
      project: {
        ...projectReducer(undefined, {type: 'init'}),
        datasets: {12: dataset},
        project: {description: {project_name: 'North'}, id: 1, preferences: {}},
      },
    },
    reducer: combineReducers({connections: connectionsReducer, home: homeReducer, mainMenu: mainMenuPanelReducer,
      map: mapReducer, offlineMap: offlineMapReducer, project: projectReducer, spot: spotReducer, user: userReducer}),
  });
  store.dispatch(selectedCustomMapToEdit(customMap));
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Provider store={store}>{element}</Provider>);
  });
  return () => selectHasUnsavedEdits(store.getState());
};

// Types into the field showing the value given, or the first that can be typed in
const type = async (text, value) => {
  const input = renderer.root.findAllByType(TextInput).find(({props}) => props.onChangeText && props.editable !== false
    && (value === undefined || props.value === value));
  await ReactTestRenderer.act(async () => input.props.onChangeText(text));
};

const close = () => ReactTestRenderer.act(async () => renderer.unmount());

describe.each([
  ['a tag', <TagDetailModal key={'tag'} tag={{id: 't1', name: 'Unit', type: 'concept'}}/>, 'Unit'],
  ['a daily note', <DailyNotesModal dailyNote={{date: '2026-12-22T15:00:00.000Z', notes: 'Clear'}} key={'note'}/>, 'Clear'],
  ['a dataset', <DatasetDetail dataset={dataset} key={'dataset'}/>, 'Bedding'],
  ['a custom map', <CustomMapDetails key={'map'}/>, 'Geology'],
  ['an image\'s properties', <ImagePropertiesModal image={{id: 1, title: 'Outcrop'}} key={'image'}/>, 'Outcrop'],
  ['an image overlay', <AddImageOverlayModal image={{id: 1, image_opacity: 1, z_index: '7'}} key={'overlay'}/>, '7', '8'],
  ['a new sample', <SampleModal key={'sample'}/>, '01'],
])('%s', (name, element, value, changedValue = 'Changed') => {
  it('holds syncs only while it is changed', async () => {
    const getHasUnsavedEdits = open(element);
    expect(getHasUnsavedEdits()).toBe(false);
    await type(changedValue, value);
    expect(getHasUnsavedEdits()).toBe(true);
    await type(value, changedValue);
    expect(getHasUnsavedEdits()).toBe(false);
    await type(changedValue, value);
    await close();
    expect(getHasUnsavedEdits()).toBe(false);
  });
});

it('holds syncs while a sketch is open', async () => {
  const getHasUnsavedEdits = open(<SketchModal/>);
  expect(getHasUnsavedEdits()).toBe(true);
  await close();
  expect(getHasUnsavedEdits()).toBe(false);
});

// Saved after a pause in the typing
it('holds syncs for the project description until it is saved', async () => {
  jest.useFakeTimers();
  const getHasUnsavedEdits = open(<ProjectDescription/>);
  expect(getHasUnsavedEdits()).toBe(false);
  await type('South', 'North');
  expect(getHasUnsavedEdits()).toBe(true);
  await ReactTestRenderer.act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(getHasUnsavedEdits()).toBe(false);
  await close();
  jest.useRealTimers();
});

// Trimmed, what is saved is what was there before, so the form still differs from it
it('holds no sync once a space typed after the project name is saved without it', async () => {
  jest.useFakeTimers();
  const getHasUnsavedEdits = open(<ProjectDescription/>);
  await type('North ', 'North');
  expect(getHasUnsavedEdits()).toBe(true);
  await ReactTestRenderer.act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(getHasUnsavedEdits()).toBe(false);
  await type('North A', 'North ');
  expect(getHasUnsavedEdits()).toBe(true);
  await close();
  jest.useRealTimers();
});

it('holds no sync for a preference, as it is saved as it is typed', async () => {
  const getHasUnsavedEdits = open(<NamingConventions/>);
  expect(getHasUnsavedEdits()).toBe(false);
  await type('AB');
  expect(getHasUnsavedEdits()).toBe(false);
  await type('AB ', 'AB');
  expect(getHasUnsavedEdits()).toBe(false);
  await close();
});
