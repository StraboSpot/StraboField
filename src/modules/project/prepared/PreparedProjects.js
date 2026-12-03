import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Text, View} from 'react-native';

import {Icon, ListItem} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import {
  describePackage,
  getPackageFolderName,
  getPreparedProjectName,
  getPreparedProjectStatus,
  getReadyPreparedProjects,
  hasNewerPackage,
  isPreparedProjectInstalled,
} from './preparedProjects.helpers';
import usePreparedProjects from './usePreparedProjects';
import useDevice from '../../../services/device/useDevice';
import useDownload from '../../../services/files/useDownload';
import commonStyles from '../../../shared/common.styles';
import {PRIMARY_ACCENT_COLOR} from '../../../shared/styles.constants';
import alert from '../../../shared/ui/alert';
import OutlineButton from '../../../shared/ui/buttons/OutlineButton';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import SectionDivider from '../../../shared/ui/SectionDivider';
import Spacer from '../../../shared/ui/Spacer';
import {store} from '../../../store/ConfigureStore';
import useIsConnectionAvailable from '../../connections/useConnectionStatus';

// 'field_camp' -> 'Field Camp'. The kind is only shown: every kind installs the same way.
const getKindLabel = kind => kind?.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

// Projects prepared for this account on the website, each with a package to install. Shown only in testing mode and
// when there are some, below the ways to load a project in StraboField Projects.
const PreparedProjects = ({closeMainMenuPanel}) => {
  /* Data Hooks */

  const isTestingMode = useSelector(state => state.project.isTestingMode);
  const openProjectId = useSelector(state => state.project.project?.id);
  const preparedProjects = useSelector(state => state.user.prepared_projects);

  const isConnectionAvailable = useIsConnectionAvailable();
  const {doesBackupFileExist} = useDevice();
  const {downloadUserProfile} = useDownload();
  const {installPreparedProject, openSavedPreparedProject} = usePreparedProjects();

  /* Local State */

  const [expandedIds, setExpandedIds] = useState([]);
  // Id of the prepared project being checked for updates
  const [checkingId, setCheckingId] = useState(null);

  // Ids of the prepared projects whose installed package is saved under Projects on Device
  const [savedIds, setSavedIds] = useState([]);

  /* Derived Variables */

  const readyPreparedProjects = getReadyPreparedProjects(preparedProjects);

  /* Side Effects */

  useEffect(() => {
    let isCurrent = true;
    const checkSaved = async () => {
      const installed = readyPreparedProjects.filter(p => p.package.installed_version);
      const saved = await Promise.all(
        installed.map(p => doesBackupFileExist(getPackageFolderName(p, p.package.installed_version))));
      if (isCurrent) setSavedIds(installed.filter((p, i) => saved[i]).map(p => p.id));
    };
    checkSaved().catch(err => console.error('Error checking for saved prepared projects', err));
    return () => {
      isCurrent = false;
    };
  }, [preparedProjects, openProjectId]);

  /* Event Handlers */

  // The list comes with the profile, so downloading that again picks up a package rebuilt on the website
  const onCheckForUpdates = async (preparedProject) => {
    const projectName = getPreparedProjectName(preparedProject);
    setCheckingId(preparedProject.id);
    try {
      await downloadUserProfile();
      const refreshed = getReadyPreparedProjects(store.getState().user.prepared_projects)
        .find(p => p.id === preparedProject.id);
      if (!refreshed) alert(projectName, 'This project is no longer prepared for your account.');
      else if (hasNewerPackage(refreshed) || !isPreparedProjectInstalled(refreshed)) {
        setExpandedIds(ids => (ids.includes(refreshed.id) ? ids : [...ids, refreshed.id]));
        alert('Update Available', hasNewerPackage(refreshed)
          ? `A newer version of ${projectName} is available. Download it below to add it to your project.`
          : `${projectName} is not installed yet. Download it below to install it.`);
      }
      else alert('No Updates', `${projectName} is up to date.`);
    }
    catch (err) {
      console.error('Error checking for prepared project updates', err);
      alert('Could Not Check for Updates', err?.message || String(err));
    }
    finally {
      setCheckingId(null);
    }
  };

  const onToggleExpanded = id => setExpandedIds(ids => (ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id]));

  const onDownload = (preparedProject, options) => {
    closeMainMenuPanel?.();
    installPreparedProject(preparedProject, options);
  };

  const onOpen = (preparedProject) => {
    closeMainMenuPanel?.();
    openSavedPreparedProject(preparedProject);
  };

  /* Render Functions */

  const renderActions = (preparedProject, {isOpen, isSaved}) => {
    const isInstalled = isPreparedProjectInstalled(preparedProject);
    const isNewer = hasNewerPackage(preparedProject);
    return (
      <>
        {!isOpen && isSaved && <OutlineButton
            onPress={() => onOpen(preparedProject)}
            testID={'prepared-project-open-' + preparedProject.id}
            title={'Open'}
          />}
        {!isOpen && isInstalled && !isSaved && !isNewer && (
          <OutlineButton
            disabled={!isConnectionAvailable}
            onPress={() => onDownload(preparedProject, {shouldAskToOpen: true})}
            testID={'prepared-project-download-again-' + preparedProject.id}
            title={'Download Again'}
          />
        )}
        {!isInstalled && (
          <OutlineButton
            disabled={!isConnectionAvailable}
            onPress={() => onDownload(preparedProject)}
            testID={'prepared-project-install-' + preparedProject.id}
            title={'Download and Install'}
          />
        )}
        {/* Added to the open project, or to the newest save of it, keeping the student's data */}
        {isNewer && (
          <OutlineButton
            disabled={!isConnectionAvailable}
            onPress={() => onDownload(preparedProject)}
            testID={'prepared-project-update-' + preparedProject.id}
            title={'Download Newer Version'}
          />
        )}
      </>
    );
  };

  // Collapsed to its name, with a note when there is something to download, so a long list stays easy to scan
  const renderPreparedProject = (preparedProject) => {
    const kindLabel = getKindLabel(preparedProject.kind);
    const state = {
      isOpen: String(openProjectId) === String(preparedProject.project_id),
      isSaved: savedIds.includes(preparedProject.id),
    };
    const headerNote = hasNewerPackage(preparedProject) ? 'Newer version available'
      : !isPreparedProjectInstalled(preparedProject) ? 'Not installed yet' : '';
    return (
      <ListItem.Accordion
        containerStyle={commonStyles.listItem}
        content={
          <>
            <ListItem.Content>
              <ListItem.Title style={commonStyles.listItemTitle}>
                {getPreparedProjectName(preparedProject)}
              </ListItem.Title>
              {headerNote !== '' && (
                <ListItem.Subtitle style={commonStyles.listItemSubtitle}>{headerNote}</ListItem.Subtitle>
              )}
            </ListItem.Content>
            {checkingId === preparedProject.id ? <ActivityIndicator color={PRIMARY_ACCENT_COLOR} style={{padding: 8}}/>
              : (
                <Icon
                  accessibilityLabel={'Check for Updates'}
                  color={PRIMARY_ACCENT_COLOR}
                  containerStyle={{padding: 8}}
                  disabled={!isConnectionAvailable || checkingId !== null}
                  disabledStyle={{backgroundColor: 'transparent', opacity: 0.4}}
                  name={'refresh'}
                  onPress={() => onCheckForUpdates(preparedProject)}
                  size={24}
                  testID={'prepared-project-check-' + preparedProject.id}
                  type={'material'}
                />
              )}
          </>
        }
        isExpanded={expandedIds.includes(preparedProject.id)}
        key={preparedProject.id}
        onPress={() => onToggleExpanded(preparedProject.id)}
        testID={'prepared-project-' + preparedProject.id}
      >
        <View style={{paddingBottom: 5, paddingHorizontal: 15}}>
          <Text style={overlayStyles.statusMessageText}>
            {[kindLabel, describePackage(preparedProject)].filter(Boolean).join(' · ')}
          </Text>
          <Text style={overlayStyles.statusMessageText} testID={'prepared-project-status-' + preparedProject.id}>
            {getPreparedProjectStatus(preparedProject, state)}
          </Text>
          {renderActions(preparedProject, state)}
        </View>
      </ListItem.Accordion>
    );
  };

  /* View */

  if (!isTestingMode || readyPreparedProjects.length === 0) return null;

  return (
    <>
      <Spacer/>
      <SectionDivider dividerText={'Prepared Projects'}/>
      {readyPreparedProjects.map(renderPreparedProject)}
    </>
  );
};

export default PreparedProjects;
