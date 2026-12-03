import React, {useState} from 'react';
import {Platform, Text, View} from 'react-native';

import {ButtonGroup} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import ConfirmOverwriteModal from './ConfirmOverwriteModal';
import {MAX_SAVES_PER_PROJECT} from '../../../services/files/autoSave.helpers';
import {useAutoSaveNow} from '../../../services/files/useAutoSave';
import useImport from '../../../services/files/useImport';
import commonStyles from '../../../shared/common.styles';
import * as themes from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import {MODAL_TRANSITION_DELAY} from '../../../shared/ui/modals/modal.constants';
import {
  addedStatusMessage,
  clearedStatusMessages,
  openedProjectLoadStatusModal,
  setIsProjectLoadSelectionModalVisible,
  setLoadingStatus,
  setStatusMessageModalTitle,
} from '../../home/home.slice';
import {setSidePanelVisible} from '../../main-menu-panel/mainMenuPanel.slice';
import SidePanelHeader from '../../main-menu-panel/side-panel/SidePanelHeader';
import ProjectList from '../ProjectList';

const source = 'device';
const TABS = ['My Saves', 'Auto Saves'];

// Open project on device in StraboSpot app directory
const OpenProject = ({closeMainMenuPanel, closeNotebookPanel}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isProjectLoadSelectionModalVisible = useSelector(state => state.home.isProjectLoadSelectionModalVisible);

  const {loadProjectFromDevice} = useImport();
  const {autoSaveNow} = useAutoSaveNow();

  /* Local State */

  const [isConfirmOverwriteModalVisible, setIsConfirmOverwriteModalVisible] = useState(false);
  const [projectToOpen, setProjectToOpen] = useState(null);
  const [selectedTabIndex, setSelectedTabIndex] = useState(0);

  /* Logic Helpers */

  const closeConfirmOverwriteModal = () => setIsConfirmOverwriteModalVisible(false);

  const confirmOpenWithoutBackup = () => new Promise((resolve) => {
    alert('Backup Failed',
      'The current project could not be saved to the device. Opening another will replace it, and any changes not'
      + ' yet uploaded will be lost.',
      [
        {onPress: () => resolve(false), style: 'cancel', text: 'Cancel'},
        {onPress: () => resolve(true), style: 'destructive', text: 'Open Anyway'},
      ]);
  });

  const confirmOpenProject = async (project) => {
    setProjectToOpen(project);
    if (isProjectLoadSelectionModalVisible) await openProject(project);
    else setIsConfirmOverwriteModalVisible(true);
  };

  const openProject = async (project) => {
    closeNotebookPanel();
    closeConfirmOverwriteModal();
    if (isProjectLoadSelectionModalVisible) dispatch(setIsProjectLoadSelectionModalVisible(false));
    // A native modal is animating out right now — either the project-load modal (dismissed just above) or the
    // overwrite-confirm modal (closed at the top of this function). On iOS, presenting the status modal in the same
    // beat runs a native present and dismiss at once and trips UIViewControllerHierarchyInconsistency (Sentry
    // STRABOSPOT-2-6JN). Let it finish dismissing first.
    if (Platform.OS === 'ios') await new Promise(resolve => setTimeout(resolve, MODAL_TRANSITION_DELAY));
    // Saved before the status modal opens, so a failure's question never shows over it
    const {hasFailed} = await autoSaveNow({keepFileName: project.fileName.split('/').pop()});
    if (hasFailed && !await confirmOpenWithoutBackup()) return;
    dispatch(openedProjectLoadStatusModal());
    try {
      console.log('Selected Project:', project);
      const res = await loadProjectFromDevice(project.fileName);
      dispatch(setStatusMessageModalTitle(res.project.description.project_name));
      dispatch(setLoadingStatus({view: 'modal', bool: false}));
      dispatch(setSidePanelVisible({bool: false}));
      console.log('Done loading project', res);
      closeMainMenuPanel();
    }
    catch (err) {
      console.error('Error loading Project.', err);
      dispatch(setLoadingStatus({view: 'modal', bool: false}));
      dispatch(clearedStatusMessages());
      dispatch(addedStatusMessage(
        'Error: Project file not found.\nMake sure there is a "data.json" file and it is properly named.'));
    }
  };

  /* View */

  return (
    <>
      <View style={{flex: 1}}>
        {!isProjectLoadSelectionModalVisible && (
          <SidePanelHeader
            backButton={() => dispatch(setSidePanelVisible({bool: false}))}
            headerTitle={'Open Locally Saved Project'}
            title={'My StraboField Projects'}
          />
        )}
        <ButtonGroup
          buttons={TABS}
          containerStyle={{borderRadius: 10, height: 40, margin: 10}}
          onPress={i => setSelectedTabIndex(i)}
          selectedButtonStyle={{backgroundColor: themes.PRIMARY_ACCENT_COLOR}}
          selectedIndex={selectedTabIndex}
          textStyle={{color: themes.PRIMARY_TEXT_COLOR, fontSize: themes.SMALL_TEXT_SIZE}}
        />
        {selectedTabIndex === 1 && (
          <Text style={[commonStyles.standardDescriptionText, {
            paddingBottom: 8,
            paddingHorizontal: 15,
            textAlign: 'center',
          }]}>
            {`The ${MAX_SAVES_PER_PROJECT} most recent auto saves of each project are kept. Older ones are removed`
              + ' automatically.'}
          </Text>
        )}
        <ProjectList
          backupType={selectedTabIndex === 0 ? 'manual' : 'auto'}
          onProjectPress={confirmOpenProject}
          source={source}
        />
      </View>

      {/* Modal */}
      <ConfirmOverwriteModal
        closeModal={closeConfirmOverwriteModal}
        isVisible={isConfirmOverwriteModalVisible}
        loadProject={() => openProject(projectToOpen)}
        project={projectToOpen}
      />
    </>
  );
};

export default OpenProject;
