import {getPartValue, mergeProject, PROJECT_PART, setPartValue, setPartValues} from './projectMerge.helpers';

// A project with only the fields a test is about, the bookkeeping beside them
const makeProject = fields => ({id: 1, modified_timestamp: 100, ...fields});

// Merges a device and a server copy each made from the base by its own changes
const merge = ({base, device = {}, server = {}}) => mergeProject({
  base: base,
  device: makeProject({...base, ...device}),
  server: makeProject({...base, ...server}),
});

describe('one value', () => {
  const base = {description: {project_name: 'Ridge', purpose: 'Mapping'}};

  it('takes a change made on this device only', () => {
    const {conflicts, project} = merge({base, device: {description: {...base.description, project_name: 'Ridge 2'}}});
    expect(project.description.project_name).toBe('Ridge 2');
    expect(conflicts).toEqual([]);
  });

  it('takes a change made on the server only', () => {
    const {conflicts, project} = merge({base, server: {description: {...base.description, project_name: 'Ridge 2'}}});
    expect(project.description.project_name).toBe('Ridge 2');
    expect(conflicts).toEqual([]);
  });

  it('takes the same change made on both sides', () => {
    const changed = {description: {...base.description, project_name: 'Ridge 2'}};
    const {conflicts, project} = merge({base, device: changed, server: changed});
    expect(project.description.project_name).toBe('Ridge 2');
    expect(conflicts).toEqual([]);
  });

  it('keeps changes to different fields from both sides', () => {
    const {conflicts, project} = merge({
      base,
      device: {description: {...base.description, project_name: 'Ridge 2'}},
      server: {description: {...base.description, purpose: 'Sampling'}},
    });
    expect(project.description).toEqual({project_name: 'Ridge 2', purpose: 'Sampling'});
    expect(conflicts).toEqual([]);
  });

  it('is a conflict when both sides change it differently, keeping this device\'s', () => {
    const {conflicts, project} = merge({
      base,
      device: {description: {...base.description, project_name: 'North Ridge'}},
      server: {description: {...base.description, project_name: 'South Ridge'}},
    });
    expect(project.description.project_name).toBe('North Ridge');
    expect(conflicts).toEqual([{
      base: 'Ridge', device: 'North Ridge', key: 'project_name', server: 'South Ridge', type: PROJECT_PART.DESCRIPTION,
    }]);
  });

  it('is a conflict when one side deletes it and the other changes it', () => {
    const {conflicts, project} = merge({
      base,
      device: {description: {project_name: 'Ridge'}},
      server: {description: {...base.description, purpose: 'Sampling'}},
    });
    expect(project.description.purpose).toBeUndefined();
    expect(conflicts).toEqual([
      {base: 'Mapping', device: undefined, key: 'purpose', server: 'Sampling', type: PROJECT_PART.DESCRIPTION},
    ]);
  });

  it('stays deleted when the other side left it alone', () => {
    const {conflicts, project} = merge({base, device: {description: {project_name: 'Ridge'}}});
    expect(project.description).toEqual({project_name: 'Ridge'});
    expect(conflicts).toEqual([]);
  });

  it('keeps the bookkeeping fields as they are on this device', () => {
    const {project} = mergeProject({
      base: {}, device: makeProject({modified_timestamp: 300}), server: makeProject({modified_timestamp: 200}),
    });
    expect(project).toEqual({id: 1, modified_timestamp: 300});
  });
});

