import React, {useState} from 'react';
import {FlatList, Text} from 'react-native';

import {useNavigation} from '@react-navigation/native';
import {ListItem} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import RockdModal from '../../../services/data-intergration/macrostrat/RockdModal';
import commonStyles from '../../../shared/common.styles';
import {isEmpty} from '../../../shared/helpers';
import {SMALL_SCREEN} from '../../../shared/styles.constants';
import FlatListItemSeparator from '../../../shared/ui/FlatListItemSeparator';
import ModalWrapper from '../../../shared/ui/modals/ModalWrapper';
import WarningModal from '../../../shared/ui/modals/WarningModal';
import {setLoadingStatus} from '../../home/home.slice';
import useStratSection from '../../maps/strat-section/useStratSection';
import {PAGE_KEYS} from '../../page/pageKeys.constants';
import {messages} from '../../page/ui/Messages';
import {
  getLegacySamples,
  getRichSamples,
  getSamplesDeletedWithSpotMessage,
  getSampleTitle,
} from '../../samples/samples.helpers';
import useSamples from '../../samples/useSamples';
import {isOnGeoMap} from '../../spots/spots.helpers';
import useSpots from '../../spots/useSpots';
import {setNotebookPageVisible} from '../notebook.slice';
import notebookStyles from '../notebook.styles';

