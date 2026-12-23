import {Platform} from 'react-native';

import {createMigrate} from 'redux-persist';

import {projectMigrations, spotsMigrations} from './ConfigureStore';

// Run as redux-persist runs them when it loads what was saved, up to the version the app saves now
const migrateProject = state => createMigrate(projectMigrations)(state, 4);
const migrateSpots = state => createMigrate(spotsMigrations)(state, 1);

const savedProject = version => ({
  _persist: {rehydrated: true, version: version},
  datasets: {12: {id: 12, modified_timestamp: 5}},
  project: {id: 42, modified_timestamp: 5},
});
// The Spots were saved with no version until the web sent its changes through the sync
const savedSpots = {_persist: {rehydrated: true}, spots: {7: {properties: {id: 7}}}};

afterEach(() => jest.restoreAllMocks());

// The web sent each change as it was made, keeping nothing to say so, so what it saved then looks unsent
describe('a web save from before the web sent its changes through the sync', () => {
  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'web'));

  it('starts the project empty, so it is downloaded again', async () => {
    expect(await migrateProject(savedProject(2))).toEqual({});
  });

  it('starts the Spots empty, so none are left beside the ones downloaded', async () => {
    expect(await migrateSpots(savedSpots)).toEqual({});
  });

  it('keeps a project saved since, with its changes not yet sent', async () => {
    expect(await migrateProject(savedProject(3))).toEqual(savedProject(3));
  });
});

// A Spot edited but not sent would look unchanged without its record, and the server's copy would replace it
it('keeps the record of each Spot changed on a device, from when its copy was kept apart', async () => {
  const spot = {properties: {id: 7, modified_timestamp: 3}};
  const saved = {
    ...savedProject(3),
    baseSpots: {7: spot, 10: spot},
    expectedServerTimestamps: {spots: {7: 3, 8: 2, 9: null, 10: 4}},
  };
  const spots = {
    7: {modified_timestamp: 3, spot: spot},
    8: {modified_timestamp: 2},  // Its copy wasn't known to be the server's
    9: {modified_timestamp: null},  // Made here
    10: {modified_timestamp: 4},  // Its copy is of another time
  };
  expect(await migrateProject(saved)).toEqual({...savedProject(3), expectedServerCopies: {spots: spots}});
});

// A device kept its sync state all along
it('keeps what a device saved before then', async () => {
  expect(await migrateProject(savedProject(2))).toEqual(savedProject(2));
  expect(await migrateSpots(savedSpots)).toEqual(savedSpots);
});
