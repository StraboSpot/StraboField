import {Platform} from 'react-native';

import AsyncStorage from '@react-native-async-storage/async-storage';
import {combineReducers, configureStore} from '@reduxjs/toolkit';
import {createLogger} from 'redux-logger';
import {createMigrate, persistReducer, persistStore} from 'redux-persist';
import autoMergeLevel2 from 'redux-persist/lib/stateReconciler/autoMergeLevel2';

import listenerMiddleware from './listenerMiddleware';
import propagateModifiedTimestamps from './propagateModifiedTimestamps';
import compassSlice from '../modules/compass/compass.slice';
import connectionsSlice from '../modules/connections/connections.slice';
import homeSlice from '../modules/home/home.slice';
import mainMenuSlice from '../modules/main-menu-panel/mainMenuPanel.slice';
import mapsSlice from '../modules/maps/maps.slice';
import offlineMapsSlice from '../modules/maps/offline-maps/offlineMaps.slice';
import notebookSlice, {migrateMemosPageKey} from '../modules/notebook-panel/notebook.slice';
import projectSlice, {migrateMemoTimestamps} from '../modules/project/projects.slice';
import spotsSlice from '../modules/spots/spots.slice';
import userSlice from '../modules/user/userProfile.slice';

const migrations = {
  1: state => ({
    ...state,
    user: {
      ...state.user,
      macrostrat: state.user?.macrostrat ?? {
        token: null,
        expires: null,
        checkedInSpotIds: [],
      },
    },
  }),
  // IGSNs are minted on strabospot.org now, so the app no longer keeps SESAR credentials
  2: (state) => {
    const {orcidToken, sesar, ...user} = state.user ?? {};
    return {...state, user: user};
  },
};

// Redux Persist
export const persistConfig = {
  key: 'root',
  version: 2,
  storage: AsyncStorage,
  blacklist: [
    'compass',
    'connections',
    'home',
    'mainMenu',
    'map',
    'notebook',
    'project',
    'spot',
  ],
  migrate: createMigrate(migrations, {debug: false}),
  stateReconciler: autoMergeLevel2,
  timeout: null,
};

const connectionsConfig = {
  key: 'connections',
  storage: AsyncStorage,
  blacklist: ['imageUploadProgress', 'incomingChanges', 'isAutoSaving', 'isAutoSyncing', 'isForceOffline',
    'isManualSyncRequested', 'isSyncAfterEditsRequested', 'isTransferringImages', 'nextAutoSaveTime', 'nextAutoSyncTime',
    'projectSaveStatus', 'spotsUploadedTimestamp'],
  timeout: null,
};

const compassConfig = {
  key: 'compass',
  storage: AsyncStorage,
  blacklist: ['measurements'],
  timeout: null,
};

const homeConfig = {
  key: 'home',
  storage: AsyncStorage,
  blacklist: [
    'imageProgress',
    'isBackupModalVisible',
    'isImageModalVisible',
    'isMainMenuPanelVisible',
    'isOfflineMapModalVisible',
    'isProgressModalVisible',
    'isProjectLoadSelectionModalVisible',
    'isProjectLoadStatus',
    'projectDownload',
    'isSessionExpiredModalVisible',
    'isStatusMessagesModalVisible',
    'isSyncConflictModalVisible',
    'isUploadModalVisible',
    'isUploadProgressModalVisible',
    'loading',
    'messageModal',
    'modalValues',
    'activeModal',
    'pendingModal',
    'offlineMapToSaveId',
    'statusMessageModalTitle',
    'statusMessages',
    'unsavedEditIds',
  ],
  timeout: null,
};

// The Memos page's key changed from 'reports' to 'memos', so a device with the page turned on keeps it on. Like the
// project migration below, this must not throw, or redux-persist rehydrates the slice as undefined.
const notebookMigrations = {
  1: (state) => {
    try {
      if (!Array.isArray(state?.notebookPagesOn)) return state;
      return {...state, notebookPagesOn: migrateMemosPageKey(state.notebookPagesOn)};
    }
    catch (err) {
      console.error('Could not rename the Memos page key on the stored notebook pages.', err);
      return state;
    }
  },
};

const notebookConfig = {
  key: 'notebook',
  version: 1,
  storage: AsyncStorage,
  blacklist: [
    'isNotebookPanelVisible',
    'requestedSampleDetailTab',
    'visibleNotebookPagesStack',
  ],
  migrate: createMigrate(notebookMigrations, {debug: false}),
  timeout: null,
};

const mainMenuConfig = {
  key: 'mainMenu',
  storage: AsyncStorage,
  blacklist: [
    'isSidePanelVisible',
    'mainMenuPageVisible',
    'sidePanelView',
  ],
  timeout: null,
};