describe('fields that change on their own', () => {
  it('takes the higher naming counter when two people each add Spots', () => {
    const base = {preferences: {starting_number_for_spot: 12, starting_sample_number: 3}};
    const {conflicts, project} = merge({
      base,
      device: {preferences: {starting_number_for_spot: 14, starting_sample_number: 5}},
      server: {preferences: {starting_number_for_spot: 15, starting_sample_number: 4}},
    });
    expect(project.preferences).toEqual({starting_number_for_spot: 15, starting_sample_number: 5});
    expect(conflicts).toEqual([]);
  });

  it('keeps a counter this device lowered when the server left it alone', () => {
    const base = {preferences: {starting_number_for_spot: 12}};
    const {project} = merge({base, device: {preferences: {starting_number_for_spot: 11}}});
    expect(project.preferences.starting_number_for_spot).toBe(11);
  });

  it('conflicts on any other preference changed on both sides', () => {
    const base = {preferences: {spot_prefix: 'A'}};
    const {conflicts} = merge({base, device: {preferences: {spot_prefix: 'B'}}, server: {preferences: {spot_prefix: 'C'}}});
    expect(conflicts).toEqual([{base: 'A', device: 'B', key: 'spot_prefix', server: 'C', type: PROJECT_PART.PREFERENCE}]);
  });

  it('always keeps this device\'s magnetic declination', () => {
    const base = {description: {magnetic_declination: 10}};
    const {conflicts, project} = merge({
      base, device: {description: {magnetic_declination: 10}}, server: {description: {magnetic_declination: 12}},
    });
    expect(project.description.magnetic_declination).toBe(10);
    expect(conflicts).toEqual([]);
  });

  it('takes the server\'s magnetic declination when this device has none', () => {
    const {project} = merge({base: {description: {}}, server: {description: {magnetic_declination: 12}}});
    expect(project.description.magnetic_declination).toBe(12);
  });
});

describe('lists of names and continuous tagging', () => {
  const base = {other_features: ['geomorphic', 'hydrologic'], relationship_types: ['cross-cuts'], useContinuousTagging: false};

  it('keeps a type added on either side and drops one removed on either side, never conflicting', () => {
    const {conflicts, project} = merge({
      base,
      device: {other_features: ['geomorphic', 'hydrologic', 'karst'], relationship_types: []},
      server: {other_features: ['hydrologic', 'glacial'], relationship_types: ['cross-cuts', 'is younger than']},
    });
    expect(project.other_features).toEqual(['hydrologic', 'karst', 'glacial']);
    expect(project.relationship_types).toEqual(['is younger than']);
    expect(conflicts).toEqual([]);
  });

  it('always keeps this device\'s continuous tagging', () => {
    const {conflicts, project} = merge({base, server: {useContinuousTagging: true}});
    expect(project.useContinuousTagging).toBe(false);
    expect(conflicts).toEqual([]);
  });
});

describe('daily notes', () => {
  const monday = {date: '2026-12-14T15:00:00.000Z', notes: 'Clear'};
  const tuesday = {date: '2026-12-15T15:00:00.000Z', notes: 'Rain'};
  const base = {description: {daily_setup: [monday]}};

  it('keeps notes added on both sides', () => {
    const {conflicts, project} = merge({
      base,
      device: {description: {daily_setup: [monday, tuesday]}},
      server: {description: {daily_setup: [monday, {date: '2026-12-16T15:00:00.000Z', notes: 'Snow'}]}},
    });
    expect(project.description.daily_setup.map(note => note.notes)).toEqual(['Clear', 'Rain', 'Snow']);
    expect(conflicts).toEqual([]);
  });

  it('conflicts on one note edited on both sides', () => {
    const {conflicts} = merge({
      base,
      device: {description: {daily_setup: [{...monday, notes: 'Sunny'}]}},
      server: {description: {daily_setup: [{...monday, notes: 'Windy'}]}},
    });
    expect(conflicts).toEqual([{
      base: monday,
      device: {...monday, notes: 'Sunny'},
      id: monday.date,
      server: {...monday, notes: 'Windy'},
      type: PROJECT_PART.DAILY_NOTE,
    }]);
  });

  it('leaves the list out when the last note is deleted', () => {
    const {project} = merge({base, device: {description: {}}});
    expect(project.description).toEqual({});
  });
});

