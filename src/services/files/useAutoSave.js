import {useEffect} from 'react';

import {useDispatch, useSelector} from 'react-redux';

import {clearLocalSaveNeeded, setAutoSaving, setNextAutoSaveTime} from '../../modules/connections/connections.slice';
import {
  stripMapboxTokenFromCustomMaps,
  stripMapboxTokenFromProject,
} from '../../modules/maps/custom-maps/customMaps.helpers';
import {isEmpty} from '../../shared/helpers';
import {store} from '../../store/ConfigureStore';
import useDevice from '../device/useDevice';

export const isAutoSaveNeeded = () => {
  const {connections, project: projectDb} = store.getState();
  return connections.isLocalSaveNeeded && !isEmpty(projectDb.project);
};

// Saves the open project to the device if it has changed since the last save. Upload, download, opening a project
// and starting a new one run it first, whatever the auto-save frequency, so nothing replaces changes that exist
// nowhere else. keepFileName is a save about to be opened, so making this one never prunes it.
export const useAutoSaveNow = () => {
  const dispatch = useDispatch();
  const {pruneOldProjectSaves, saveProjectToDevice} = useDevice();

  const autoSaveNow = async ({keepFileName} = {}) => {
    if (!isAutoSaveNeeded()) return {hasFailed: false, hasSaved: false};
    const {map, project: projectDb, spot} = store.getState();
    try {
      dispatch(setAutoSaving(true));
      const snapshot = {
        mapNamesDb: {},
        mapTilesDb: {},
        otherMapsDb: stripMapboxTokenFromCustomMaps(map.customMaps),
        projectDb: {...projectDb, project: stripMapboxTokenFromProject(projectDb.project)},
        spotsDb: spot.spots,
      };
      const savedFileName = await saveProjectToDevice(snapshot);
      await pruneOldProjectSaves(savedFileName, keepFileName);
      dispatch(clearLocalSaveNeeded());
      console.log('Auto save complete. Spots:', Object.keys(spot.spots).length,
        'Custom maps:', Object.keys(map.customMaps).length);
      return {hasFailed: false, hasSaved: true};
    }
    catch (err) {
      console.error('Auto save failed:', err);
      return {hasFailed: true, hasSaved: false};
    }
    finally {
      dispatch(setAutoSaving(false));
    }
  };

  return {autoSaveNow};
};

const useAutoSave = () => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const nextAutoSaveTime = useSelector(state => state.connections.nextAutoSaveTime);
  const saveFrequency = useSelector(state => state.connections.backupFrequency?.save);

  const {autoSaveNow} = useAutoSaveNow();

  /* Internal Functions */

  const SAVE_INTERVAL_MS = saveFrequency * 60 * 1000;

  /* Side Effects */

  useEffect(() => {
    console.log('Auto Save interval set (ms):', SAVE_INTERVAL_MS);
    dispatch(setNextAutoSaveTime(SAVE_INTERVAL_MS ? Date.now() + SAVE_INTERVAL_MS : null));
  }, [saveFrequency]);

  useEffect(() => {
    if (!nextAutoSaveTime) return;
    const delay = Math.max(0, nextAutoSaveTime - Date.now());
    const timer = setTimeout(async () => {
      await autoSaveNow();
      dispatch(setNextAutoSaveTime(SAVE_INTERVAL_MS ? Date.now() + SAVE_INTERVAL_MS : null));
    }, delay);
    return () => clearTimeout(timer);
  }, [nextAutoSaveTime]);
};

export default useAutoSave;
