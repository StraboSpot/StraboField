// Pure rules for merging the project record when it changed both on this device and on the server since the last
// sync. The server overwrites the project with whatever copy it is sent, so the device merges the two first, using the
// project as it was at the last sync (the base) to tell which side changed what. Like the Spot-by-Spot merge, these
// functions only classify: the hooks own the I/O and dispatching.

import {
  getActiveTemplateList,
  getIsTemplateInUse,
  getTemplateKeys,
  getTemplateList,
  setActiveTemplateList,
  setIsTemplateInUse,
  setTemplateList,
} from '../../modules/templates/templates.helpers';
import {isEmpty, isEqual} from '../../shared/helpers';

// The parts of the project a conflict can be about, each the smallest part with its own meaning to the user
export const PROJECT_PART = {
  CUSTOM_MAP: 'customMap',
  DAILY_NOTE: 'dailyNote',
  DESCRIPTION: 'description',
  MEMO: 'memo',
  PREFERENCE: 'preference',
  TAG: 'tag',
  TEMPLATE: 'template',
  TEMPLATES_ACTIVE: 'templatesActive',
  TEMPLATES_IN_USE: 'templatesInUse',
};

// The parts both copies of can be kept, as a second item beside the server's
export const KEEP_BOTH_PART_TYPES = [PROJECT_PART.DAILY_NOTE, PROJECT_PART.MEMO, PROJECT_PART.TAG, PROJECT_PART.TEMPLATE];

const DAILY_NOTES_KEY = 'daily_setup';
const DECLINATION_KEY = 'magnetic_declination';
// Moved by every new Spot or sample, so changed on both sides whenever two people collect
const NAMING_COUNTER_KEYS = ['starting_number_for_spot', 'starting_sample_number'];

// One value three ways. Changed on one side only takes that side's; changed on both, differently, is a conflict, which
// keeps this device's until the user chooses. Undefined is a value that isn't there: never made, or deleted. With no
// base, which side changed can't be told, so a value on one side only is kept, as nothing is deleted on a guess, and
// any other difference is a conflict. isSame says whether two of the values are the same.
export const mergeValue = ({base, device, isBaseKnown, isSame = isEqual, server}) => {
  if (isSame(device, server)) return {value: device};
  if (isBaseKnown) {
    if (isSame(device, base)) return {value: server};
    if (isSame(server, base)) return {value: device};
  }
  else if (device === undefined || server === undefined) return {value: device ?? server};
  return {isConflict: true, value: device};
};

// The naming counters: a conflict takes the higher number, so neither device gives a name the other already used. One
// side lowering its own, as deleting the last Spot made does, still counts when the other side didn't move.
const mergeCounter = (values) => {
  const result = mergeValue(values);
  if (!result.isConflict) return result;
  const {device, server} = values;
  if (device === undefined || server === undefined) return {value: device ?? server};
  return {value: Number(server) > Number(device) ? server : device};
};

// Ids or names kept in a set, as the Spots in a tag: one added on either side is kept, one removed on either side is
// removed. With no base, nothing is known removed, so all are kept. In this device's order, the server's new ones after.
export const mergeIdSet = ({base = [], device = [], isBaseKnown, server = []}) => {
  const [baseIds, deviceIds, serverIds] = [base, device, server].map(ids => new Set(ids.map(String)));
  const ids = [...device, ...server.filter(id => !deviceIds.has(String(id)))];
  if (!isBaseKnown) return ids;
  return ids.filter(id => !baseIds.has(String(id)) || (deviceIds.has(String(id)) && serverIds.has(String(id))));
};

// An object's keys, each merged as one value: the description's fields, the preferences
export const mergeKeys = ({base, device, isBaseKnown, mergeKey = mergeValue, onConflict, server, skippedKeys = []}) => {
  const merged = {};
  new Set([...Object.keys(device || {}), ...Object.keys(server || {})]).forEach((key) => {
    if (skippedKeys.includes(key)) return;
    const values = {base: base?.[key], device: device?.[key], server: server?.[key]};
    const result = mergeKey({...values, isBaseKnown, key});
    if (result.isConflict) onConflict({key, ...values});
    if (result.value !== undefined) merged[key] = result.value;
  });
  return merged;
};