describe('tags', () => {
  const tag = {id: 'tag-1', modified_timestamp: 100, name: 'Fault zone', spots: [1, 2], type: 'geologic_unit'};
  const base = {tags: [tag]};

  it('keeps Spots tagged on both sides', () => {
    const {conflicts, project} = merge({
      base,
      device: {tags: [{...tag, modified_timestamp: 200, spots: [1, 2, 3]}]},
      server: {tags: [{...tag, modified_timestamp: 300, spots: [1, 2, 4]}]},
    });
    expect(project.tags).toEqual([{...tag, modified_timestamp: 300, spots: [1, 2, 3, 4]}]);
    expect(conflicts).toEqual([]);
  });

  it('removes a Spot taken out on one side while the other renames the tag', () => {
    const {conflicts, project} = merge({
      base,
      device: {tags: [{...tag, spots: [2]}]},
      server: {tags: [{...tag, name: 'Main fault'}]},
    });
    expect(project.tags).toEqual([{...tag, name: 'Main fault', spots: [2]}]);
    expect(conflicts).toEqual([]);
  });

  it('conflicts when both sides rename it, keeping this device\'s copy whole', () => {
    const deviceTag = {...tag, name: 'North fault', spots: [1, 2, 3]};
    const {conflicts, project} = merge({
      base,
      device: {tags: [deviceTag]},
      server: {tags: [{...tag, name: 'South fault'}]},
    });
    expect(project.tags).toEqual([deviceTag]);
    expect(conflicts).toEqual([expect.objectContaining({id: 'tag-1', type: PROJECT_PART.TAG})]);
  });

  it('conflicts when one side deletes it and the other tags a Spot with it', () => {
    const {conflicts, project} = merge({base, device: {tags: []}, server: {tags: [{...tag, spots: [1, 2, 5]}]}});
    expect(project.tags).toEqual([]);
    expect(conflicts).toEqual([expect.objectContaining({device: undefined, id: 'tag-1', type: PROJECT_PART.TAG})]);
  });

  it('keeps tags made on both sides, this device\'s first', () => {
    const {project} = merge({
      base,
      device: {tags: [tag, {id: 'tag-2', name: 'Here'}]},
      server: {tags: [tag, {id: 'tag-3', name: 'There'}]},
    });
    expect(project.tags.map(each => each.id)).toEqual(['tag-1', 'tag-2', 'tag-3']);
  });
});

describe('memos and custom maps', () => {
  const memo = {id: 'memo-1', notes: 'Day 3'};
  const map = {id: 'map-1', title: 'Outcrop photo'};
  const base = {other_maps: [map], reports: [memo]};

  // The server gives a memo an empty list of comments the second time its project is saved
  it('takes this device\'s edit of a memo the server only gave an empty list', () => {
    const device = {...memo, modified_timestamp: 5, notes: 'Day 3, AM'};
    const {conflicts, project} = mergeProject({base, device: {reports: [device]}, server: {reports: [{...memo, comments: []}]}});
    expect(conflicts).toEqual([]);
    expect(project.reports).toEqual([device]);
  });

  // As when each took the Spots of a deleted dataset out of it
  it('takes the server\'s copy of a memo changed alike on both sides, at different times', () => {
    const [device, server] = [5, 6].map(timestamp => ({...memo, modified_timestamp: timestamp, notes: 'Same'}));
    const {conflicts, project} = mergeProject({base, device: {reports: [device]}, server: {reports: [server]}});
    expect(conflicts).toEqual([]);
    expect(project.reports).toEqual([server]);
  });

  it('conflicts on a memo edited on both sides', () => {
    const {conflicts} = merge({
      base, device: {reports: [{...memo, notes: 'Day 3, AM'}]}, server: {reports: [{...memo, notes: 'Day 3, PM'}]},
    });
    expect(conflicts).toEqual([expect.objectContaining({id: 'memo-1', type: PROJECT_PART.MEMO})]);
  });

  it('takes a custom map changed on the server only', () => {
    const {conflicts, project} = merge({base, server: {other_maps: [{...map, title: 'Outcrop'}]}});
    expect(project.other_maps).toEqual([{...map, title: 'Outcrop'}]);
    expect(conflicts).toEqual([]);
  });

  it('conflicts on a custom map edited on both sides', () => {
    const {conflicts} = merge({
      base, device: {other_maps: [{...map, title: 'A'}]}, server: {other_maps: [{...map, title: 'B'}]},
    });
    expect(conflicts).toEqual([expect.objectContaining({id: 'map-1', type: PROJECT_PART.CUSTOM_MAP})]);
  });
});

