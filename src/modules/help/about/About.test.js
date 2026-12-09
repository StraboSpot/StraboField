import React from 'react';

import ReactTestRenderer from 'react-test-renderer';

import About from './About';

let mockVersion;

jest.mock('../../../shared/app.constants', () => ({
  get VERSION_NUMBER() {
    return mockVersion;
  },
}));
jest.mock('../../../shared/ui/modals/ModalWrapper', () => 'ModalWrapper');

// Fixed notes, so these tests don't change each time a release's entry is added to the real file
let mockReleaseNotes;
const RELEASES = [
  {version: '2.33.2', groups: [{title: 'Samples', items: [{text: 'Patch highlight', commit: 'aaa'}]}]},
  {version: '2.33.0', groups: [{title: 'Samples', items: [{text: 'Minor highlight', commit: 'bbb'}]}]},
  {version: '2.32.1', groups: [{title: 'Maps', items: [{text: 'Older highlight', commit: 'ccc'}]}]},
];
jest.mock('../../../assets/releaseNotes', () => ({
  __esModule: true,
  COMMIT_BASE_URL: '',
  RELEASES_URL: '',
  get default() {
    return mockReleaseNotes;
  },
}));

beforeEach(() => {
  mockReleaseNotes = RELEASES;
});

const renderAbout = (version) => {
  mockVersion = version;
  let renderer;
  ReactTestRenderer.act(() => {
    renderer = ReactTestRenderer.create(<About/>);
  });
  return renderer.root;
};

const getModalText = (root) => {
  const texts = root.findByType('ModalWrapper').findAll(node => typeof node.props.children === 'string'
    || Array.isArray(node.props.children));
  return texts.map(node => [].concat(node.props.children).filter(c => typeof c === 'string').join('')).join('\n');
};

// A test build's placeholder version has no notes of its own, so it shows the newest release's and says so
it('shows the newest notes and says the features match for a test build', () => {
  const root = renderAbout('100.0.0');
  expect(root.findByProps({name: 'information-circle-outline'})).toBeTruthy();
  const modalText = getModalText(root);
  expect(modalText).toContain('All new features are the same as the 2.33.2 build.');
  expect(modalText).toContain('2.33.0');
  expect(modalText).not.toContain('2.32.1');
});

// A new release whose notes are not written yet is not a test build, so it borrows nothing and has no button
it('treats a release version with no notes yet as an ordinary release', () => {
  const root = renderAbout('2.34.0');
  expect(root.findAllByProps({name: 'information-circle-outline'})).toHaveLength(0);
  expect(getModalText(root)).not.toContain('All new features are the same');
});

it('shows its own notes without the test build line for a release version', () => {
  const root = renderAbout('2.33.0');
  expect(getModalText(root)).not.toContain('All new features are the same');
  expect(getModalText(root)).toContain('2.33.0');
});

// A test build with an entry of its own shows that entry first, then the RC beta's notes it is built on, and doesn't
// claim to match an earlier build
it('shows its own notes, then the RC beta notes, for a test build that has an entry', () => {
  mockReleaseNotes = [
    {version: '100.0.0', groups: [{title: 'Collaboration', items: [{text: 'Test build highlight', commit: 'ddd'}]}]},
    ...RELEASES,
  ];
  const root = renderAbout('100.0.0');
  const modalText = getModalText(root);
  expect(modalText).not.toContain('All new features are the same');
  expect(modalText).toContain('The changes also in the 2.33.2 beta are reflected here too.');
  expect(modalText.indexOf('Test build highlight')).toBeLessThan(modalText.indexOf('2.33.2 beta'));
  expect(modalText.indexOf('2.33.2 beta')).toBeLessThan(modalText.indexOf('Patch highlight'));
  expect(modalText).toContain('Minor highlight');
  expect(modalText).not.toContain('Older highlight');
});

// A test build with no entry of its own borrows the newest release's notes, with no separate RC beta section
it('shows no RC beta line for a test build without an entry', () => {
  expect(getModalText(renderAbout('100.0.0'))).not.toContain('beta are reflected');
});