// A list of items told apart by getKey (an id, a daily note's date), each merged as one value unless mergeItem says
// otherwise. In this device's order, with the server's new ones after.
export const mergeList = ({base, device, getKey, isBaseKnown, mergeItem = mergeValue, onConflict, server}) => {
  const byKey = items => new Map((items || []).map(item => [String(getKey(item)), item]));
  const baseItems = byKey(base);
  const deviceItems = byKey(device);
  const serverItems = byKey(server);
  const merged = [];
  new Set([...deviceItems.keys(), ...serverItems.keys(), ...baseItems.keys()]).forEach((key) => {
    const values = {base: baseItems.get(key), device: deviceItems.get(key), server: serverItems.get(key)};
    const result = mergeItem({...values, isBaseKnown});
    if (result.isConflict) onConflict({id: getKey(values.device ?? values.server ?? values.base), ...values});
    if (result.value !== undefined) merged.push(result.value);
  });
  return merged;
};

// A memo's own content, to tell whether two copies are the same: not when it was last changed, nor its empty lists, as
// the server adds one for its comments that a memo made here doesn't have
const getMemoContent = memo => memo && Object.fromEntries(Object.entries(memo).filter(
  ([key, value]) => key !== 'modified_timestamp' && !(Array.isArray(value) && isEmpty(value))));

const isSameMemo = (a, b) => isEqual(getMemoContent(a), getMemoContent(b));

// A memo merges whole. One the same on both sides is taken as the server has it, so nothing is left to send.
const mergeMemo = ({device, server, ...values}) => (device && server && isSameMemo(device, server) ? {value: server}
  : mergeValue({...values, device, isSame: isSameMemo, server}));

// A tag on both sides merges its Spots as a set and the rest of it as one value, so two people tagging different
// Spots never conflict. Only its own fields (name, type and the rest) changed on both sides are a conflict. On one
// side only, or deleted on one and changed on the other, it is merged whole.
const mergeTag = ({base, device, isBaseKnown, server}) => {
  if (!device || !server) return mergeValue({base, device, isBaseKnown, server});
  const isTagBaseKnown = isBaseKnown && !!base;
  const getOwnFields = ({modified_timestamp, spots, ...ownFields}) => ownFields;
  const ownFields = mergeValue({
    base: base && getOwnFields(base),
    device: getOwnFields(device),
    isBaseKnown: isTagBaseKnown,
    server: getOwnFields(server),
  });
  if (ownFields.isConflict) return {isConflict: true, value: device};
  const tag = {...ownFields.value};
  if (device.spots || server.spots) {
    tag.spots = mergeIdSet({base: base?.spots, device: device.spots, isBaseKnown: isTagBaseKnown, server: server.spots});
  }
  const timestamps = [device.modified_timestamp, server.modified_timestamp].filter(timestamp => timestamp != null);
  if (timestamps.length) tag.modified_timestamp = Math.max(...timestamps);
  return {value: tag};
};

// The description's fields merge one by one, its daily notes one by one by date. This device's magnetic declination
// always wins: the compass sets it from where the device is, so another device's is never the right one here.
const mergeDescription = ({base, device, isBaseKnown, onConflict, server}) => {
  const description = mergeKeys({
    base, device, isBaseKnown, server,
    onConflict: conflict => onConflict({type: PROJECT_PART.DESCRIPTION, ...conflict}),
    skippedKeys: [DAILY_NOTES_KEY, DECLINATION_KEY],
  });
  const declination = device?.[DECLINATION_KEY] ?? server?.[DECLINATION_KEY];
  if (declination !== undefined) description[DECLINATION_KEY] = declination;
  const dailyNotes = mergeList({
    base: base?.[DAILY_NOTES_KEY],
    device: device?.[DAILY_NOTES_KEY],
    getKey: note => note.date,
    isBaseKnown,
    onConflict: conflict => onConflict({type: PROJECT_PART.DAILY_NOTE, ...conflict}),
    server: server?.[DAILY_NOTES_KEY],
  });
  // An empty list is left out, as deleting the last note does
  if (dailyNotes.length) description[DAILY_NOTES_KEY] = dailyNotes;
  return description;
};