describe('templates', () => {
  const bedding = {id: 'tpl-1', name: 'Bedding', values: {strike: 10}};
  const joint = {id: 'tpl-2', name: 'Joint', values: {strike: 50}};
  const base = {templates: {rock_unit: {active: [bedding], isInUse: true, templates: [bedding, joint]}}};

  it('keeps a template edited on one side and one added on the other', () => {
    const newOne = {id: 'tpl-3', name: 'Fold'};
    const {conflicts, project} = merge({
      base,
      device: {templates: {rock_unit: {...base.templates.rock_unit, templates: [bedding, joint, newOne]}}},
      server: {templates: {rock_unit: {...base.templates.rock_unit, templates: [bedding, {...joint, name: 'Joints'}]}}},
    });
    expect(project.templates.rock_unit.templates).toEqual([bedding, {...joint, name: 'Joints'}, newOne]);
    expect(conflicts).toEqual([]);
  });

  it('copies the turned-on templates again from the merged ones', () => {
    const editedBedding = {...bedding, values: {strike: 20}};
    const {project} = merge({
      base,
      server: {templates: {rock_unit: {active: [editedBedding], isInUse: true, templates: [editedBedding, joint]}}},
    });
    expect(project.templates.rock_unit.active).toEqual([editedBedding]);
  });

  it('conflicts when both sides turn on different templates, as that is a team setting', () => {
    const {conflicts} = merge({
      base,
      device: {templates: {rock_unit: {...base.templates.rock_unit, active: [joint]}}},
      server: {templates: {rock_unit: {...base.templates.rock_unit, active: [bedding, joint]}}},
    });
    expect(conflicts).toEqual([
      expect.objectContaining({templateKey: 'rock_unit', type: PROJECT_PART.TEMPLATES_ACTIVE}),
    ]);
  });

  it('conflicts when both sides edit the same template', () => {
    const {conflicts} = merge({
      base,
      device: {templates: {rock_unit: {...base.templates.rock_unit, templates: [{...bedding, name: 'A'}, joint]}}},
      server: {templates: {rock_unit: {...base.templates.rock_unit, templates: [{...bedding, name: 'B'}, joint]}}},
    });
    expect(conflicts).toEqual([
      expect.objectContaining({id: 'tpl-1', templateKey: 'rock_unit', type: PROJECT_PART.TEMPLATE}),
    ]);
  });

  it('merges measurement templates, which are kept in their own shape', () => {
    const measurementBase = {templates: {activeMeasurementTemplates: [], measurementTemplates: [bedding]}};
    const {project} = merge({
      base: measurementBase,
      server: {templates: {activeMeasurementTemplates: [bedding], measurementTemplates: [bedding]}},
    });
    expect(project.templates).toEqual({activeMeasurementTemplates: [bedding], measurementTemplates: [bedding]});
  });
});

describe('with no base to go by', () => {
  const merge0 = ({device, server}) => mergeProject({base: null, device: makeProject(device), server: makeProject(server)});

  it('takes what is the same on both sides', () => {
    const {conflicts, project} = merge0({
      device: {description: {project_name: 'Ridge'}}, server: {description: {project_name: 'Ridge'}},
    });
    expect(project.description).toEqual({project_name: 'Ridge'});
    expect(conflicts).toEqual([]);
  });

  it('keeps items on one side only, deleting nothing on a guess', () => {
    const {conflicts, project} = merge0({
      device: {tags: [{id: 'tag-1', name: 'Here'}]}, server: {tags: [{id: 'tag-2', name: 'There'}]},
    });
    expect(project.tags.map(tag => tag.id)).toEqual(['tag-1', 'tag-2']);
    expect(conflicts).toEqual([]);
  });

  it('keeps every Spot tagged on either side', () => {
    const {project} = merge0({
      device: {tags: [{id: 'tag-1', spots: [1, 2]}]}, server: {tags: [{id: 'tag-1', spots: [2, 3]}]},
    });
    expect(project.tags[0].spots).toEqual([1, 2, 3]);
  });

  it('still takes the higher counter and this device\'s declination', () => {
    const {conflicts, project} = merge0({
      device: {description: {magnetic_declination: 10}, preferences: {starting_number_for_spot: 4}},
      server: {description: {magnetic_declination: 12}, preferences: {starting_number_for_spot: 9}},
    });
    expect(project.description.magnetic_declination).toBe(10);
    expect(project.preferences.starting_number_for_spot).toBe(9);
    expect(conflicts).toEqual([]);
  });

  it('conflicts on anything else that differs', () => {
    const {conflicts} = merge0({
      device: {description: {project_name: 'North'}}, server: {description: {project_name: 'South'}},
    });
    expect(conflicts).toEqual([expect.objectContaining({key: 'project_name', type: PROJECT_PART.DESCRIPTION})]);
  });
});

