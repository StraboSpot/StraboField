import React from 'react';
import {Platform, TextInput} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import CustomMapDetails from './CustomMapDetails';
import {CUSTOM_MAP_SOURCES} from './customMaps.constants';
import ActionButton from '../../../shared/ui/buttons/ActionButton';
import IconButton from '../../../shared/ui/buttons/IconButton';
import {UNSAVED_CHANGES_CHOICES} from '../../../shared/ui/modals/unsavedChanges.constants';
import UnsavedChangesModal from '../../../shared/ui/modals/UnsavedChangesModal';
import connectionsReducer from '../../connections/connections.slice';
import homeReducer, {setIsMainMenuPanelVisible} from '../../home/home.slice';
import MainMenuButton from '../../home/MainMenuButton';
import {canLeave, LeaveMainMenuContext} from '../../main-menu-panel/LeaveMainMenuContext';
import {SIDE_PANEL_VIEWS} from '../../main-menu-panel/mainMenu.constants';
import mainMenuReducer, {setSidePanelVisible} from '../../main-menu-panel/mainMenuPanel.slice';
import SidePanelHeader from '../../main-menu-panel/side-panel/SidePanelHeader';
import projectReducer from '../../project/projects.slice';
import spotReducer from '../../spots/spots.slice';
import mapReducer, {selectedCustomMapToEdit} from '../maps.slice';
import OfflineMapDetails from '../offline-maps/OfflineMapDetails';
import offlineMapReducer, {selectedOfflineMap} from '../offline-maps/offlineMaps.slice';

const mockSaveCustomMap = jest.fn();
const mockUpdateMap = jest.fn();
const closeMainMenuPanel = jest.fn();

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({bottom: 0, left: 0, right: 0, top: 0}),
}));
jest.mock('./useCustomMap', () => () => ({saveCustomMap: mockSaveCustomMap, updateMap: mockUpdateMap}));
jest.mock('../offline-maps/useMapsOffline', () => () => ({}));
jest.mock('../../../services/device/useDevice', () => () => ({readMapTileFiles: async () => []}));

const {DISCARD, KEEP_EDITING, SAVE} = UNSAVED_CHANGES_CHOICES;

const customMap = {id: 'map-1', source: CUSTOM_MAP_SOURCES.STRABO_MY_MAPS, title: 'Quad'};
const offlineMap = {count: 0, customMapSource: CUSTOM_MAP_SOURCES.STRABO_MY_MAPS, id: 'map-1', name: 'Quad'};

describe.each([
  ['custom map', <CustomMapDetails key={'custom'}/>, () => mockUpdateMap.mock.calls[0]?.[0].title],
  ['offline map', <OfflineMapDetails key={'offline'}/>, store => store.getState().offlineMap.offlineMaps['map-1'].name],
])('leaving a changed %s', (name, details, getSavedTitle) => {
  let renderer;
  let store;

  const choose = choice => ReactTestRenderer.act(async () => getPrompt().onChoose(choice));

  const getPrompt = () => renderer.root.findByType(UnsavedChangesModal).props;

  const isOpen = () => store.getState().mainMenu.isSidePanelVisible;

  const pressBack = () => ReactTestRenderer.act(async () => {
    renderer.root.findByType(SidePanelHeader).props.backButton();
  });

  const pressMenuButton = () => ReactTestRenderer.act(async () => {
    renderer.root.findByType(IconButton).props.onPress();
  });

  const typeTitle = title => ReactTestRenderer.act(async () => {
    renderer.root.findAllByType(TextInput).find(input => input.props.value === 'Quad').props.onChangeText(title);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.replaceProperty(Platform, 'OS', 'android');
    store = configureStore({
      preloadedState: {offlineMap: {...offlineMapReducer(undefined, {type: ''}), offlineMaps: {'map-1': offlineMap}}},
      reducer: combineReducers({
        connections: connectionsReducer,
        home: homeReducer,
        mainMenu: mainMenuReducer,
        map: mapReducer,
        offlineMap: offlineMapReducer,
        project: projectReducer,
        spot: spotReducer,
      }),
    });
    store.dispatch(selectedCustomMapToEdit(customMap));
    store.dispatch(selectedOfflineMap('map-1'));
    store.dispatch(setSidePanelVisible({bool: true, view: SIDE_PANEL_VIEWS.MANAGE_CUSTOM_MAP}));
    store.dispatch(setIsMainMenuPanelVisible(true));
    await ReactTestRenderer.act(async () => {
      renderer = ReactTestRenderer.create(
        <Provider store={store}>
          <LeaveMainMenuContext.Provider value={{current: canLeave}}>
            <MainMenuButton closeMainMenuPanel={closeMainMenuPanel}/>
            {details}
          </LeaveMainMenuContext.Provider>
        </Provider>);
    });
  });

  afterEach(async () => {
    await ReactTestRenderer.act(async () => renderer.unmount());
    jest.restoreAllMocks();
  });

  it('goes without asking when nothing changed', async () => {
    await pressBack();
    expect(isOpen()).toBe(false);
  });

  it('stays on Keep Editing and goes on Discard', async () => {
    await typeTitle('Quad 2');
    await pressBack();
    expect(getPrompt().isVisible).toBe(true);
    await choose(KEEP_EDITING);
    expect(isOpen()).toBe(true);
    await pressBack();
    await choose(DISCARD);
    expect(isOpen()).toBe(false);
  });

  it('saves on Save', async () => {
    await typeTitle('Quad 2');
    await pressBack();
    await choose(SAVE);
    expect(getSavedTitle(store)).toBe('Quad 2');
  });

  it('closes the main menu without asking when nothing changed', async () => {
    await pressMenuButton();
    expect(closeMainMenuPanel).toHaveBeenCalledTimes(1);
  });

  it('asks before the main menu closes over a change', async () => {
    await typeTitle('Quad 2');
    await pressMenuButton();
    expect(getPrompt().isVisible).toBe(true);
    await choose(KEEP_EDITING);
    expect(closeMainMenuPanel).not.toHaveBeenCalled();
    await pressMenuButton();
    await choose(DISCARD);
    expect(closeMainMenuPanel).toHaveBeenCalledTimes(1);
  });

  it('holds Save and says why without a name', async () => {
    await typeTitle('');
    await pressBack();
    expect(getPrompt().isSaveDisabled).toBe(true);
    expect(getPrompt().message).toMatch(/To save, first fix:\n(Custom Map Title|Name): Required$/);
  });

  // A new id is checked with the server, which can turn it down
  if (name === 'custom map') {
    it('keeps what was typed when the save fails, and closes once it goes through', async () => {
      const pressOK = () => ReactTestRenderer.act(async () => {
        renderer.root.findAll(node => node.props.actionTitle === 'OK')[0].props.onActionPressed();
      });
      const pressSave = () => ReactTestRenderer.act(async () => renderer.root.findByType(ActionButton).props.onPress());
      await ReactTestRenderer.act(async () => {
        renderer.root.findAllByType(TextInput).find(input => input.props.value === 'map-1').props.onChangeText('map-2');
      });
      mockSaveCustomMap.mockRejectedValueOnce('map-2 is not a valid ID');
      await pressSave();
      await pressOK();
      expect(isOpen()).toBe(true);
      expect(renderer.root.findAllByType(TextInput).map(input => input.props.value)).toContain('map-2');
      await pressSave();
      await pressOK();
      expect(isOpen()).toBe(false);
    });
  }
});
