import React from 'react';
import {ScrollView, Text, View} from 'react-native';

import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import StatusModal from './StatusModal';
import {DOWNLOAD_STEP} from '../../../modules/connections/connections.constants';
import homeReducer, {
  addedProjectDownloadWarning,
  addedStatusMessage,
  failedProjectDownload,
  finishedProjectDownload,
  finishedProjectDownloadDataset,
  finishedProjectDownloadStep,
  openedProjectLoadStatusModal,
  setIsProjectDownloadWaitingForSync,
  setIsStatusMessagesModalVisible,
  setLoadingStatus,
  setProjectDownloadDatasets,
} from '../../../modules/home/home.slice';

jest.mock('./ModalWrapper', () => props => props.children);
jest.mock('../../../modules/project/datasets/DatasetPreferences', () => () => null);
// Named, so which animation shows can be read off the screen
jest.mock('../../../utils/animations/LottieAnimations', () => {
  const {Text: MockText} = require('react-native');
  return ({type}) => <MockText>{'animation: ' + type}</MockText>;
});

const renderModal = (...actions) => {
  const store = configureStore({
    reducer: combineReducers({home: homeReducer, project: (state = {project: {}}) => state}),
  });
  actions.forEach(store.dispatch);
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<Provider store={store}><StatusModal/></Provider>);
  });
  return {renderer, store};
};

const getLines = renderer => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));

// Each step of the checklist with its state, as said to a screen reader
const getStepStates = renderer => renderer.root.findAll(node => node.type === View
  && typeof node.props.accessibilityLabel === 'string').map(node => node.props.accessibilityLabel);

const startedDownload = openedProjectLoadStatusModal({isDownload: true});
const ended = setLoadingStatus({bool: false, view: 'modal'});

describe('a project download', () => {
  it('lists its steps as a checklist while it runs', () => {
    const {renderer} = renderModal(startedDownload, finishedProjectDownloadStep(DOWNLOAD_STEP.PROJECT));
    expect(getStepStates(renderer)).toEqual(['Get project: done', 'Get datasets and Spots: running']);
    expect(getLines(renderer).some(line => line.startsWith('animation'))).toBe(false);
  });

  it('checks off each dataset under its step as its Spots arrive', () => {
    const {renderer} = renderModal(
      startedDownload,
      finishedProjectDownloadStep(DOWNLOAD_STEP.PROJECT),
      setProjectDownloadDatasets([{id: 1, name: 'Bedding'}, {id: 2, name: 'Faults'}, {id: 3, name: 'Folds'}]),
      finishedProjectDownloadDataset(1),
    );
    expect(getStepStates(renderer)).toEqual([
      'Get project: done',
      'Get datasets and Spots: running',
      'Bedding: done',
      'Faults: running',
      'Folds: waiting',
    ]);
  });

  // Six rows show before the list scrolls, so the seventh running is one row down
  it('scrolls the datasets to keep the one running in sight', () => {
    const datasets = Array.from({length: 8}, (value, index) => ({id: index, name: 'Dataset ' + index}));
    const {renderer, store} = renderModal(
      startedDownload,
      setProjectDownloadDatasets(datasets),
      ...datasets.slice(0, 5).map(dataset => finishedProjectDownloadDataset(dataset.id)),
    );
    const scrollTo = jest.spyOn(renderer.root.findByType(ScrollView).instance, 'scrollTo');
    ReactTestRenderer.act(() => {
      store.dispatch(finishedProjectDownloadDataset(5));
    });
    expect(getStepStates(renderer)).toContain('Dataset 6: running');
    expect(scrollTo).toHaveBeenCalledWith({y: 28});
  });

  it('runs no step while it waits for a sync already running', () => {
    const {renderer} = renderModal(startedDownload, setIsProjectDownloadWaitingForSync(true));
    expect(getLines(renderer)).toContain('Waiting for the sync already running...');
    expect(getStepStates(renderer)).toEqual(['Get project: waiting', 'Get datasets and Spots: waiting']);
  });

  it('shows what it brought in, and what didn\'t stop it, in place of the checklist once it ends', () => {
    const {renderer} = renderModal(
      startedDownload,
      addedProjectDownloadWarning('Could not save a backup of the current project to the device.'),
      finishedProjectDownload({datasetCount: 2, memoImageCount: 0, spotCount: 5}),
      ended,
    );
    expect(getStepStates(renderer)).toEqual([]);
    const lines = getLines(renderer);
    expect(lines).toContain('animation: complete');
    expect(lines).toContain('Downloaded 5 Spots in 2 datasets.');
    expect(lines).toContain('Could not save a backup of the current project to the device.');
    expect(lines.some(line => line.includes('memo'))).toBe(false);
  });

  it('marks what it brought in with the sync summary\'s down arrow', () => {
    const {renderer} = renderModal(startedDownload, finishedProjectDownload({datasetCount: 1, spotCount: 1}), ended);
    expect(renderer.root.findAll(node => node.props.name === 'arrow-down')).not.toHaveLength(0);
  });

  it('says why it failed', () => {
    const {renderer} = renderModal(startedDownload, failedProjectDownload('Network error'), ended);
    const lines = getLines(renderer);
    expect(lines).toContain('animation: error');
    expect(lines).toContain('Network error');
    expect(getStepStates(renderer)).toEqual([]);
  });
});

// Opening a project from the device and the other flows still say how they went in lines of text
it('shows the status messages of anything other than a download', () => {
  const {renderer} = renderModal(setIsStatusMessagesModalVisible(true), addedStatusMessage('Checking for needed images...'));
  expect(getLines(renderer)).toContain('Checking for needed images...');
  expect(getStepStates(renderer)).toEqual([]);
});