const NotebookMenu = ({
                        closeNotebookMenu,
                        closeNotebookPanel,
                        isNotebookMenuVisible,
                        isReadOnly,
                        isSample,
                        selectedSample,
                        zoomToSpots,
                      }) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const isTestingMode = useSelector(state => state.project.isTestingMode);
  const spot = useSelector(state => state.spot.selectedSpot);
  const spots = useSelector(state => state.spot.spots);
  const targetDatasetId = useSelector(state => state.project.targetDatasetId);

  const navigation = useNavigation();
  const {deleteLegacySample, deleteRichSample} = useSamples();
  const {checkIsSafeDelete, copySpot, deleteSpot, isSpotOnReadOnlyMap, isStratInterval} = useSpots();
  const {deleteInterval} = useStratSection();

  /* Local State */

  const [errorMessage, setErrorMessage] = useState('');
  const [isDeleteSpotModalVisible, setIsDeleteSpotModalVisible] = useState(false);
  const [isRockdModalVisible, setIsRockdModalVisible] = useState(false);

  /* Derived Variables */

  const type = isSample ? 'Sample' : 'Spot';
  const actions = [
    ...(!isSample && !isEmpty(targetDatasetId) ? [{key: 'copy', title: `Copy this ${type}`}] : []),
    {key: 'zoom', title: `Zoom to this ${type}`},
    {key: 'delete', title: `Delete this ${type}`},
    {key: 'geography', title: 'Show Geography'},
    {key: 'metadata', title: 'Show Metadata'},
    {key: 'nesting', title: 'Show Nesting'},
    ...(!isSample
      ? [{key: 'rockd', title: spot.properties?.rockd_checkin_id ? 'Update Spot in Rockd' : 'Send Spot to Rockd'}]
      : []),
    ...(!SMALL_SCREEN ? [{key: 'close', title: 'Close Notebook'}] : []),
  ];
  // A legacy sample is a record on its Spot rather than a Spot of its own, so Delete takes out only the record
  const legacySample = !spot.properties?.isSample && !isEmpty(selectedSample) ? selectedSample : undefined;

  /* Event Handlers */

  // Unsaved changes on the page on screen were asked about as this menu opened (NotebookHeader)
  const onPress = (key) => {
    if (key === 'copy') {
      copySpot(spot).catch(err => console.error('Error copying Spot!', err));
      dispatch(setNotebookPageVisible(PAGE_KEYS.OVERVIEW));
    }
    else if (key === 'zoom') {
      dispatch(setLoadingStatus({view: 'home', bool: true}));
      if (SMALL_SCREEN) navigation.navigate('HomeScreen', {screen: 'Map'});
      setTimeout(() => {
        zoomToSpots([spot]);
        dispatch(setLoadingStatus({view: 'home', bool: false}));
      }, 500);
    }
    else if (key === 'delete') deleteSelectedSpot();
    else if (key === 'nesting') dispatch(setNotebookPageVisible(PAGE_KEYS.NESTING));
    else if (key === 'geography') dispatch(setNotebookPageVisible(PAGE_KEYS.GEOGRAPHY));
    else if (key === 'metadata') dispatch(setNotebookPageVisible(PAGE_KEYS.METADATA));
    else if (key === 'rockd') {
      closeNotebookMenu();
      setIsRockdModalVisible(true);
    }
    else closeNotebookPanel();
    closeNotebookMenu();
  };

  /* Logic Helpers */

  const continueDeleteSelectedSpot = () => {
    if (errorMessage) {
      setErrorMessage('');
      setIsDeleteSpotModalVisible(false);
    }
    // The Spot stays selected, so nothing else closes the prompt
    else if (legacySample) {
      deleteLegacySample(legacySample);
      setIsDeleteSpotModalVisible(false);
    }
    else if (spot.properties?.isSample) deleteRichSample(spot);
    else if (isStratInterval(spot)) deleteInterval(spot);
    else deleteSpot(spot);
  };

  // checkIsSafeDelete guards deleting the Spot, which a legacy sample's delete leaves in place
  const deleteSelectedSpot = () => {
    const safeDeleteMessage = !legacySample && checkIsSafeDelete(spot);
    if (safeDeleteMessage) setErrorMessage(safeDeleteMessage);
    setIsDeleteSpotModalVisible(true);
  };

  /* Render Functions */

  const renderActionItem = ({item}) => {
    if (isReadOnly && ['delete', 'copy'].includes(item.key)) return;
    // A copy keeps image_basemap/strat_section_id, so it would be a new Spot on a read only map
    else if (item.key === 'copy' && isSpotOnReadOnlyMap(spot)) return;
    // Rockd only accepts points with real coordinates for a check-in
    else if (item.key === 'rockd'
      && (!isTestingMode || spot.geometry?.type !== 'Point' || !isOnGeoMap(spot))) return;
    else {
      return (
        <ListItem
          containerStyle={commonStyles.listItem}
          key={item.key}
          onPress={() => onPress(item.key)}
        >
          <ListItem.Title style={commonStyles.listItemTitle}>{item.title}</ListItem.Title>
        </ListItem>
      );
    }
  };

  const renderDeleteMessage = () => {
    if (errorMessage) return <Text>Unable to delete {type}.{'\n'}{errorMessage}</Text>;
    // With the IGSN warning the sample's own page gives
    if (legacySample) {
      return (
        <Text>
          Are you sure you want to delete Sample: {getSampleTitle(legacySample)}?
          {!!legacySample.isOnMySesar && `\n\n${messages.delete.title}: ${messages.delete.message}`}
        </Text>
      );
    }
    // Its legacy samples go with it, and so do its Sample Spots
    const samplesMessage = getSamplesDeletedWithSpotMessage([...getLegacySamples(spot), ...getRichSamples(spot, spots)]);
    return (
      <Text>
        Are you sure you want to delete {type}: {spot.properties.name}?
        {samplesMessage && `\n${samplesMessage}`}
      </Text>
    );
  };

  /* View */

  return (
    <>
      <ModalWrapper
        closeModal={closeNotebookMenu}
        headerTitle={isSample ? 'Sample Actions' : 'Spot Actions'}
        isVisible={isNotebookMenuVisible}
        onBackdropPress={closeNotebookMenu}
        overlayStyleOverride={notebookStyles.dialogContainer}
        showActionButton={false}
        showCancelButton={false}
        showCloseButton={SMALL_SCREEN}
      >
        <FlatList
          ItemSeparatorComponent={FlatListItemSeparator}
          contentContainerStyle={{alignItems: 'center'}}
          data={actions}
          key={'notebookActions'}
          renderItem={renderActionItem}
        />
      </ModalWrapper>
      <WarningModal
        confirmText={errorMessage ? 'Ok' : 'Delete'}
        isVisible={isDeleteSpotModalVisible}
        onCancelPress={() => setIsDeleteSpotModalVisible(false)}
        onConfirmPress={continueDeleteSelectedSpot}
        showCancelButton={!errorMessage}
        title={isSample ? 'Delete Sample?' : 'Delete Spot?'}
      >
        {renderDeleteMessage()}
      </WarningModal>
      <RockdModal
        closeModal={() => setIsRockdModalVisible(false)}
        isVisible={isRockdModalVisible}
      />
    </>
  );
};

export default NotebookMenu;
