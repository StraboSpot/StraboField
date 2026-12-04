import React from 'react';

import {configureStore} from '@reduxjs/toolkit';
import {Provider} from 'react-redux';
import ReactTestRenderer from 'react-test-renderer';

import ImageGallery from './ImageGallery';

jest.mock('@react-navigation/native', () => ({useNavigation: () => ({navigate: jest.fn()})}));
jest.mock('./ImagesList', () => 'ImagesList');
jest.mock('../../shared/ui/query/ListQueryBar', () => 'ListQueryBar');
jest.mock('../../shared/ui/SectionDividerWithRightButton', () => 'SectionDividerWithRightButton');
jest.mock('../project/datasets/ActiveDatasetsSummary', () => 'ActiveDatasetsSummary');
// No Spots are active, so only memos can hold images
jest.mock('../spots/query/useSpotsListed', () => () => []);
jest.mock('../spots/useSpots', () => () => ({getActiveSpotsObj: () => ({}), isSpotReadOnly: () => false}));

const OWNER_ID = 3;
const COLLABORATOR_ID = 7;
const image = {id: 'image-1', title: 'Outcrop'};
const memoWithImage = memo => ({images: [image], modified_timestamp: 1, spots: [], tags: [], ...memo});

// A memo saved before authorship was recorded has no straboUserId
const memos = [
  memoWithImage({id: 'shared', subject: 'Shared memo'}),
  memoWithImage({id: 'no-author-private', report_privacy: 'only_me', subject: 'No author, only me'}),
  memoWithImage({id: 'collaborator-private', report_privacy: 'only_me', straboUserId: COLLABORATOR_ID,
    subject: 'Collaborator, only me'}),
];

const renderGallery = (straboUserId) => {
  const store = configureStore({
    reducer: {
      mainMenu: (state = {listFilters: {}, listSorts: {}}) => state,
      project: (state = {isTestingMode: false, project: {owner_straboUserId: OWNER_ID, reports: memos}}) => state,
      spot: (state = {spots: {}}) => state,
      user: (state = {straboUserId: straboUserId}) => state,
    },
  });
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(
      <Provider store={store}>
        <ImageGallery openDatasetsPage={jest.fn()} openSpotInNotebook={jest.fn()}/>
      </Provider>,
    );
  });
  return renderer.root;
};

const getListedMemoSubjects = root => root.findAllByType('SectionDividerWithRightButton')
  .filter(header => header.props.buttonTitle === 'View in Memo')
  .map(header => header.props.dividerText);

// The Images page lists the same memos the Memos list does, so a memo kept to one user doesn't show its images to
// anyone else. One with no author falls to the project owner.
it('shows the owner the images in an only_me memo with no author', () => {
  expect(getListedMemoSubjects(renderGallery(OWNER_ID))).toEqual(['Shared memo', 'No author, only me']);
});

it('shows a collaborator their own only_me memo, but not one with no author', () => {
  expect(getListedMemoSubjects(renderGallery(COLLABORATOR_ID))).toEqual(['Shared memo', 'Collaborator, only me']);
});
