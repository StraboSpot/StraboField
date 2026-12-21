import React from 'react';

import ReactTestRenderer from 'react-test-renderer';

import ReloadProjectButton, {RELOAD_PROJECT_TEXT} from './ReloadProjectButton';

const mockInitializeDownload = jest.fn();
let mockState;
let mockIsConnectionAvailable;

jest.mock('react-redux', () => ({useSelector: selector => selector(mockState)}));
jest.mock('@rn-vui/base', () => ({Icon: (props) => {
  const {View} = require('react-native');
  return <View {...props}/>;
}}));
jest.mock('../../../services/files/useDownload', () => () => ({initializeDownload: mockInitializeDownload}));
jest.mock('../../connections/useConnectionStatus', () => () => mockIsConnectionAvailable);
jest.mock('./ConfirmOverwriteModal', () => (props) => {
  const {View} = require('react-native');
  return <View testID={'confirm-overwrite-modal'} {...props}/>;
});

const project = {id: 1, description: {project_name: 'Field Trip'}, modified_timestamp: 1};

describe('ReloadProjectButton', () => {
  let closeMainMenuPanel;
  let closeNotebookPanel;

  const render = () => {
    let renderer;
    ReactTestRenderer.act(() => {
      renderer = ReactTestRenderer.create(
        <ReloadProjectButton closeMainMenuPanel={closeMainMenuPanel} closeNotebookPanel={closeNotebookPanel}/>,
      );
    });
    return renderer;
  };

  const findByTestId = (renderer, testID) => renderer.root.findAll(node => node.props.testID === testID
    && typeof node.type !== 'string');

  beforeEach(() => {
    mockState = {project: {project}, user: {encoded_login: 'abc'}};
    mockIsConnectionAvailable = true;
    mockInitializeDownload.mockReset();
    closeMainMenuPanel = jest.fn();
    closeNotebookPanel = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['no project is open', () => (mockState.project.project = {})],
    ['the user is not logged in', () => (mockState.user.encoded_login = null)],
    ['there is no connection', () => (mockIsConnectionAvailable = false)],
  ])('is hidden when %s', (_, setUp) => {
    setUp();
    expect(render().toJSON()).toBeNull();
  });

  it('asks before reloading and does not download until confirmed', () => {
    const renderer = render();
    expect(findByTestId(renderer, 'confirm-overwrite-modal')).toHaveLength(0);
    ReactTestRenderer.act(() => findByTestId(renderer, 'reload-project-button')[0].props.onPress());
    const modal = findByTestId(renderer, 'confirm-overwrite-modal')[0];
    expect(modal.props.textOverride).toBe(RELOAD_PROJECT_TEXT);
    expect(modal.props.project).toBe(project);
    expect(mockInitializeDownload).not.toHaveBeenCalled();
  });

  it('downloads the open project and closes the menu once confirmed', async () => {
    mockInitializeDownload.mockResolvedValue(true);
    const renderer = render();
    ReactTestRenderer.act(() => findByTestId(renderer, 'reload-project-button')[0].props.onPress());
    await ReactTestRenderer.act(async () => findByTestId(renderer, 'confirm-overwrite-modal')[0].props.loadProject());
    expect(mockInitializeDownload).toHaveBeenCalledWith(project);
    expect(closeNotebookPanel).toHaveBeenCalled();
    expect(closeMainMenuPanel).toHaveBeenCalled();
    expect(findByTestId(renderer, 'confirm-overwrite-modal')).toHaveLength(0);
  });

  it('leaves the menu open when the download is cancelled or fails', async () => {
    const renderer = render();
    for (const outcome of [() => mockInitializeDownload.mockResolvedValueOnce(false),
      () => mockInitializeDownload.mockRejectedValueOnce(new Error('offline'))]) {
      outcome();
      ReactTestRenderer.act(() => findByTestId(renderer, 'reload-project-button')[0].props.onPress());
      await ReactTestRenderer.act(async () => findByTestId(renderer, 'confirm-overwrite-modal')[0].props.loadProject());
    }
    expect(mockInitializeDownload).toHaveBeenCalledTimes(2);
    expect(closeMainMenuPanel).not.toHaveBeenCalled();
  });
});
