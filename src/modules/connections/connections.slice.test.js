import connectionsReducer, {
  openedProjectFromDevice,
  preparedWholeProjectUpload,
  setLastSyncedProject,
} from './connections.slice';

const project = {description: {project_name: 'Ridge'}, id: 1, modified_timestamp: 7};
const synced = connectionsReducer(undefined, setLastSyncedProject(project));

it('keeps the project last synced as the base, with its timestamp', () => {
  expect(synced.lastSyncedProject).toBe(project);
  expect(synced.lastSyncedProjectTimestamp).toBe(7);
});

// With nothing to say what the server had, the next merge takes the path for a project with no base
it.each([
  ['opened from the device', openedProjectFromDevice({})],
  ['prepared to go up whole', preparedWholeProjectUpload()],
])('drops the base of a project %s', (_, action) => {
  const state = connectionsReducer(synced, action);
  expect(state.lastSyncedProject).toBeNull();
  expect(state.lastSyncedProjectTimestamp).toBeNull();
});