const mapConfig = {
  key: 'map',
  storage: AsyncStorage,
  timeout: null,
  blacklist: [
    'freehandFeatureCoords',
    'isMapEditing',
    'isMapExtentFilterActive',
    'selectedCustomMapToEdit',
    'vertexEndCoords',
    'vertexStartCoords',
  ],
};

// A web browser saved the project and its Spots before the web sent its changes through the sync too, so the copy
// there has no record of what went up: each change was sent as it was made, but every dataset changed looks unsent.
// Kept, it would be merged with the server's copy and show conflicts for changes already there, so it starts empty,
// and the project is downloaded again as it always was before. Once, as what is saved from then on is a later version.
const dropWebSaveFromBeforeSync = state => (Platform.OS === 'web' ? {} : state);

// A project restored from the device bypasses normalizeProject, so memos are renamed here instead. This must
// not throw: redux-persist answers a failed migration by rehydrating the slice with undefined, and on this app
// the device copy is the source of truth, so that loses the project - silently, since it only logs the error
// outside production. Handing back the untouched state costs nothing by comparison; memos then sort by a
// field they do not have yet until each is next saved, which writes the new name anyway.
export const projectMigrations = {
  1: (state) => {
    try {
      const memos = state?.project?.reports;
      if (!Array.isArray(memos)) return state;
      return {...state, project: {...state.project, reports: migrateMemoTimestamps(memos)}};
    }
    catch (err) {
      console.error('Could not rename memo timestamps on the stored project.', err);
      return state;
    }
  },
  // The upload now asks the server which image files are older, so the list of redrawn images is no longer kept
  2: ({changedImageIds, ...state}) => state,
  3: dropWebSaveFromBeforeSync,
  // What the server is expected to have of a Spot changed here was kept in two lists, its timestamp and its copy. A copy
  // other than the one the timestamp is of isn't the server's, so it isn't kept.
  4: ({baseSpots, expectedServerTimestamps, ...state}) => {
    if (!expectedServerTimestamps) return state;
    const spots = Object.entries(expectedServerTimestamps.spots || {}).map(([spotId, timestamp]) => {
      const spot = baseSpots?.[spotId];
      const isServerCopy = !!spot && spot.properties?.modified_timestamp === timestamp;
      return [spotId, {modified_timestamp: timestamp, ...(isServerCopy && {spot: spot})}];
    });
    return {...state, expectedServerCopies: {spots: Object.fromEntries(spots)}};
  },
};

const projectConfig = {
  key: 'project',
  version: 4,
  storage: AsyncStorage,
  blacklist: ['isImageTransferring'],
  migrate: createMigrate(projectMigrations, {debug: false}),
  timeout: null,
};

export const spotsMigrations = {
  1: dropWebSaveFromBeforeSync,
};

const spotsConfig = {
  key: 'spot',
  version: 1,
  storage: AsyncStorage,
  blacklist: ['selectedAttributes'],
  migrate: createMigrate(spotsMigrations, {debug: false}),
  timeout: null,
};

const loggerMiddleware = createLogger({
  predicate: () => process.env.NODE_ENV === 'development',
  collapsed: (getState, action, logEntry) => !logEntry.error,
});

const combinedReducers = combineReducers({
  compass: persistReducer(compassConfig, compassSlice),
  connections: persistReducer(connectionsConfig, connectionsSlice),
  home: persistReducer(homeConfig, homeSlice),
  mainMenu: persistReducer(mainMenuConfig, mainMenuSlice),
  map: persistReducer(mapConfig, mapsSlice),
  notebook: persistReducer(notebookConfig, notebookSlice),
  offlineMap: offlineMapsSlice,
  project: persistReducer(projectConfig, projectSlice),
  spot: persistReducer(spotsConfig, spotsSlice),
  user: userSlice,
});

const rootReducer = propagateModifiedTimestamps(combinedReducers);

const persistedReducer = persistReducer(persistConfig, rootReducer);

const defaultMiddlewareOptions = {
  immutableCheck: false,
  serializableCheck: false,
  // serializableCheck: {
  //   ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
  //   warnAfter: 60,
  // },
};

const store = configureStore({
  reducer: persistedReducer,
  middleware: getDefaultMiddleware => __DEV__
    ? getDefaultMiddleware(defaultMiddlewareOptions).concat(loggerMiddleware, listenerMiddleware.middleware)
    : getDefaultMiddleware(defaultMiddlewareOptions).concat(listenerMiddleware.middleware),
});

let persistor = persistStore(store);

// Expose the store on global in dev so it can be inspected/dispatched from the debugger console
// (e.g. store.dispatch(...)). No-op in release builds.
if (__DEV__) global.store = store;

export {store, persistor};
