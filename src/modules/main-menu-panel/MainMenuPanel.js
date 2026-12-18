import React, {forwardRef, useEffect, useState} from 'react';
import {KeyboardAvoidingView, Platform, View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import {MAIN_MENU_ITEMS, SIDE_PANEL_VIEWS} from './mainMenu.constants';
import {setMenuSelectionPage} from './mainMenuPanel.slice';
import mainMenuPanelStyles from './mainMenuPanel.styles';
import MainMenuPanelHeader from './MainMenuPanelHeader';
import MainMenuPanelList from './MainMenuPanelList';
import MenuSearch from './MenuSearch';
import DailyNotes from '../daily-notes/DailyNotes';
import About from '../help/about/About';
import Documentation from '../help/documentation/Documentation';
import IssuesAndRequests from '../help/issues-and-requests/IssuesAndRequests';
import ImageGallery from '../images/ImageGallery';
import CustomMapDetails from '../maps/custom-maps/CustomMapDetails';
import ManageCustomMaps from '../maps/custom-maps/ManageCustomMaps';
import ImageBasemaps from '../maps/ImageBasemaps';
import ManageOfflineMaps from '../maps/offline-maps/ManageOfflineMaps';
import OfflineMapDetails from '../maps/offline-maps/OfflineMapDetails';
import StratSections from '../maps/strat-section/StratSections';
import Memos from '../memos/Memos';
import MicroProjects from '../micro/MicroProjects';
import AddingNewSpots from '../preferences/AddingNewSpots';
import AdvancedOptions from '../preferences/AdvancedOptions';
import BackupProject from '../project/backup/BackupProject';
import ExportProject from '../project/backup/ExportProject';
import CustomFeatureTypes from '../project/CustomFeatureTypes';
import Datasets from '../project/datasets/Datasets';
import DeleteProject from '../project/delete/DeleteProject';
import DownloadProject from '../project/load/DownloadProject';
import ImportProjectFromZip from '../project/load/ImportProjectFromZip';
import NewProject from '../project/load/NewProject';
import OpenProject from '../project/load/OpenProject';
import NamingConventions from '../project/NamingConventions';
import ProjectDescription from '../project/ProjectDescription';
import ProjectPrivacy from '../project/ProjectPrivacy';
import StraboFieldProjects from '../project/StraboFieldProjects';
import Samples from '../samples/Samples';
import SpotsList from '../spots/SpotsList';
import AddRemoveTagFeatures from '../tags/AddRemoveTagFeatures';
import AddRemoveTagMemos from '../tags/AddRemoveTagMemos';
import AddRemoveTagSampleSpots from '../tags/AddRemoveTagSampleSpots';
import AddRemoveTagSpots from '../tags/AddRemoveTagSpots';
import TagDetailSidePanel from '../tags/detail/TagDetailSidePanel';
import Tags from '../tags/Tags';
import Templates from '../templates/Templates';
import UserConventions from '../user/UserConventions';
import UserProfile from '../user/UserProfile';

// Pages that render their own header, or none at all
const PAGES_WITH_OWN_HEADER = [
  MAIN_MENU_ITEMS.CUSTOMIZE_AND_PRESET.TEMPLATES,
  MAIN_MENU_ITEMS.MANAGE_PROJECT.DATASETS,
  MAIN_MENU_ITEMS.MAPS.MANAGE_OFFLINE_MAPS,
];

const MainMenuPanel = forwardRef(({
                                    closeMainMenuPanel,
                                    closeNotebookPanel,
                                    navigation,
                                    openNotebookPanel,
                                    openSpotInNotebook,
                                  }, mapComponentRef) => {
  console.log('Rendering MainMenuPanel...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const isSidePanelVisible = useSelector(state => state.mainMenu.isSidePanelVisible);
  const mainMenuPageVisible = useSelector(state => state.mainMenu.mainMenuPageVisible);
  const sidePanelView = useSelector(state => state.mainMenu.sidePanelView);

  /* Local State */

  const [isTagsOverflowMenuVisible, setIsTagsOverflowMenuVisible] = useState(false);
  const [searchState, setSearchState] = useState('');

  /* Derived Variables */

  const isTagsPage = mainMenuPageVisible === MAIN_MENU_ITEMS.PROJECT_DATA.TAGS
    || mainMenuPageVisible === MAIN_MENU_ITEMS.PROJECT_DATA.GEOLOGIC_UNITS;

  /* Side Effects */

  useEffect(() => {
    setSearchState('');
    setIsTagsOverflowMenuVisible(false);
  }, [mainMenuPageVisible]);

  /* Logic Helpers */

  const openDatasetsPage = () => dispatch(setMenuSelectionPage({name: MAIN_MENU_ITEMS.MANAGE_PROJECT.DATASETS}));

  /* Render Functions */

  const renderMainMenuContent = () => {
    return (
      <>
        {!isSidePanelVisible && !PAGES_WITH_OWN_HEADER.includes(mainMenuPageVisible)
          && (
            <MainMenuPanelHeader
              closeMainMenuPanel={closeMainMenuPanel}
              closeNotebookPanel={closeNotebookPanel}
              onOverflowMenuPress={isTagsPage && (() => setIsTagsOverflowMenuVisible(true))}
            />
          )
        }
        {renderMainMenuList()}
      </>
    );
  };

  const renderMainMenuList = () => {
    switch (mainMenuPageVisible) {
      // Manage Project
      case MAIN_MENU_ITEMS.MANAGE_PROJECT.DATASETS:
        return <Datasets/>;
      case MAIN_MENU_ITEMS.MANAGE_PROJECT.BACKUP_AND_SYNC:
        return <BackupProject closeMainMenuPanel={closeMainMenuPanel}/>;
      case MAIN_MENU_ITEMS.MANAGE_PROJECT.DESCRIPTION:
        return <ProjectDescription/>;
      case MAIN_MENU_ITEMS.MANAGE_PROJECT.SETTINGS:
        return <ProjectPrivacy/>;

      // Customize & Preset
      case MAIN_MENU_ITEMS.CUSTOMIZE_AND_PRESET.NAMING_CONVENTIONS:
        return <NamingConventions/>;
      case MAIN_MENU_ITEMS.CUSTOMIZE_AND_PRESET.TEMPLATES:
        return <Templates/>;
      case MAIN_MENU_ITEMS.CUSTOMIZE_AND_PRESET.CUSTOM_FEATURE_TYPES:
        return <CustomFeatureTypes/>;

      //  Project Data
      case MAIN_MENU_ITEMS.PROJECT_DATA.SPOTS:
        return (
          <SpotsList
            onPress={openSpotInNotebook}
            openDatasetsPage={openDatasetsPage}
          />
        );
      case MAIN_MENU_ITEMS.PROJECT_DATA.IMAGES:
        return (
          <ImageGallery
            openDatasetsPage={openDatasetsPage}
            openSpotInNotebook={openSpotInNotebook}
          />
        );
      case MAIN_MENU_ITEMS.PROJECT_DATA.SAMPLES:
        return (
          <Samples
            openDatasetsPage={openDatasetsPage}
            openSpotInNotebook={openSpotInNotebook}
          />
        );
      case MAIN_MENU_ITEMS.PROJECT_DATA.MEMOS:
        return <Memos/>;
      case MAIN_MENU_ITEMS.PROJECT_DATA.TAGS:
        return (
          <Tags
            closeTagsOverflowMenu={() => setIsTagsOverflowMenuVisible(false)}
            isOverflowMenuVisible={isTagsOverflowMenuVisible}
            key={MAIN_MENU_ITEMS.PROJECT_DATA.TAGS}
          />
        );
      case MAIN_MENU_ITEMS.PROJECT_DATA.GEOLOGIC_UNITS:
        return (
          <Tags
            closeTagsOverflowMenu={() => setIsTagsOverflowMenuVisible(false)}
            isGeologicUnits
            isOverflowMenuVisible={isTagsOverflowMenuVisible}
            key={MAIN_MENU_ITEMS.PROJECT_DATA.GEOLOGIC_UNITS}
          />
        );
      case MAIN_MENU_ITEMS.PROJECT_DATA.STRAT_SECTIONS :
        return <StratSections closeManMenuPanel={closeMainMenuPanel} openDatasetsPage={openDatasetsPage}/>;
      case MAIN_MENU_ITEMS.PROJECT_DATA.DAILY_NOTES:
        return <DailyNotes/>;

      // Maps
      case MAIN_MENU_ITEMS.MAPS.CUSTOM:
        return (
          <ManageCustomMaps
            zoomToCustomMap={mapComponentRef?.current?.zoomToCustomMap}
            zoomToOfflineMapTiles={mapComponentRef?.current?.zoomToOfflineMapTiles}
          />
        );
      case MAIN_MENU_ITEMS.MAPS.IMAGE_BASEMAPS :
        return <ImageBasemaps closeManMenuPanel={closeMainMenuPanel} openDatasetsPage={openDatasetsPage}/>;
      case MAIN_MENU_ITEMS.MAPS.MANAGE_OFFLINE_MAPS:
        return (
          <ManageOfflineMaps
            closeMainMenuPanel={closeMainMenuPanel}
            zoomToOfflineMapTiles={mapComponentRef?.current?.zoomToOfflineMapTiles}
          />
        );

      // Account
      case MAIN_MENU_ITEMS.ACCOUNT.PROFILE:
        return <UserProfile/>;
      case MAIN_MENU_ITEMS.ACCOUNT.STRABOFIELD_PROJECTS:
        return <StraboFieldProjects closeMainMenuPanel={closeMainMenuPanel}/>;
      case MAIN_MENU_ITEMS.ACCOUNT.STRABOMICRO_PROJECTS:
        return <MicroProjects/>;
      case MAIN_MENU_ITEMS.ACCOUNT.USER_CONVENTIONS:
        return <UserConventions/>;

      // App Settings
      case MAIN_MENU_ITEMS.APP_SETTINGS.ADDING_NEW_SPOTS:
        return <AddingNewSpots/>;
      case MAIN_MENU_ITEMS.APP_SETTINGS.ADVANCED_OPTIONS:
        return <AdvancedOptions/>;

      // Help
      case MAIN_MENU_ITEMS.HELP.ABOUT:
        return <About/>;
      case MAIN_MENU_ITEMS.HELP.DOCUMENTATION:
        return <Documentation navigation={navigation}/>;
      case MAIN_MENU_ITEMS.HELP.ISSUES:
        return <IssuesAndRequests/>;

      default:
        return (
          <>
            <MenuSearch searchState={searchState} setSearchState={setSearchState}/>
            <MainMenuPanelList searchText={searchState}/>
          </>
        );
    }
  };

  const renderSidePanelContent = () => {
    switch (sidePanelView) {
      case SIDE_PANEL_VIEWS.DELETE_PROJECT:
        return <DeleteProject/>;
      case SIDE_PANEL_VIEWS.DOWNLOAD_PROJECT:
        return <DownloadProject closeMainMenuPanel={closeMainMenuPanel} closeNotebookPanel={closeNotebookPanel}/>;
      case SIDE_PANEL_VIEWS.EXPORT_PROJECT:
        return <ExportProject/>;
      case SIDE_PANEL_VIEWS.IMPORT_PROJECT:
        return <ImportProjectFromZip/>;
      case SIDE_PANEL_VIEWS.MANAGE_CUSTOM_MAP:
        return (
          <CustomMapDetails
            closeMainMenuPanel={closeMainMenuPanel}
            zoomToCustomMap={mapComponentRef?.current?.zoomToCustomMap}
          />
        );
      case SIDE_PANEL_VIEWS.NEW_PROJECT:
        return <NewProject closeNotebookPanel={closeNotebookPanel}/>;
      case SIDE_PANEL_VIEWS.OFFLINE_MAP_DETAILS:
        return <OfflineMapDetails/>;
      case SIDE_PANEL_VIEWS.OPEN_PROJECT:
        return <OpenProject closeMainMenuPanel={closeMainMenuPanel} closeNotebookPanel={closeNotebookPanel}/>;
      case SIDE_PANEL_VIEWS.TAG_ADD_REMOVE_FEATURES:
        return <AddRemoveTagFeatures/>;
      case SIDE_PANEL_VIEWS.TAG_ADD_REMOVE_MEMOS:
        return <AddRemoveTagMemos/>;
      case SIDE_PANEL_VIEWS.TAG_ADD_REMOVE_SAMPLE_SPOTS:
        return <AddRemoveTagSampleSpots openSpotInNotebook={openSpotInNotebook}/>;
      case SIDE_PANEL_VIEWS.TAG_ADD_REMOVE_SPOTS:
        return <AddRemoveTagSpots/>;
      case SIDE_PANEL_VIEWS.TAG_DETAIL:
        return <TagDetailSidePanel openNotebookPanel={openNotebookPanel} openSpotInNotebook={openSpotInNotebook}/>;
    }
  };

  /* View */

  return (
    <View style={mainMenuPanelStyles.container}>
      <KeyboardAvoidingView
        behavior={'padding'}
        enabled={Platform.OS === 'ios'}
        style={{flex: 1}}
      >
        {isSidePanelVisible && sidePanelView ? renderSidePanelContent() : renderMainMenuContent()}
      </KeyboardAvoidingView>
    </View>
  );
});

export default MainMenuPanel;
