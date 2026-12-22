import React, {useEffect, useState} from 'react';
import {Text} from 'react-native';

import {useSelector} from 'react-redux';

import MicroProjectPDFOverlay from './MicroProjectPDFOverlay';
import useMicro from './useMicro';
import useDevice from '../../services/device/useDevice';
import useServerRequests from '../../services/network/useServerRequests';
import {PRIMARY_ACCENT_COLOR} from '../../shared/styles.constants';
import alert from '../../shared/ui/alert';
import OutlineButton from '../../shared/ui/buttons/OutlineButton';
import sampleStyles from '../samples/samples.styles';

// Opens a StraboMicro project's PDF. It is downloaded when the sample is linked, and again here if that didn't happen
// or the project has changed on the server since. Offline, only a saved copy can be opened.
const MicroProjectPDFLink = ({projectId}) => {
  /* Data Hooks */

  const {isConnected, isInternetReachable} = useSelector(state => state.connections.isOnline);
  const {doesMicroProjectPDFExist, getMicroProjectName} = useDevice();
  const {getMyMicroProjects} = useServerRequests();
  const {downloadMicroProjectIfMissingOrOutdated} = useMicro();

  /* Local State */

  const [doc, setDoc] = useState({});
  const [hasSavedCopy, setHasSavedCopy] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [projectName, setProjectName] = useState('');

  /* Derived Variables */

  const isDisabled = !hasSavedCopy && !(isConnected && isInternetReachable);

  /* Side Effects */

  useEffect(() => {
    let isCurrent = true;
    doesMicroProjectPDFExist(projectId)
      .then(exists => isCurrent && setHasSavedCopy(exists))
      .catch(() => isCurrent && setHasSavedCopy(false));
    return () => {
      isCurrent = false;
    };
  }, [projectId, isLoading]);

  // The button is named for the project: from the saved copy, else the user's projects on the server when online.
  // Until a name is found, or if there is none, it reads StraboMicro Project.
  useEffect(() => {
    let isCurrent = true;
    const loadProjectName = async () => {
      const savedName = await doesMicroProjectPDFExist(projectId) ? await getMicroProjectName(projectId) : undefined;
      if (savedName && savedName !== 'Unknown') return savedName;
      if (!(isConnected && isInternetReachable)) return undefined;
      return (await getMyMicroProjects())?.projects?.find(project => String(project.id) === String(projectId))?.name;
    };
    loadProjectName()
      .then(name => isCurrent && setProjectName(name || ''))
      .catch(() => isCurrent && setProjectName(''));
    return () => {
      isCurrent = false;
    };
  }, [projectId, isLoading, isConnected, isInternetReachable]);

  /* Event Handlers */

  const onPress = async () => {
    try {
      setIsLoading(true);
      setDoc(await downloadMicroProjectIfMissingOrOutdated(projectId));
      setIsVisible(true);
    }
    catch (err) {
      console.error('Error getting StraboMicro project PDF', err);
      alert('Uh Oh!', 'The StraboMicro project PDF is not on this device and could not be downloaded. Check your'
        + ' connection and try again.');
    }
    finally {
      setIsLoading(false);
    }
  };

  /* View */

  return (
    <>
      <OutlineButton
        disabled={isDisabled}
        icon={{color: PRIMARY_ACCENT_COLOR, name: 'document-text-outline', size: 20, type: 'ionicon'}}
        // The icon sits beside the title rather than pinned to the left, so a long project name can't run under it
        loading={isLoading}
        onPress={onPress}
        title={`${projectName || 'StraboMicro Project'} PDF`}
        titleStyle={{flexShrink: 1}}
      />
      {isDisabled && <Text style={sampleStyles.offlineNote}>Opening the PDF needs an internet connection</Text>}
      <MicroProjectPDFOverlay doc={doc} setVisible={setIsVisible} visible={isVisible}/>
    </>
  );
};

export default MicroProjectPDFLink;