// What a conflict is about, read from and written into a project, as the conflict screen and every upload do
describe('a part of the project', () => {
  const bedding = {id: 'tpl-1', name: 'Bedding'};
  const note = {date: '2026-12-14T15:00:00.000Z', notes: 'Clear'};
  const project = makeProject({
    description: {daily_setup: [note], project_name: 'Ridge'},
    preferences: {spot_prefix: 'A'},
    reports: [{id: 'memo-1', subject: 'Day 3'}],
    templates: {rock_unit: {active: [bedding], isInUse: true, templates: [bedding]}},
  });

  it.each([
    ['a description field', {key: 'project_name', type: PROJECT_PART.DESCRIPTION}, 'Ridge'],
    ['a preference', {key: 'spot_prefix', type: PROJECT_PART.PREFERENCE}, 'A'],
    ['a daily note', {id: note.date, type: PROJECT_PART.DAILY_NOTE}, note],
    ['a memo', {id: 'memo-1', type: PROJECT_PART.MEMO}, {id: 'memo-1', subject: 'Day 3'}],
    ['a template', {id: 'tpl-1', templateKey: 'rock_unit', type: PROJECT_PART.TEMPLATE}, bedding],
    ['the templates turned on', {templateKey: 'rock_unit', type: PROJECT_PART.TEMPLATES_ACTIVE}, [bedding]],
    ['whether templates are in use', {templateKey: 'rock_unit', type: PROJECT_PART.TEMPLATES_IN_USE}, true],
  ])('reads %s', (_, part, value) => {
    expect(getPartValue(project, part)).toEqual(value);
  });

  it('replaces an item, adds one not there and takes one out, leaving the project given as it was', () => {
    const memoPart = {id: 'memo-1', type: PROJECT_PART.MEMO};
    const replaced = setPartValue(project, memoPart, {id: 'memo-1', subject: 'Day 4'});
    expect(replaced.reports).toEqual([{id: 'memo-1', subject: 'Day 4'}]);
    expect(project.reports).toEqual([{id: 'memo-1', subject: 'Day 3'}]);
    const added = setPartValue(project, {id: 'memo-2', type: PROJECT_PART.MEMO}, {id: 'memo-2'});
    expect(added.reports.map(memo => memo.id)).toEqual(['memo-1', 'memo-2']);
    expect(setPartValue(project, memoPart, undefined).reports).toEqual([]);
  });

  it('leaves the daily notes out when the last one is taken out', () => {
    const updated = setPartValue(project, {id: note.date, type: PROJECT_PART.DAILY_NOTE}, undefined);
    expect(updated.description).toEqual({project_name: 'Ridge'});
  });

  it('turns off a template it takes out', () => {
    const updated = setPartValue(project, {id: 'tpl-1', templateKey: 'rock_unit', type: PROJECT_PART.TEMPLATE},
      undefined);
    expect(updated.templates.rock_unit).toEqual({active: [], isInUse: true, templates: []});
  });

  it('sets each part to the value one side has', () => {
    const parts = [
      {device: 'North', key: 'project_name', server: 'South', type: PROJECT_PART.DESCRIPTION},
      {device: 'B', key: 'spot_prefix', server: 'C', type: PROJECT_PART.PREFERENCE},
    ];
    const updated = setPartValues(project, parts, 'server');
    expect(updated.description.project_name).toBe('South');
    expect(updated.preferences.spot_prefix).toBe('C');
  });
});
