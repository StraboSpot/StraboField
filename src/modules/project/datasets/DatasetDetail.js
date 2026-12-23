import React, {useRef, useState} from 'react';
import {Platform, Text, View} from 'react-native';

import {Icon, ListItem} from '@rn-vui/base';
import {useToast} from 'react-native-toast-notifications';
import {useDispatch, useSelector} from 'react-redux';

import useDatasetNeededImagesCount from './useDatasetNeededImagesCount';
import useDeleteDataset from './useDeleteDataset';
import useDownload from '../../../services/files/useDownload';
import commonStyles from '../../../shared/common.styles';
import {isEmpty} from '../../../shared/helpers';
import {POSITIVE_COLOR, WARNING_COLOR} from '../../../shared/styles.constants';
import DeleteButton from '../../../shared/ui/buttons/DeleteButton';
import LittleSpacer from '../../../shared/ui/LittleSpacer';
import DeleteConformationDialogBox from '../../../shared/ui/modals/DeleteConformationDialogBox';
import overlayStyles from '../../../shared/ui/modals/overlay.styles';
import SwitchWrapper from '../../../shared/ui/SwitchWrapper';
import TextInput from '../../../shared/ui/TextInput';
import formStyles from '../../form/form.styles';
import FormFlatList from '../../form/FormFlatList';
import FormikWrapper from '../../form/FormikWrapper';
import DateInputField from '../../form/inputs/DateInputField';
import NumberInputField from '../../form/inputs/NumberInputField';
import TextInputField from '../../form/inputs/TextInputField';
import useUnsavedEdit from '../../home/useUnsavedEdit';
import SidePanelHeader from '../../main-menu-panel/side-panel/SidePanelHeader';
import RunQAQC from '../../qaqc/RunQAQC';
import {getSpotsCount} from '../../spots/spots.helpers';
import {setReadOnlyDatasetsIds, updatedDatasetProperties} from '../projects.slice';
import useProject from '../useProject';