// Each kind of template merges its templates one by one by id, and which are turned on and whether templates are in use
// as one value each: all three are shared by the whole team. The active ones are full copies of templates, so they are
// compared by id and copied again from the merged templates, leaving out any no longer there.
const mergeTemplates = ({base, device, isBaseKnown, onConflict, server}) => {
  const templates = {};
  const getActiveIds = (templatesOf, key) => getActiveTemplateList(templatesOf, key)?.map(template => template.id);
  new Set([...getTemplateKeys(device), ...getTemplateKeys(server), ...getTemplateKeys(base)]).forEach((key) => {
    const list = mergeList({
      base: getTemplateList(base, key),
      device: getTemplateList(device, key),
      getKey: template => template.id,
      isBaseKnown,
      onConflict: conflict => onConflict({templateKey: key, type: PROJECT_PART.TEMPLATE, ...conflict}),
      server: getTemplateList(server, key),
    });
    const activeIds = mergeValue({
      base: getActiveIds(base, key), device: getActiveIds(device, key), isBaseKnown, server: getActiveIds(server, key),
    });
    if (activeIds.isConflict) {
      onConflict({
        base: getActiveTemplateList(base, key),
        device: getActiveTemplateList(device, key),
        server: getActiveTemplateList(server, key),
        templateKey: key,
        type: PROJECT_PART.TEMPLATES_ACTIVE,
      });
    }
    const isInUseValues = {
      base: getIsTemplateInUse(base, key), device: getIsTemplateInUse(device, key), server: getIsTemplateInUse(server, key),
    };
    const isInUse = mergeValue({...isInUseValues, isBaseKnown});
    if (isInUse.isConflict) onConflict({templateKey: key, type: PROJECT_PART.TEMPLATES_IN_USE, ...isInUseValues});
    const isKeyOnEitherSide = getTemplateList(device, key) || getTemplateList(server, key);
    if (!isKeyOnEitherSide) return;
    setTemplateList(templates, key, list);
    if (activeIds.value !== undefined) {
      setActiveTemplateList(templates, key, activeIds.value
        .map(id => list.find(template => template.id === id)).filter(Boolean));
    }
    if (isInUse.value !== undefined) setIsTemplateInUse(templates, key, isInUse.value);
  });
  return templates;
};

// The project field each kind of part is in, which a change to the part is saved as
export const PROJECT_PART_FIELDS = {
  [PROJECT_PART.CUSTOM_MAP]: 'other_maps',
  [PROJECT_PART.DAILY_NOTE]: 'description',
  [PROJECT_PART.DESCRIPTION]: 'description',
  [PROJECT_PART.MEMO]: 'reports',
  [PROJECT_PART.PREFERENCE]: 'preferences',
  [PROJECT_PART.TAG]: 'tags',
  [PROJECT_PART.TEMPLATE]: 'templates',
  [PROJECT_PART.TEMPLATES_ACTIVE]: 'templates',
  [PROJECT_PART.TEMPLATES_IN_USE]: 'templates',
};

// The parts that are one key of their field, and those kept in the templates
const KEYED_PART_TYPES = [PROJECT_PART.DESCRIPTION, PROJECT_PART.PREFERENCE];
const TEMPLATE_PART_TYPES = [PROJECT_PART.TEMPLATE, PROJECT_PART.TEMPLATES_ACTIVE, PROJECT_PART.TEMPLATES_IN_USE];

// The parts kept in a list, by how an item is told apart, and the list as it is in the field
const LIST_PARTS = {
  [PROJECT_PART.CUSTOM_MAP]: {getKey: item => item.id, getList: field => field},
  [PROJECT_PART.DAILY_NOTE]: {getKey: note => note.date, getList: description => description?.[DAILY_NOTES_KEY]},
  [PROJECT_PART.MEMO]: {getKey: item => item.id, getList: field => field},
  [PROJECT_PART.TAG]: {getKey: item => item.id, getList: field => field},
};

// The list with the item keyed id set to value: replaced where it is, added at the end where it isn't, and taken out for
// an undefined value
const setListItem = (list = [], getKey, id, value) => {
  const isItem = item => String(getKey(item)) === String(id);
  if (value === undefined) return list.filter(item => !isItem(item));
  return list.some(isItem) ? list.map(item => (isItem(item) ? value : item)) : [...list, value];
};

// Whether two conflicts are about the same part of the project
export const isSamePart = (part, otherPart) => part.type === otherPart.type && part.key === otherPart.key
  && String(part.id) === String(otherPart.id) && part.templateKey === otherPart.templateKey;

// The value of a part (a conflict's type and what it is: key, id, templateKey) in a project, undefined where it has none
export const getPartValue = (project, part) => {
  const field = project?.[PROJECT_PART_FIELDS[part.type]];
  if (KEYED_PART_TYPES.includes(part.type)) return field?.[part.key];
  if (part.type === PROJECT_PART.TEMPLATE) {
    return getTemplateList(field, part.templateKey)?.find(template => String(template.id) === String(part.id));
  }
  if (part.type === PROJECT_PART.TEMPLATES_ACTIVE) return getActiveTemplateList(field, part.templateKey);
  if (part.type === PROJECT_PART.TEMPLATES_IN_USE) return getIsTemplateInUse(field, part.templateKey);
  const {getKey, getList} = LIST_PARTS[part.type];
  return getList(field)?.find(item => String(getKey(item)) === String(part.id));
};

