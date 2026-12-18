import homeReducer, {
  finishedProjectDownloadStep,
  openedProjectLoadStatusModal,
  setIsStatusMessagesModalVisible,
} from './home.slice';

const reduce = (...actions) => actions.reduce(homeReducer, homeReducer(undefined, {type: 'init'}));

describe('whether the status modal is for a project load', () => {
  it('is set by opening it for one, which starts its loading', () => {
    const state = reduce(openedProjectLoadStatusModal());
    expect(state.isStatusMessagesModalVisible).toBe(true);
    expect(state.isProjectLoadStatus).toBe(true);
    expect(state.loading.modal).toBe(true);
  });

  it('is kept while the modal closes', () => {
    const state = reduce(openedProjectLoadStatusModal(), setIsStatusMessagesModalVisible(false));
    expect(state.isStatusMessagesModalVisible).toBe(false);
    expect(state.isProjectLoadStatus).toBe(true);
  });

  it('is cleared by opening the modal for anything else', () => {
    const state = reduce(
      openedProjectLoadStatusModal(),
      setIsStatusMessagesModalVisible(false),
      setIsStatusMessagesModalVisible(true),
    );
    expect(state.isStatusMessagesModalVisible).toBe(true);
    expect(state.isProjectLoadStatus).toBe(false);
  });
});

describe('a project download shown in the status modal', () => {
  it('records each step as it ends', () => {
    const state = reduce(openedProjectLoadStatusModal({isDownload: true}), finishedProjectDownloadStep('project'));
    expect(state.projectDownload.doneStepKeys).toEqual(['project']);
  });

  it('is not set by any other project load', () => {
    expect(reduce(openedProjectLoadStatusModal()).projectDownload).toBeNull();
  });

  it('is cleared by opening the modal for anything else', () => {
    const state = reduce(openedProjectLoadStatusModal({isDownload: true}), setIsStatusMessagesModalVisible(true));
    expect(state.projectDownload).toBeNull();
  });
});
