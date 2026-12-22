import {useDispatch} from 'react-redux';

import {
  getPartValue,
  isSamePart,
  PROJECT_PART,
  PROJECT_PART_FIELDS,
  setPartValue,
} from '../../../services/files/projectMerge.helpers';
import {getNewUUID} from '../../../shared/helpers';
import {store} from '../../../store/ConfigureStore';
import {setConflictedProjectParts} from '../../connections/connections.slice';
import {getCustomMapsAfterChange} from '../../maps/custom-maps/customMaps.helpers';
import {addedCustomMapsFromBackup} from '../../maps/maps.slice';
import {recordedProjectFieldChange, updatedProject} from '../projects.slice';

// Added to the name of this device's copy when both are kept
const COPY_SUFFIX = ' (copy)';

// This device's copy of an item, made a new item to keep beside the server's: a new id and its name marked as a copy.
// A daily note is told apart by its date, so the copy takes the same date a second later.
const makeCopy = (part, item) => {
  if (part.type === PROJECT_PART.DAILY_NOTE) {
    return {...item, date: new Date(new Date(item.date).getTime() + 1000).toISOString()};
  }
  const nameKey = part.type === PROJECT_PART.MEMO ? 'subject' : 'name';
  const copy = {...item, id: getNewUUID(), [nameKey]: (item[nameKey] || '') + COPY_SUFFIX};
  return part.type === PROJECT_PART.TEMPLATE ? copy : {...copy, modified_timestamp: Date.now()};
};

// The user's choice for a part of the project changed on both this device and the server, given as
// connections.conflictedProjectParts holds it. Each choice is saved as a change made here, so the project's timestamp
// moves and the next sync sends it, which is how other devices find it. It works offline.
const useProjectConflicts = () => {
  /* Data Hooks */

  const dispatch = useDispatch();

  /* Internal Functions */

  // Saves the part's field as chooseValue leaves the project, and takes the part off the conflicts. The field is saved
  // as a new copy, so it counts as a change even when its value is this device's already. What the choice deletes or
  // puts back is recorded from the server's value too, as the server deleted what it lacks and keeps it out until it
  // forgets the delete.
  const saveChoice = (part, chooseValue) => {
    const {connections, map, project: {project}} = store.getState();
    const field = PROJECT_PART_FIELDS[part.type];
    const value = chooseValue(project)[field];
    // The maps shown are a copy of the project's
    if (part.type === PROJECT_PART.CUSTOM_MAP) {
      dispatch(addedCustomMapsFromBackup(getCustomMapsAfterChange(map.customMaps,
        {databaseEndpoint: connections.databaseEndpoint, mapsAfter: value, mapsBefore: project.other_maps})));
    }
    dispatch(recordedProjectFieldChange(
      {field: field, valueAfter: value, valueBefore: setPartValue(project, part, part.server)[field]}));
    dispatch(updatedProject({field: field, value: Array.isArray(value) ? [...value] : {...value}}));
    dispatch(setConflictedProjectParts(connections.conflictedProjectParts.filter(other => !isSamePart(other, part))));
  };

  /* Exported Functions */

  // The server's copy stays, and this device's goes beside it as a new item
  const keepBothParts = part => saveChoice(part, (project) => {
    const deviceItem = getPartValue(project, part);
    const copy = makeCopy(part, deviceItem);
    const copyPart = {...part, id: part.type === PROJECT_PART.DAILY_NOTE ? copy.date : copy.id};
    return setPartValue(setPartValue(project, part, part.server), copyPart, copy);
  });

  // This device's value goes up over the server's
  const keepDevicePart = part => saveChoice(part, project => project);

  // The server's value replaces this device's, or, deleted there, the part is deleted here too
  const keepServerPart = part => saveChoice(part, project => setPartValue(project, part, part.server));

  return {
    keepBothParts,
    keepDevicePart,
    keepServerPart,
  };
};

export default useProjectConflicts;