const DatasetDetail = ({closeDetailView, dataset}) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  // The dataset given is a copy taken when its page opened, so its Spots are read as they are now
  const spotIds = useSelector(state => state.project.datasets[dataset.id]?.spotIds) || dataset.spotIds;
  const spots = useSelector(state => state.spot.spots);

  const [neededImagesCount, refreshNeededImagesCount, imagesCount] = useDatasetNeededImagesCount(dataset);

  const {deleteDataset, getDatasetDeleteCheck} = useDeleteDataset();
  const {initializeDownloadImages} = useDownload();
  const {isReadOnlyDataset, isTargetDataset} = useProject();
  const toast = useToast();

  /* Local State */

  const nameFormRef = useRef(null);

  const [datasetName, setDatasetName] = useState(dataset.name);
  const [isDeleteConfirmModalVisible, setIsDeleteConfirmModalVisible] = useState(false);
  const [isNameInvalid, setIsNameInvalid] = useState(false);

  /* Derived Variables */

  const isReadOnly = isReadOnlyDataset(dataset.id);
  const isTarget = isTargetDataset(dataset.id);
  const spotsCount = getSpotsCount(spotIds, spots);

  /* Side Effects */

  useUnsavedEdit(datasetName !== dataset.name);

  /* Event Handlers */

  const handleBackPressed = () => {
    // Leaving is what saves here, so a name in error is left behind and the dataset keeps the one it had
    if (datasetName !== dataset.name && !isNameInvalid) {
      saveDataset();
      toast.show('Changes Saved!', 'success');
    }
    closeDetailView();
  };

  const handleDeletePressed = () => setIsDeleteConfirmModalVisible(true);

  const onToggleReadOnly = () => dispatch(setReadOnlyDatasetsIds(dataset.id));

  /* Logic Helpers */

  const downloadImages = async () => {
    await initializeDownloadImages(dataset);
    await refreshNeededImagesCount();
    closeDetailView();
  };

  const initializeDeleteDataset = async () => {
    setIsDeleteConfirmModalVisible(false);
    // A delete refused has said why, and the view stays open
    if (await deleteDataset(dataset)) closeDetailView();
  };

  const saveDataset = () => {
    let datasetCopy = JSON.parse(JSON.stringify(dataset));
    datasetCopy = {...datasetCopy, name: datasetName};
    dispatch(updatedDatasetProperties(datasetCopy));
    closeDetailView();
  };

  // The header sits outside the form, so it needs the name as it is typed to say whether there is anything to save
  const setFieldValueAndTrackName = (name, value) => {
    nameFormRef.current.setFieldValue(name, value);
    setDatasetName(value);
  };

  /* Render Functions */

  const renderDeleteConfirmationModal = () => {
    // Samples filed apart from their parents across this dataset's edge, which an old bug could leave
    const {readOnlyMessage, samplesToDelete, samplesToMove} = getDatasetDeleteCheck(dataset);
    return (
      <DeleteConformationDialogBox
        headerTitle={'Confirm Delete!'}
        isVisible={isDeleteConfirmModalVisible}
        onActionPressed={initializeDeleteDataset}
        onCancelPress={() => setIsDeleteConfirmModalVisible(false)}
        showActionButton={!readOnlyMessage}
      >
        {readOnlyMessage ? <Text style={{textAlign: 'center'}}>Unable to delete Dataset.{'\n'}{readOnlyMessage}</Text>
          : (
            <>
              <Text style={{textAlign: 'center'}}>Are you sure you want to delete Dataset
                {dataset && dataset.name && <Text>{'\n' + dataset.name}</Text>}?
              </Text>
              <Text style={overlayStyles.statusMessageText}>
                This will permanently
                <Text style={commonStyles.importantText}> DELETE </Text>
                {`${spotsCount} ${spotsCount === 1 ? 'Spot' : 'Spots'} in this dataset, along with their Samples and `
                  + 'images. This can\'t be undone.'}
              </Text>
              {!isEmpty(samplesToDelete) && (
                <Text style={overlayStyles.statusMessageText}>
                  {`${samplesToDelete.length} ${samplesToDelete.length === 1 ? 'Sample' : 'Samples'} filed in other `
                    + 'datasets, taken at Spots in this one, will be deleted with it.'}
                </Text>
              )}
              {!isEmpty(samplesToMove) && (
                <Text style={overlayStyles.statusMessageText}>
                  {`${samplesToMove.length} ${samplesToMove.length === 1 ? 'Sample' : 'Samples'} in this dataset, `
                    + 'taken at Spots in other datasets, will be moved to the dataset of the Spot each was taken from.'}
                </Text>
              )}
            </>
          )}
      </DeleteConformationDialogBox>
    );
  };

  // Delete Dataset Button
  const renderDeleteDatasetButton = () => {
    return (
      <View style={{paddingBottom: 10}}>
        <DeleteButton
          disabled={isTarget || isReadOnly}
          onPress={handleDeletePressed}
          title={'Delete Dataset'}
        />
        {isTarget && (
          <Text style={[commonStyles.importantText, {paddingHorizontal: 30}]}>
            {dataset.name} can not be deleted while still set as the target (starred) dataset.
          </Text>
        )}
        {/* A target is never read only, so at most one of these notes shows */}
        {isReadOnly && (
          <Text style={[commonStyles.importantText, {paddingHorizontal: 30}]}>
            {dataset.name} can not be deleted while it is read only.
          </Text>
        )}
      </View>
    );
  };

  // Dataset Images Field
  const renderImagesField = () => {
    return (
      <>
        <ListItem containerStyle={commonStyles.listItemFormField}>
          <ListItem.Content
            style={{flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}
          >
            <View style={{flex: 1}}>
              <View style={formStyles.fieldLabelContainer}>
                <Text style={formStyles.fieldLabel}>{'Images'}</Text>
              </View>
              <TextInput
                editable={false}
                style={formStyles.fieldValue}
                value={imagesCount.toString()}
              />
            </View>
            {Platform.OS !== 'web' && neededImagesCount === 0 && (
              <Icon
                color={POSITIVE_COLOR}
                name={'checkmark-outline'}
                size={30}
                type={'ionicon'}
              />
            )}
          </ListItem.Content>
        </ListItem>

        {Platform.OS !== 'web' && (
          <ListItem containerStyle={commonStyles.listItemFormField}>
            <ListItem.Content
              style={{flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}
            >
              <View style={{flex: 1}}>
                <View style={formStyles.fieldLabelContainer}>
                  <Text style={formStyles.fieldLabel}>{'Images Needed to Download'}</Text>
                </View>
                <TextInput
                  editable={false}
                  style={formStyles.fieldValue}
                  value={neededImagesCount.toString()}
                />
              </View>
              {neededImagesCount > 0 && (
                <Icon
                  color={WARNING_COLOR}
                  name={'download-circle-outline'}
                  onPress={downloadImages}
                  size={30}
                  type={'material-community'}
                />
              )}
            </ListItem.Content>
          </ListItem>
        )}
      </>
    );
  };

  // Dataset ID & Timestamps
  const renderMetadataForm = () => {
    return (
      <FormikWrapper initialValues={dataset}>
        <>
          <ListItem containerStyle={commonStyles.listItemFormField}>
            <ListItem.Content>
              <NumberInputField
                editable={false}
                label={'ID'}
                name={'id'}
              />
            </ListItem.Content>
          </ListItem>
          <ListItem containerStyle={commonStyles.listItemFormField}>
            <ListItem.Content>
              <DateInputField
                isDisplayOnly={true}
                isShowTime={true}
                label={'Date Created'}
                name={'date'}
              />
            </ListItem.Content>
          </ListItem>
          <ListItem containerStyle={commonStyles.listItemFormField}>
            <ListItem.Content>
              <DateInputField
                isDisplayOnly={true}
                isShowTime={true}
                label={'Date Last Modified'}
                name={'modified_timestamp'}
              />
            </ListItem.Content>
          </ListItem>
        </>
      </FormikWrapper>
    );
  };

  // Dataset Name Field. The only dataset field that can be edited, so it has a form of its own - the metadata
  // below it is display only.
  const renderNameField = () => {
    const validateName = values => isEmpty(values.name?.trim()) ? {name: 'Dataset name cannot be empty'} : {};

    return (
      <FormikWrapper
        initialValues={{name: dataset.name}}
        innerRef={nameFormRef}
        setIsFormInvalid={setIsNameInvalid}
        validate={validateName}
      >
        <View style={{alignContent: 'flex-start'}}>
          <ListItem containerStyle={commonStyles.listItemFormField}>
            <ListItem.Content
              style={{flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}
            >
              <View style={{flex: 1}}>
                <TextInputField
                  editable={!isReadOnly}
                  isRequired={true}
                  label={'Name'}
                  name={'name'}
                  setFieldValueOverride={setFieldValueAndTrackName}
                />
              </View>
            </ListItem.Content>
          </ListItem>
        </View>
      </FormikWrapper>
    );
  };

  const renderReadOnlyDatasetButton = () => {
    return (
      <View style={{alignContent: 'flex-start'}}>
        <ListItem containerStyle={commonStyles.listItemFormField}>
          <ListItem.Content
            style={{flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}
          >
            <View style={{flex: 1}}>
              <View style={formStyles.fieldLabelContainer}>
                <Text style={formStyles.fieldLabel}>{'Read Only'}</Text>
              </View>
            </View>
          </ListItem.Content>
          <SwitchWrapper disabled={isTarget} onValueChange={onToggleReadOnly} value={isReadOnly}/>
        </ListItem>
      </View>
    );
  };

  // Dataset Spots Field
  const renderSpotsField = () => {
    return (
      <ListItem containerStyle={commonStyles.listItemFormField}>
        <ListItem.Content>
          <View style={formStyles.fieldLabelContainer}>
            <Text style={formStyles.fieldLabel}>{'Spots'}</Text>
          </View>
          <TextInput
            editable={false}
            style={formStyles.fieldValue}
            value={spotsCount.toString()}
          />
        </ListItem.Content>
      </ListItem>
    );
  };

  /* View */

  return (
    <>
      <SidePanelHeader
        backButton={handleBackPressed}
        headerTitle={'Dataset Detail'}
        title={datasetName !== dataset.name && !isNameInvalid ? 'Datasets (Save Changes)' : 'Datasets'}
      />

      <FormFlatList>
        {renderNameField()}
        {renderMetadataForm()}
        {renderSpotsField()}
        {renderImagesField()}
        <LittleSpacer/>
        <RunQAQC dataset={dataset}/>
        {renderReadOnlyDatasetButton()}
        <LittleSpacer/>
        {Platform.OS === 'web' && renderDeleteDatasetButton()}
      </FormFlatList>

      {/* Child Modal */}
      {isDeleteConfirmModalVisible && renderDeleteConfirmationModal()}
    </>
  );
};

export default DatasetDetail;
