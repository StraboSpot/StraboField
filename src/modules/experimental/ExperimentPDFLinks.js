import React, {useEffect, useState} from 'react';
import {Text, View} from 'react-native';

import {Icon} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import LinkExperimentModal from './LinkExperimentModal';
import useExperimental from './useExperimental';
import {PRIMARY_ACCENT_COLOR, WARNING_COLOR} from '../../shared/styles.constants';
import alert from '../../shared/ui/alert';
import OutlineButton from '../../shared/ui/buttons/OutlineButton';
import MicroProjectPDFOverlay from '../micro/MicroProjectPDFOverlay';
import {LINKED_EXPERIMENTS_KEY} from '../samples/samples.constants';
import sampleStyles from '../samples/samples.styles';
import {editedSpotProperties} from '../spots/spots.slice';

// The StraboExperimental experiments linked to a Sample Spot, each with a button opening its PDF, and a button to link
// another. A linked experiment is kept on the Sample Spot by its pkey, which is all its PDF needs. Its PDF is
// downloaded when it is linked, and again when opened if that didn't happen or the experiment has changed since.
// Offline, only a saved copy can be opened.
const ExperimentPDFLinks = ({isReadOnly, spot}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const {isConnected, isInternetReachable} = useSelector(state => state.connections.isOnline);
  const {
    doesExperimentPDFExist,
    downloadExperimentPDFIfMissingOrOutdated,
    exportExperimentPDF,
    getExperimentLabel,
  } = useExperimental();

  /* Local State */

  const [doc, setDoc] = useState({});
  const [isLinkModalVisible, setIsLinkModalVisible] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [loadingExperimentId, setLoadingExperimentId] = useState(undefined);
  const [savedExperimentIds, setSavedExperimentIds] = useState([]);

  /* Derived Variables */

  const isOnline = isConnected && isInternetReachable;
  const linkedExperiments = spot.properties?.[LINKED_EXPERIMENTS_KEY] || [];

  /* Side Effects */

  useEffect(() => {
    let isCurrent = true;
    Promise.all(linkedExperiments.map(async experiment => await doesExperimentPDFExist(experiment.pkey)
      && experiment.pkey))
      .then(ids => isCurrent && setSavedExperimentIds(ids.filter(Boolean)))
      .catch(() => isCurrent && setSavedExperimentIds([]));
    return () => {
      isCurrent = false;
    };
  }, [spot.properties?.[LINKED_EXPERIMENTS_KEY], loadingExperimentId]);

  /* Event Handlers */

  const onExperimentPicked = async (experiment, project) => {
    setIsLinkModalVisible(false);
    const experimentLink = {
      pkey: experiment.pkey,
      experiment_id: experiment.experiment_id,
      modified_timestamp: experiment.modified_timestamp,
      project_name: project.name,
      project_pkey: project.pkey,
    };
    saveLinkedExperiments([...linkedExperiments, experimentLink]);
    // Get its PDF while online, so it can be opened offline
    try {
      setLoadingExperimentId(experimentLink.pkey);
      await downloadExperimentPDFIfMissingOrOutdated(experimentLink);
    }
    catch (err) {
      console.error('Error downloading StraboExperimental experiment PDF', err);
    }
    finally {
      setLoadingExperimentId(undefined);
    }
  };

  const onPress = async (experimentLink) => {
    try {
      setLoadingExperimentId(experimentLink.pkey);
      setDoc(await downloadExperimentPDFIfMissingOrOutdated(experimentLink));
      setIsVisible(true);
    }
    catch (err) {
      console.error('Error getting StraboExperimental experiment PDF', err);
      alert('Uh Oh!', 'The experiment PDF is not on this device and could not be downloaded. Check your connection'
        + ' and try again.');
    }
    finally {
      setLoadingExperimentId(undefined);
    }
  };

  const onUnlinkPressed = experimentLink => alert('Unlink Experiment?',
    `Unlink ${getExperimentLabel(experimentLink)} from this sample? It stays in StraboExperimental.`,
    [{text: 'Cancel', style: 'cancel'}, {
      text: 'Unlink',
      style: 'destructive',
      onPress: () => saveLinkedExperiments(linkedExperiments.filter(e => e.pkey !== experimentLink.pkey)),
    }]);

  /* Logic Helpers */

  const saveLinkedExperiments = experiments => dispatch(editedSpotProperties(
    {field: LINKED_EXPERIMENTS_KEY, value: experiments, spotId: spot.properties.id}));

  /* Render Functions */

  const renderExperiment = (experimentLink) => {
    const isDisabled = !isOnline && !savedExperimentIds.includes(experimentLink.pkey);
    return (
      <View key={experimentLink.pkey}>
        <View style={{alignItems: 'center', flexDirection: 'row'}}>
          <OutlineButton
            containerStyle={{flex: 1}}
            disabled={isDisabled || (!!loadingExperimentId && loadingExperimentId !== experimentLink.pkey)}
            icon={{color: PRIMARY_ACCENT_COLOR, name: 'document-text-outline', size: 20, type: 'ionicon'}}
            // The icon sits beside the title rather than pinned to the left, so a long experiment name can't run under it
            loading={loadingExperimentId === experimentLink.pkey}
            onPress={() => onPress(experimentLink)}
            title={`${getExperimentLabel(experimentLink)} PDF`}
            titleStyle={{flexShrink: 1}}
          />
          {!isReadOnly && (
            <Icon
              color={WARNING_COLOR}
              containerStyle={{paddingRight: 10}}
              name={'link-off'}
              onPress={() => onUnlinkPressed(experimentLink)}
              size={24}
              type={'material-community'}
            />
          )}
        </View>
        {isDisabled && <Text style={sampleStyles.offlineNote}>Opening the PDF needs an internet connection</Text>}
      </View>
    );
  };

  /* View */

  return (
    <>
      {linkedExperiments.map(renderExperiment)}
      {!isReadOnly && (
        <OutlineButton
          disabled={!isOnline}
          icon={{color: PRIMARY_ACCENT_COLOR, name: 'link-variant', size: 20, type: 'material-community'}}
          iconContainerStyle={{position: 'absolute', left: 15}}
          onPress={() => setIsLinkModalVisible(true)}
          title={'Link Experiment'}
        />
      )}
      {!isReadOnly && !isOnline && (
        <Text style={sampleStyles.offlineNote}>Linking an experiment needs an internet connection</Text>
      )}
      <LinkExperimentModal
        closeModal={() => setIsLinkModalVisible(false)}
        isVisible={isLinkModalVisible}
        linkedExperimentIds={linkedExperiments.map(experiment => experiment.pkey)}
        onExperimentPicked={onExperimentPicked}
      />
      <MicroProjectPDFOverlay
        doc={doc}
        exportPDF={exportExperimentPDF}
        setVisible={setIsVisible}
        visible={isVisible}
      />
    </>
  );
};

export default ExperimentPDFLinks;
