import React, {useRef, useState} from 'react';
import {Platform, Text, View} from 'react-native';

import {CheckBox} from '@rn-vui/base';
import {useDispatch, useSelector} from 'react-redux';

import BackupStatusModal from './BackupStatusModal';
import SaveAndExportModal from './SaveAndExportModal';
import useDevice from '../../../services/device/useDevice';
import {BLUE, PRIMARY_TEXT_COLOR, SMALL_TEXT_SIZE} from '../../../shared/styles.constants';
import OutlineButton from '../../../shared/ui/buttons/OutlineButton';
import FlatListItemSeparator from '../../../shared/ui/FlatListItemSeparator';
import SectionDivider from '../../../shared/ui/SectionDivider';
import ConnectionRequiredMessage from '../../../shared/ui/text/ConnectionRequiredMessage';
import uiStyles from '../../../shared/ui/ui.styles';
import {setBackupFrequency, setWifiOnlyForImages} from '../../connections/connections.slice';
import FormikWrapper from '../../form/FormikWrapper';
import SelectInputField from '../../form/inputs/SelectInputField';
import {openedMessageModal} from '../../home/home.slice';
import MainMenuPanelListItem from '../../main-menu-panel/MainMenuPanelListItem';
import SyncModal from '../sync/SyncModal';
import useSyncModal from '../sync/useSyncModal';

