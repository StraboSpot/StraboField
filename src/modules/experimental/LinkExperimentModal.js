import React, {useEffect, useState} from 'react';
import {FlatList, Pressable, Text, View} from 'react-native';

import {Icon, ListItem} from '@rn-vui/base';
import {useSelector} from 'react-redux';

import useServerRequests from '../../services/network/useServerRequests';
import commonStyles from '../../shared/common.styles';
import {PRIMARY_ACCENT_COLOR} from '../../shared/styles.constants';
import FlatListItemSeparator from '../../shared/ui/FlatListItemSeparator';
import ListEmptyText from '../../shared/ui/ListEmptyText';
import Loading from '../../shared/ui/Loading';
import ModalWrapper from '../../shared/ui/modals/ModalWrapper';
import ConnectionRequiredMessage from '../../shared/ui/text/ConnectionRequiredMessage';
import sampleStyles from '../samples/samples.styles';

// Picks one of the user's StraboExperimental experiments: one of their projects (expdb/myProjects), then one of that
// project's experiments (expdb/project/<pkey>). Experiments already linked to the sample can't be picked again.
const LinkExperimentModal = ({closeModal, isVisible, linkedExperimentIds, onExperimentPicked}) => {
  /* Data Hooks */

  const {isConnected, isInternetReachable} = useSelector(state => state.connections.isOnline);
  const {getExperimentalProject, getMyExperimentalProjects} = useServerRequests();

  /* Local State */

  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);

  /* Derived Variables */

  const isOnline = isConnected && isInternetReachable;

  /* Side Effects */

  useEffect(() => {
    if (isVisible && isOnline) {
      setSelectedProject(null);
      load(async () => setProjects((await getMyExperimentalProjects())?.projects || []));
    }
  }, [isVisible, isOnline]);

  /* Event Handlers */

  const onProjectPressed = project => load(async () => setSelectedProject(await getExperimentalProject(project.pkey)));

  /* Logic Helpers */

  const load = async (request) => {
    try {
      setErrorMessage('');
      setIsLoading(true);
      await request();
    }
    catch (err) {
      console.error('Error getting StraboExperimental projects', err);
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
    finally {
      setIsLoading(false);
    }
  };

  /* Render Functions */

  const renderContent = () => {
    if (!isOnline) return <ConnectionRequiredMessage actionText={'link an experiment'} isInternetRequired/>;
    if (isLoading) return <Loading isLoading style={{position: 'relative', flex: 1}}/>;
    return (
      <>
        {selectedProject && (
          <Pressable onPress={() => setSelectedProject(null)} style={{padding: 10}}>
            <Text style={[commonStyles.listItemTitle, {color: PRIMARY_ACCENT_COLOR}]}>
              {'< All Projects'}
            </Text>
          </Pressable>
        )}
        {errorMessage ? <Text style={commonStyles.importantText}>{errorMessage}</Text> : null}
        <View style={sampleStyles.linkSampleHeader}>
          <Text style={[sampleStyles.linkSampleHeaderText, sampleStyles.linkSampleName]}>
            {selectedProject ? `Experiments in ${selectedProject.name}` : 'Project'}
          </Text>
          <Text style={sampleStyles.linkSampleHeaderText}>{selectedProject ? 'Sample' : 'Experiments'}</Text>
        </View>
        <FlatList
          ItemSeparatorComponent={FlatListItemSeparator}
          ListEmptyComponent={errorMessage ? null
            : <ListEmptyText text={selectedProject ? 'No experiments in this project' : 'No projects found'}/>}
          data={selectedProject ? selectedProject.experiments || [] : projects}
          keyExtractor={item => String(item.pkey)}
          renderItem={selectedProject ? renderExperimentItem : renderProjectItem}
        />
      </>
    );
  };

  const renderExperimentItem = ({item}) => {
    const isLinked = linkedExperimentIds.includes(item.pkey);
    return (
      <ListItem
        containerStyle={commonStyles.listItem}
        disabled={isLinked}
        onPress={() => onExperimentPicked(item, selectedProject)}
      >
        <ListItem.Content style={sampleStyles.linkSampleRow}>
          <Text numberOfLines={1} style={[commonStyles.listItemTitle, sampleStyles.linkSampleName]}>
            {item.experiment_id || `Experiment ${item.pkey}`}{isLinked ? ' (linked)' : ''}
          </Text>
          <Text style={sampleStyles.linkSampleDate}>{item.sample_name || ''}</Text>
        </ListItem.Content>
      </ListItem>
    );
  };

  const renderProjectItem = ({item}) => (
    <ListItem containerStyle={commonStyles.listItem} onPress={() => onProjectPressed(item)}>
      <ListItem.Content style={sampleStyles.linkSampleRow}>
        <Text numberOfLines={1} style={[commonStyles.listItemTitle, sampleStyles.linkSampleName]}>
          {item.name || 'Unnamed Project'}
        </Text>
        <Text style={sampleStyles.linkSampleDate}>{item.experiment_count ?? ''}</Text>
      </ListItem.Content>
      <Icon color={PRIMARY_ACCENT_COLOR} name={'chevron-forward'} size={20} type={'ionicon'}/>
    </ListItem>
  );

  /* View */

  return (
    <ModalWrapper
      closeModal={closeModal}
      headerTitle={'Link Experiment'}
      isChildrenFilled
      isVisible={isVisible}
      onBackdropPress={closeModal}
      overlayStyleOverride={{maxHeight: '80%'}}
      showActionButton={false}
      showCancelButton={false}
      showCloseButton
    >
      <View style={{flex: 1}}>
        {renderContent()}
      </View>
    </ModalWrapper>
  );
};

export default LinkExperimentModal;
