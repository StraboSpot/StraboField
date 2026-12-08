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
import UploadModal from '../sync/UploadModal';
import useUploadModal from '../sync/useUploadModal';

const BackupProject = () => {
  console.log('Rendering BackupProject...');

  const preFormRef = useRef(null);

  const FREQUENCY_OPTIONS = [0, 10, 30, 60];
  const choices = FREQUENCY_OPTIONS.map(choice => (
    {label: choice === 0 ? 'Off' : choice + ' minutes', value: choice}
  ));

  /* Data Hooks */

  const dispatch = useDispatch();
  const activeDatasets = useSelector(state => state.project.activeDatasetsIds);
  const backupFrequency = useSelector(state => state.connections.backupFrequency);
  const isWifiOnlyForImages = useSelector(state => state.connections.isWifiOnlyForImages);

  const {openURL} = useDevice();
  const {
    closeUploadModal,
    isUploadAutoStart,
    isUploadAvailable,
    isUploadModalVisible,
    openUploadModal,
  } = useUploadModal();

  /* Local State */

  const [backupAction, setBackupAction] = useState(undefined);
  const [isBackupStatusModalVisible, setIsBackupStatusModalVisible] = useState(false);
  const [isSaveAndExportModalVisible, setIsSaveAndExportModalVisible] = useState(false);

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

  const renderBackupOptions = () => {
    return (
      <FormikWrapper
        initialValues={{backupFrequency: backupFrequency?.save, syncFrequency: backupFrequency?.sync}}
        innerRef={preFormRef}
      >
        {({values}) => (
          <View style={{paddingHorizontal: 10}}>
            <View style={{paddingVertical: 5}}>
              <SelectInputField
                choices={choices}
                dropdownStyle={{paddingVertical: 5}}
                isSingleSelect
                label={'Auto-Save to Device Frequency'}
                name={'backupFrequency'}
                onValueChanged={(name, value) => dispatch(
                  setBackupFrequency({save: value, sync: values.syncFrequency}))}
              />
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
              <SelectInputField
                choices={choices}
                dropdownStyle={{paddingVertical: 5}}
                isSingleSelect
                label={'Auto-Sync to Server Frequency'}
                name={'syncFrequency'}
                onValueChanged={(name, value) => dispatch(
                  setBackupFrequency({save: values.backupFrequency, sync: value}))}
              />
              {/*<AutoSaveCountdown/>*/}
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
          </View>
        )}
      </FormikWrapper>
    );
  };

  const renderUploadAndBackupButtons = () => {
    return (
      <>
        {isUploadAvailable ? <MainMenuPanelListItem onPress={openUploadModal} title={'Upload'}/>
          : <ConnectionRequiredMessage actionText={'upload your project'}/>}
        <FlatListItemSeparator/>
        <MainMenuPanelListItem onPress={saveProject} title={'Save'}/>
        <FlatListItemSeparator/>
        <MainMenuPanelListItem
          onPress={exportProject}
          title={Platform.OS === 'ios' ? 'Save & Zip' : 'Save & Export to Zip'}
        />
      </>
    );
  };

  /* View */

  return (
    <View style={{flex: 1}}>
      <View style={{flex: 1}}>
        {renderUploadAndBackupButtons()}
        <SectionDivider dividerText={'Backup & Sync Options'}/>
        {renderBackupOptions()}
        <OutlineButton onPress={() => setIsBackupStatusModalVisible(true)} title={'Show Backup & Sync Status'}/>
      </View>

      {Platform.OS === 'ios' && (
        <View style={{flex: 1, justifyContent: 'flex-end', paddingBottom: 15}}>
          <View style={{padding: 10, alignItems: 'center'}}>
            <Text style={{...uiStyles.sectionDividerText, fontWeight: 'normal', textAlign: 'center'}}>
              Additional help documents can be found in the Menu -&gt; Help -&gt; Documentation
            </Text>
          </View>
          <OutlineButton
            icon={{
              name: 'file-tray-full-outline',
              type: 'ionicon',
              color: BLUE,
            }}
            onPress={() => openURL('ProjectBackups')}
            title={'View/Edit Files on Device'}
          />
        </View>
      )}

      {/* Modals */}
      <BackupStatusModal
        isVisible={isBackupStatusModalVisible}
        onClose={() => setIsBackupStatusModalVisible(false)}
      />
      <SaveAndExportModal
        backupAction={backupAction}
        closeModal={() => setIsSaveAndExportModalVisible(false)}
        isVisible={isSaveAndExportModalVisible}
      />
      <UploadModal autoStart={isUploadAutoStart} closeModal={closeUploadModal} isVisible={isUploadModalVisible}/>
    </View>
  );
};

export default BackupProject;