// The project with a part set to value, an undefined value taking it out, leaving the project it is given as it was
export const setPartValue = (project, part, value) => {
  const fieldName = PROJECT_PART_FIELDS[part.type];
  const field = project[fieldName];
  let updatedField;
  if (KEYED_PART_TYPES.includes(part.type)) {
    updatedField = {...field};
    if (value === undefined) delete updatedField[part.key];
    else updatedField[part.key] = value;
  }
  else if (part.type === PROJECT_PART.DAILY_NOTE) {
    const notes = setListItem(field?.[DAILY_NOTES_KEY], LIST_PARTS[part.type].getKey, part.id, value);
    updatedField = {...field, [DAILY_NOTES_KEY]: notes};
    if (!notes.length) delete updatedField[DAILY_NOTES_KEY];  // As deleting the last note does
  }
  else if (TEMPLATE_PART_TYPES.includes(part.type)) {
    updatedField = {...field};
    if (part.type === PROJECT_PART.TEMPLATE) {
      const templates = getTemplateList(field, part.templateKey);
      setTemplateList(updatedField, part.templateKey, setListItem(templates, template => template.id, part.id, value));
      // The turned-on ones are copies of templates, so a template taken out is turned off too
      const active = getActiveTemplateList(field, part.templateKey);
      if (value === undefined && active) {
        setActiveTemplateList(updatedField, part.templateKey,
          active.filter(template => String(template.id) !== String(part.id)));
      }
    }
    else if (part.type === PROJECT_PART.TEMPLATES_ACTIVE) setActiveTemplateList(updatedField, part.templateKey, value);
    else setIsTemplateInUse(updatedField, part.templateKey, value);
  }
  else updatedField = setListItem(field, LIST_PARTS[part.type].getKey, part.id, value);
  return {...project, [fieldName]: updatedField};
};

// The project with each part in conflict set to one side's value (side: 'device' or 'server'), as each conflict holds it
export const setPartValues = (project, parts, side) => parts.reduce(
  (updatedProject, part) => setPartValue(updatedProject, part, part[side]), project);

// Merges the server's project into this device's, against the base: the project's fields as they were at the last
// sync, or null when there is none to go by (a device updated to this version, a project opened from a backup). Gives
// the merged project, which is this device's with its people-changed fields merged, and the parts in conflict, each
// with its type, what it is (key, id, templateKey) and its base, device and server values. A part in conflict keeps
// this device's value in the merged project until the user chooses.
export const mergeProject = ({base, device, server}) => {
  const conflicts = [];
  const onConflict = conflict => conflicts.push(conflict);
  const onConflictOf = type => conflict => onConflict({type, ...conflict});
  const getId = item => item.id;
  // The project fields people change, each with how it merges. Everything else on the record is bookkeeping and stays
  // as it is on this device. The custom feature and relationship types are lists of names, so a name added on either
  // side is kept and one removed on either side is removed, and they never conflict. Continuous tagging is how one
  // person is working, so this device's always wins, as its declination does.
  const fieldMerges = {
    description: values => mergeDescription({...values, onConflict}),
    other_features: mergeIdSet,
    other_maps: values => mergeList({...values, getKey: getId, onConflict: onConflictOf(PROJECT_PART.CUSTOM_MAP)}),
    preferences: values => mergeKeys({
      ...values,
      mergeKey: keyValues => (NAMING_COUNTER_KEYS.includes(keyValues.key) ? mergeCounter : mergeValue)(keyValues),
      onConflict: onConflictOf(PROJECT_PART.PREFERENCE),
    }),
    relationship_types: mergeIdSet,
    reports: values => mergeList(
      {...values, getKey: getId, mergeItem: mergeMemo, onConflict: onConflictOf(PROJECT_PART.MEMO)}),
    tags: values => mergeList({...values, getKey: getId, mergeItem: mergeTag, onConflict: onConflictOf(PROJECT_PART.TAG)}),
    templates: values => mergeTemplates({...values, onConflict}),
    useContinuousTagging: values => values.device ?? values.server,
  };
  const project = {...device};
  Object.entries(fieldMerges).forEach(([field, mergeField]) => {
    // A field neither side has stays left out, rather than coming back empty
    if (device[field] === undefined && server[field] === undefined) return;
    project[field] = mergeField({base: base?.[field], device: device[field], isBaseKnown: base != null, server: server[field]});
  });
  return {conflicts, project};
};
