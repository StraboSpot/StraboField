import {describeMergeCounts, mergePreparedPackage} from './mergePreparedPackage';

const makeSpot = id => ({type: 'Feature', properties: {id: id, name: 'Spot ' + id}});

// The student's copy: the first package with a map's opacity changed, then a Spot, a tag, a tagged Spot and a map
// of their own
const studentCopy = () => ({
  project: {
    id: 1,
    description: {project_name: 'Camp 2026', notes: 'My notes'},
    other_features: ['geomorphic'],
    other_maps: [{id: 'm1', title: 'Old map', opacity: 0.5}, {id: 'mine', title: 'My map'}],
    preferences: {units: 'metric'},
    relationship_types: ['cross-cuts'],
    tags: [
      {id: 't1', name: 'Granite (my name)', type: 'geologic_unit', spots: [10], features: {10: ['f1']}},
      {id: 'mine', name: 'My tag', type: 'other', spots: [10]},
    ],
    templates: {},
  },
  datasets: {5: {id: 5, name: 'Default', spotIds: [10]}},
  spots: {10: makeSpot(10)},
  customMaps: {m1: {id: 'm1', title: 'Old map', opacity: 0.5}, mine: {id: 'mine', title: 'My map'}},
  offlineMaps: {topo: {id: 'topo', name: 'Topo', count: 900}},
});

// The newer package: an edited tag, a new tag, a new map, a new offline map and an instructor's Spot
const newerPackage = () => ({
  projectDb: {
    project: {
      id: 1,
      description: {project_name: 'Camp 2026 (rev 2)', notes: 'Instructor notes', gps_datum: 'WGS84'},
      other_features: ['geomorphic', 'hydrologic'],
      other_maps: [{id: 'm1', title: 'Old map', opacity: 1}, {id: 'm2', title: 'New map'}],
      preferences: {units: 'imperial', strike: 'rhr'},
      relationship_types: ['cross-cuts', 'is younger than'],
      tags: [
        {id: 't1', name: 'Granite', type: 'geologic_unit', color: '#ff0000', features: {11: ['f2']}},
        {id: 't2', name: 'Schist', type: 'geologic_unit'},
      ],
      templates: {},
    },
    datasets: {5: {id: 5, name: 'Default', spotIds: [20]}, 6: {id: 6, name: 'Instructor', spotIds: []}},
  },
  spotsDb: {10: makeSpot('package copy'), 20: makeSpot(20)},
  otherMapsDb: {m1: {id: 'm1', title: 'Old map', opacity: 1}, m2: {id: 'm2', title: 'New map'}},
  mapNamesDb: {topo: {id: 'topo', name: 'Topo', count: 811}, geology: {id: 'geology', name: 'Geology'}},
});

describe('mergePreparedPackage', () => {
  const merged = mergePreparedPackage(studentCopy(), newerPackage(), 1234);

  it('keeps every Spot of the student and adds the package\'s new ones', () => {
    expect(merged.spots[10]).toEqual(makeSpot(10));
    expect(merged.spots[20]).toEqual(makeSpot(20));
    expect(merged.datasets[5].spotIds).toEqual([10, 20]);
    expect(merged.datasets[5].modified_timestamp).toBe(1234);
    expect(merged.datasets[6].name).toBe('Instructor');
    expect(merged.addedSpotIds).toEqual(['20']);
  });

  it('appends new tags and keeps the student\'s values and tagged Spots on a tag both have', () => {
    expect(merged.project.tags.map(tag => tag.id)).toEqual(['t1', 'mine', 't2']);
    const granite = merged.project.tags[0];
    expect(granite.name).toBe('Granite (my name)');
    expect(granite.color).toBe('#ff0000');
    expect(granite.spots).toEqual([10]);
    expect(granite.features).toEqual({10: ['f1'], 11: ['f2']});
  });

  it('takes the package\'s version of a custom map both have, adds new ones and keeps the student\'s own', () => {
    expect(merged.customMaps.m1.opacity).toBe(1);
    expect(merged.customMaps.m2.title).toBe('New map');
    expect(merged.customMaps.mine.title).toBe('My map');
    expect(merged.project.other_maps.map(map => map.id)).toEqual(['m1', 'mine', 'm2']);
    expect(merged.project.other_maps[0].opacity).toBe(1);
  });

  it('keeps offline maps already on the device and adds the package\'s new ones', () => {
    expect(merged.offlineMaps.topo.count).toBe(900);
    expect(merged.offlineMaps.geology.name).toBe('Geology');
  });

  it('takes the package\'s project name, keeps the rest of the student\'s project settings', () => {
    expect(merged.project.description).toEqual(
      {project_name: 'Camp 2026 (rev 2)', notes: 'My notes', gps_datum: 'WGS84'});
    expect(merged.project.preferences).toEqual({units: 'metric', strike: 'rhr'});
    expect(merged.project.other_features).toEqual(['geomorphic', 'hydrologic']);
    expect(merged.project.relationship_types).toEqual(['cross-cuts', 'is younger than']);
    expect(merged.project.modified_timestamp).toBe(1234);
  });

  it('counts what was added', () => {
    expect(merged.counts).toEqual({customMaps: 1, offlineMaps: 1, spots: 1, tags: 1});
    expect(describeMergeCounts(merged.counts)).toBe('Added 1 tag, 1 custom map, 1 offline map, 1 Spot.');
    expect(describeMergeCounts({customMaps: 0, offlineMaps: 0, spots: 0, tags: 0})).toMatch(/^Nothing new/);
  });

  it('leaves the student\'s copy as it found it', () => {
    const current = studentCopy();
    mergePreparedPackage(current, newerPackage());
    expect(current).toEqual(studentCopy());
  });
});
