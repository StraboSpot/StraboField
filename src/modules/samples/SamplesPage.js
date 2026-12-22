import React, {useEffect, useRef, useState} from 'react';
import {View} from 'react-native';

import {useDispatch, useSelector} from 'react-redux';

import LinkedSampleDataView from './LinkedSampleDataView';
import {SAMPLE_DETAIL_TABS} from './samples.constants';
import {getMicroProjectId} from './samples.helpers';
import SamplesList from './SamplesList';
import {isEmpty} from '../../shared/helpers';
import ExperimentPDFLinks from '../experimental/ExperimentPDFLinks';
import {setActiveModal} from '../home/home.slice';
import MicroProjectPDFLink from '../micro/MicroProjectPDFLink';
import {setNotebookPageVisible, setRequestedSampleDetailTab} from '../notebook-panel/notebook.slice';
import FeatureDetail from '../page/FeatureDetail';
import PageHeader from '../page/PageHeader';
import {PAGE_KEYS} from '../page/pageKeys.constants';
import SubpageTabs from '../page/SubpageTabs';
import {deselectedAttributes, setSelectedAttributes, setSelectedSpot} from '../spots/spots.slice';

const SamplesPage = ({
                       isReadOnly,
                       page,
                       registerGetValues,
                       registerSaveChanges,
                       selectedSample,
                       setSelectedSample,
                     }) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const requestedTabKey = useSelector(state => state.notebook.requestedSampleDetailTab);
  const selectedAttributes = useSelector(state => state.spot.selectedAttributes);
  const spot = useSelector(state => state.spot.selectedSpot);

  /* Local State */

  // The selection as this page last showed it, which is all it may drop as it closes
  const selectedAttributesRef = useRef(selectedAttributes);

  const [selectedTabKey, setSelectedTabKey] = useState(requestedTabKey ?? SAMPLE_DETAIL_TABS[0].key);

  /* Derived Variables */

  selectedAttributesRef.current = selectedAttributes;
  // A Sample is taken from a Spot, never from another Sample. A Sample Spot only lands here, rather than on its own
  // record, when that record is missing.
  const canAddSample = !isReadOnly && !spot.properties?.isSample;
  const microProjectId = getMicroProjectId(spot.properties?.micro_data);

  // For a rich sample the spot itself is the sample, so show its detail immediately rather than
  // waiting for the effect to set selectedSample (which briefly flashes the samples list).
  const sampleToDisplay = spot.properties?.isSample && spot.properties?.samples?.length > 0 ? spot.properties.samples[0]
    : selectedSample;
  // Field is always there, and each other app's tab only once its data has been kept on the Sample Spot by linking
  const tabs = SAMPLE_DETAIL_TABS.filter(tab => !tab.dataKey || !isEmpty(spot.properties?.[tab.dataKey]));
  const selectedTab = tabs.find(tab => tab.key === selectedTabKey) ?? tabs[0];

  /* Side Effects */

  useEffect(() => {
    console.log('UE SamplesPage []');
    return () => dispatch(deselectedAttributes(selectedAttributesRef.current));
  }, []);

  // Every sample opens on its Field tab, unless it was opened for another one, which is asked for only that once
  useEffect(() => {
    setSelectedTabKey(requestedTabKey ?? SAMPLE_DETAIL_TABS[0].key);
    if (requestedTabKey) dispatch(setRequestedSampleDetailTab(undefined));
  }, [spot.properties?.id, sampleToDisplay?.id]);

  useEffect(() => {
    console.log('UE SamplesPage [selectedAttributes, spot]', selectedAttributes, spot);
    if (spot.properties?.isSample && spot.properties?.samples?.length > 0) {
      setSelectedSample(spot.properties.samples[0]);
    }
    else if (isEmpty(selectedAttributes)) setSelectedSample({});
    else setSelectedSample(selectedAttributes[0]);
  }, [selectedAttributes, spot]);

  /* Logic Helpers */

  const closeDetailView = () => {
    if (spot.properties?.isSample) dispatch(setNotebookPageVisible(PAGE_KEYS.OVERVIEW));
    console.log('closeDetailView');
    setSelectedSample({});
  };

  const editSample = (sampleToEdit) => {
    if (sampleToEdit.properties?.isSample) {
      dispatch(setSelectedSpot(sampleToEdit));
      dispatch(setNotebookPageVisible(PAGE_KEYS.OVERVIEW));
    }
    else {
      setSelectedSample(sampleToEdit);
      dispatch(setSelectedAttributes([sampleToEdit]));
      dispatch(setActiveModal({modal: null}));
    }
  };

  /* Render Functions */

  const renderSampleDetail = () => (
    <FeatureDetail
      PageTabsComponent={tabs.length > 1 && (
        <SubpageTabs
          formCategory={'general'}
          onPress={i => setSelectedTabKey(tabs[i].key)}
          selectedIndex={tabs.indexOf(selectedTab)}
          subpageKeys={tabs.map(tab => tab.key)}
        />
      )}
      closeDetailView={closeDetailView}
      isReadOnly={isReadOnly}
      page={page}
      registerGetValues={registerGetValues}
      registerSaveChanges={registerSaveChanges}
      selectedFeature={sampleToDisplay}
      tabContent={selectedTab.dataKey && (
        <>
          {selectedTab.key === 'micro' && !isEmpty(microProjectId) && <MicroProjectPDFLink projectId={microProjectId}/>}
          {selectedTab.key === 'experimental' && <ExperimentPDFLinks isReadOnly={isReadOnly} spot={spot}/>}
          <LinkedSampleDataView data={spot.properties[selectedTab.dataKey]}/>
        </>
      )}
    />
  );

  const renderSamplesMain = () => (
    <View style={{flex: 1}}>
      <PageHeader
        onPressAdd={() => dispatch(setActiveModal({modal: page.key}))}
        pageTitle={page.label}
        showAddButton={canAddSample}
      />
      <SamplesList
        isShowIGSN
        onPress={editSample}
        onPressEmpty={canAddSample && (() => dispatch(setActiveModal({modal: page.key})))}
      />
    </View>
  );

  /* View */

  if (isEmpty(sampleToDisplay)) return renderSamplesMain();

  return renderSampleDetail();
};

export default SamplesPage;