const BackupProject = () => {
  console.log('Rendering BackupProject...');

  /* Data Hooks */

  const dispatch = useDispatch();
  const activeDatasets = useSelector(state => state.project.activeDatasetsIds);
  const backupFrequency = useSelector(state => state.connections.backupFrequency);
  const isWifiOnlyForImages = useSelector(state => state.connections.isWifiOnlyForImages);

  const {openURL} = useDevice();
  const {
    closeSyncModal,
    isSyncAutoStart,
    isSyncAvailable,
    isSyncModalVisible,
    openSyncModal,
    startSyncFromStatusModal,
  } = useSyncModal();

  /* Local State */

  const preFormRef = useRef(null);

  const [backupAction, setBackupAction] = useState(undefined);
  const [isBackupStatusModalVisible, setIsBackupStatusModalVisible] = useState(false);
  const [isSaveAndExportModalVisible, setIsSaveAndExportModalVisible] = useState(false);

  /* Derived Variables */

  // A sync also brings in what collaborators sent, so it can run more often than a save to the device needs to
  const SAVE_FREQUENCY_OPTIONS = [0, 10, 30, 60];
  const SYNC_FREQUENCY_OPTIONS = [0, 5, 15, 30, 60];
  const toChoices = options => options.map(choice => (
    {label: choice === 0 ? 'Off' : choice + ' minutes', value: choice}));
  const saveChoices = toChoices(SAVE_FREQUENCY_OPTIONS);
  const syncChoices = toChoices(SYNC_FREQUENCY_OPTIONS);

  /* Logic Helpers */

  const checkForActiveDatasets = (backupActionToSet) => {
    if (activeDatasets.length > 0) {
      setIsSaveAndExportModalVisible(true);
      setBackupAction(backupActionToSet);
    }
    else dispatch(openedMessageModal({message: 'There are no active datasets selected.', title: 'Error!'}));
  };

  const exportProject = () => checkForActiveDatasets('export');

  const saveProject = () => checkForActiveDatasets('save');

  /* Render Functions */

  // Each destination's section holds its actions and then how often they run on their own. Both frequencies are saved
  // together, so each section is given the form's values to read the other's.
  const renderSyncSection = (values) => {
    return (
      <>
        <SectionDivider dividerText={'Sync with Server'}/>
        {isSyncAvailable ? <MainMenuPanelListItem onPress={openSyncModal} title={'Sync'}/>
          : <ConnectionRequiredMessage actionText={'sync your project'}/>}
        <View style={{paddingHorizontal: 10, paddingVertical: 5}}>
          <SelectInputField
            choices={syncChoices}
            dropdownStyle={{paddingVertical: 5}}
            isSingleSelect
            label={'Auto-Sync to Server Frequency'}
            name={'syncFrequency'}
            onValueChanged={(name, value) => dispatch(setBackupFrequency({save: values.backupFrequency, sync: value}))}
          />
          {/*<AutoSyncCountdown/>*/}
          {!!values.syncFrequency && (
            <CheckBox
              checked={isWifiOnlyForImages}
              containerStyle={{backgroundColor: 'transparent', borderWidth: 0, padding: 4, marginLeft: 0}}
              onPress={() => dispatch(setWifiOnlyForImages(!isWifiOnlyForImages))}
              textStyle={{color: PRIMARY_TEXT_COLOR, fontSize: SMALL_TEXT_SIZE}}
              title={'Auto sync images on wifi only'}
            />
          )}
        </View>
      </>
    );
  };

  const renderSaveSection = (values) => {
    return (
      <>
        <SectionDivider dividerText={'Save to Device'}/>
        <MainMenuPanelListItem onPress={saveProject} title={'Save'}/>
        <FlatListItemSeparator/>
        <MainMenuPanelListItem
          onPress={exportProject}
          title={Platform.OS === 'ios' ? 'Save & Zip' : 'Save & Export to Zip'}
        />
        <View style={{paddingHorizontal: 10, paddingVertical: 5}}>
          <SelectInputField
            choices={saveChoices}
            dropdownStyle={{paddingVertical: 5}}
            isSingleSelect
            label={'Auto-Save to Device Frequency'}
            name={'backupFrequency'}
            onValueChanged={(name, value) => dispatch(setBackupFrequency({save: value, sync: values.syncFrequency}))}
          />
          {/*<AutoSaveCountdown/>*/}
          <Text style={{...uiStyles.sectionDividerText, fontWeight: 'normal', paddingVertical: 5}}>
            {Platform.OS === 'ios' ? (
              <>
                {'Auto-saves are stored locally in the app\'s directory and can be accessed with the '}
                <Text style={{fontWeight: 'bold'}}>{'View/Edit Files on Device'}</Text>
                {' button below.'}
              </>
            ) : (
              <>
                {'Auto-saves are stored locally in the app\'s private directory, which cannot be accessed '
                  + 'directly on Android. Use '}
                <Text style={{fontWeight: 'bold'}}>{'Save'}</Text>
                {' or '}
                <Text style={{fontWeight: 'bold'}}>{'Save & Export to Zip'}</Text>
                {' to keep an accessible copy.'}
              </>
            )}
          </Text>
        </View>
        {Platform.OS === 'ios' && (
          <OutlineButton
            icon={{
              name: 'file-tray-full-outline',
              type: 'ionicon',
              color: BLUE,
            }}
            onPress={() => openURL('ProjectBackups')}
            title={'View/Edit Files on Device'}
          />
        )}
      </>
    );
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      <View style={{flex: 1}}>
        <OutlineButton onPress={() => setIsBackupStatusModalVisible(true)} title={'Show Backup & Sync Status'}/>
        <FormikWrapper
          initialValues={{backupFrequency: backupFrequency?.save, syncFrequency: backupFrequency?.sync}}
          innerRef={preFormRef}
        >
          {({values}) => (
            <>
              {renderSyncSection(values)}
              {renderSaveSection(values)}
            </>
          )}
        </FormikWrapper>
      </View>

      {Platform.OS === 'ios' && (
        <View style={{flex: 1, justifyContent: 'flex-end', paddingBottom: 15}}>
          <View style={{padding: 10, alignItems: 'center'}}>
            <Text style={{...uiStyles.sectionDividerText, fontWeight: 'normal', textAlign: 'center'}}>
              Additional help documents can be found in the Menu -&gt; Help -&gt; Documentation
            </Text>
          </View>
        </View>
      )}

      {/* Modals */}
      <BackupStatusModal
        isVisible={isBackupStatusModalVisible}
        onClose={() => setIsBackupStatusModalVisible(false)}
        onSyncNow={startSyncFromStatusModal}
      />
      <SaveAndExportModal
        backupAction={backupAction}
        closeModal={() => setIsSaveAndExportModalVisible(false)}
        isVisible={isSaveAndExportModalVisible}
      />
      {/* Mounted only while showing, as its sync hooks re-render it on every project change */}
      {isSyncModalVisible && (
        <SyncModal autoStart={isSyncAutoStart} closeModal={closeSyncModal} isVisible={isSyncModalVisible}/>
      )}
    </View>
  );
};

export default BackupProject;
