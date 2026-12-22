import homeReducer, {openedProjectLoadStatusModal, setIsStatusMessagesModalVisible} from './home.slice';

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
