import {getDifferencesInConflict, getSpotMerge, mergeSpot} from './spotMerge.helpers';
import {getSpotDifferences} from '../../modules/project/sync/sync.helpers';

const POINT = {coordinates: [0, 0], type: 'Point'};
const MOVED_POINT = {coordinates: [1, 1], type: 'Point'};
const bedding = {dip: 30, id: 'm1', strike: 40};
const joint = {dip: 80, id: 'm2', strike: 120};
const photoA = {id: 17000000000011, title: 'A'};
const photoB = {id: 17000000000012, title: 'B'};
const photoC = {id: 17000000000013, title: 'C'};

const makeSpot = (properties, modifiedTimestamp, geometry = POINT) => (
  {geometry: geometry, properties: {id: 1, modified_timestamp: modifiedTimestamp, name: 'Spot 1', ...properties},
    type: 'Feature'});

// Merges a device and a server copy each made from the base by its own changes. An undefined property is one removed.
const merge = ({base = {}, device = {}, deviceGeometry, server = {}, serverGeometry, ...options}) => mergeSpot({
  base: makeSpot(base, 1),
  device: makeSpot({...base, ...device}, 5, deviceGeometry),
  server: makeSpot({...base, ...server}, 9, serverGeometry),
  ...options,
});

// What is in conflict, leaving out what it is chosen by, which has a test of its own
const withoutChoiceKeys = conflicts => conflicts.map(({choiceKey, ...conflict}) => conflict);

describe('features changed on different sides', () => {
  it('are both kept, as notes edited here and a measurement edited there', () => {
    const {conflicts, isServerCopy, spot} = merge({
      base: {orientation_data: [bedding]},
      device: {notes: 'Red'},
      server: {orientation_data: [{...bedding, strike: 45}]},
    });
    expect(conflicts).toEqual([]);
    expect(isServerCopy).toBe(false);
    expect(spot.properties).toEqual(
      {id: 1, modified_timestamp: 5, name: 'Spot 1', notes: 'Red', orientation_data: [{...bedding, strike: 45}]});
  });

  it('are both kept in one list, as two images added here and one there', () => {
    const {conflicts, spot} = merge({device: {images: [photoA, photoB]}, server: {images: [photoC]}});
    expect(conflicts).toEqual([]);
    expect(spot.properties.images).toEqual([photoA, photoB, photoC]);
  });

  it('are both kept when each side edits another record of a list', () => {
    const {conflicts, spot} = merge({
      base: {orientation_data: [bedding, joint]},
      device: {orientation_data: [{...bedding, dip: 35}, joint]},
      server: {orientation_data: [bedding, {...joint, dip: 85}]},
    });
    expect(conflicts).toEqual([]);
    expect(spot.properties.orientation_data).toEqual([{...bedding, dip: 35}, {...joint, dip: 85}]);
  });

  it('are both kept across the kinds of rock data', () => {
    const {conflicts, spot} = merge({
      base: {pet: {minerals: [{id: 'a', name: 'Quartz'}]}},
      device: {pet: {igneous: [{id: 'r'}], minerals: [{id: 'a', name: 'Quartz'}]}},
      server: {pet: {minerals: [{id: 'a', name: 'Quartz'}, {id: 'b', name: 'Biotite'}]}},
    });
    expect(conflicts).toEqual([]);
    expect(spot.properties.pet)
      .toEqual({igneous: [{id: 'r'}], minerals: [{id: 'a', name: 'Quartz'}, {id: 'b', name: 'Biotite'}]});
  });

  it('merge the ids of nested Spots and the samples as sets', () => {
    const {conflicts, spot} = merge({
      base: {nesting: [2, 3], samples: [{id: 6}]},
      device: {nesting: [2, 3, 4], samples: [{id: 6}, {id: 7}]},
      server: {nesting: [3, 5], samples: [{id: 6}, {id: 8}]},
    });
    expect(conflicts).toEqual([]);
    expect(spot.properties.nesting).toEqual([3, 4, 5]);
    expect(spot.properties.samples).toEqual([{id: 6}, {id: 7}, {id: 8}]);
  });
});

describe('deletes', () => {
  it('take a record out when the other side left it alone, and the list with its last one', () => {
    const base = {orientation_data: [bedding]};
    const {conflicts, spot} = merge({base, device: {notes: 'Red'}, server: {orientation_data: undefined}});
    expect(conflicts).toEqual([]);
    expect(spot.properties).not.toHaveProperty('orientation_data');
    expect(merge({base, device: {orientation_data: []}, server: {notes: 'Red'}}).spot.properties)
      .not.toHaveProperty('orientation_data');
  });

  it('are a conflict when the other side changed the record', () => {
    const {conflicts, spot} = merge({
      base: {orientation_data: [bedding, joint]},
      device: {orientation_data: [joint]},
      server: {orientation_data: [{...bedding, strike: 45}, joint]},
    });
    expect(withoutChoiceKeys(conflicts)).toEqual([{id: 'm1', path: ['orientation_data']}]);
    expect(spot.properties.orientation_data).toEqual([joint]);
  });

  // The Spots mapped on it would be left without their basemap
  it('ask about an image with Spots mapped on it', () => {
    const values = {base: {images: [photoA, photoB]}, device: {notes: 'Red'}, server: {images: [photoB]}};
    expect(merge(values).spot.properties.images).toEqual([photoB]);
    const {conflicts, spot} = merge({...values, isImageMappedOn: imageId => imageId === photoA.id});
    expect(withoutChoiceKeys(conflicts)).toEqual([{id: photoA.id, path: ['images']}]);
    expect(spot.properties.images).toEqual([photoA, photoB]);
    // Gone from both, there is nothing to keep
    expect(merge({...values, device: {images: [photoB], notes: 'Red'}, isImageMappedOn: () => true}).conflicts).toEqual([]);
  });
});

describe('a feature changed on both sides', () => {
  const values = {
    base: {notes: 'Gray', orientation_data: [bedding, joint]},
    device: {notes: 'Red', orientation_data: [{...bedding, strike: 90}, joint]},
    server: {orientation_data: [{...bedding, dip: 60}, {...joint, dip: 85}]},
  };

  // Never the strike of one and the dip of the other, a measurement nobody took
  it('is taken whole from the side to keep, with every other change from both', () => {
    const kept = merge({...values, getSide: () => 'device'});
    expect(withoutChoiceKeys(kept.conflicts)).toEqual([{id: 'm1', path: ['orientation_data']}]);
    expect(kept.spot.properties.orientation_data).toEqual([{...bedding, strike: 90}, {...joint, dip: 85}]);
    const server = merge({...values, getSide: () => 'server'});
    expect(server.spot.properties.orientation_data).toEqual([{...bedding, dip: 60}, {...joint, dip: 85}]);
    expect(server.spot.properties.notes).toBe('Red');
    expect(server.isServerCopy).toBe(false);
  });

  it('takes the copy chosen for it, apart from the rest', () => {
    const several = {...values, server: {...values.server, notes: 'Green'}};
    expect(merge(several).conflicts.map(({choiceKey}) => choiceKey)).toEqual(['notes', 'orientation_data/m1']);
    const {spot} = merge({...several, getSide: choiceKey => ({'notes': 'server', 'orientation_data/m1': 'device'})[choiceKey]});
    expect(spot.properties.notes).toBe('Green');
    expect(spot.properties.orientation_data).toEqual([{...bedding, strike: 90}, {...joint, dip: 85}]);
  });

  it('is no conflict when both made the same change', () => {
    const {conflicts, isServerCopy} = merge({device: {notes: 'Red'}, server: {notes: 'Red'}});
    expect(conflicts).toEqual([]);
    expect(isServerCopy).toBe(true);
  });

  it('is a conflict for the notes, whose edit time goes with the copy taken', () => {
    const notes = {device: {notes: 'Red', notesTimestamp: 'Mon'}, server: {notes: 'Gray', notesTimestamp: 'Tue'}};
    expect(withoutChoiceKeys(merge(notes).conflicts)).toEqual([{path: ['notes']}]);
    expect(merge({...notes, getSide: () => 'server'}).spot.properties).toMatchObject({notes: 'Gray', notesTimestamp: 'Tue'});
  });
});

describe('fields that go together', () => {
  it('take where the Spot is from one side', () => {
    const {conflicts, spot} = merge({device: {altitude: 5}, server: {altitude: 9}, serverGeometry: MOVED_POINT});
    expect(withoutChoiceKeys(conflicts)).toEqual([{path: ['geometry']}, {path: ['altitude']}]);
    expect(spot).toMatchObject({geometry: POINT, properties: {altitude: 5}});
  });

  it('are chosen together', () => {
    const {conflicts, spot} = merge({getSide: choiceKey => ({geometry: 'server'})[choiceKey], device: {altitude: 5}, server: {altitude: 9},
      serverGeometry: MOVED_POINT});
    expect(conflicts.map(({choiceKey}) => choiceKey)).toEqual(['geometry', 'geometry']);
    expect(spot).toMatchObject({geometry: MOVED_POINT, properties: {altitude: 9}});
  });

  // An interval is drawn from its sed data, so one side's shape with the other's thickness would be wrong
  it('take an interval\'s shape and sed data from one side', () => {
    const interval = {sed: {interval: {interval_thickness: 1}}, strat_section_id: 9};
    const change = {device: {sed: {interval: {interval_thickness: 2}}}, serverGeometry: MOVED_POINT};
    expect(withoutChoiceKeys(merge({...change, base: interval}).conflicts)).toEqual([{path: ['geometry']}, {path: ['sed']}]);
    expect(merge({...change, base: {sed: interval.sed}}).conflicts).toEqual([]);
  });
});

describe('what the server gives back differently', () => {
  it('is no change: ids as strings, fields it adds and fields left empty', () => {
    const fromServer = {...photoA, id: String(photoA.id), self: 'https://server/image/1'};
    const {conflicts, spot} = merge({
      base: {images: [photoA], notes: ''},
      device: {images: [{...photoA, title: 'Outcrop'}]},
      server: {images: [fromServer], notes: undefined, self: 'https://server/spot/1'},
    });
    expect(conflicts).toEqual([]);
    expect(spot.properties.images).toEqual([{...photoA, title: 'Outcrop'}]);
  });

  it('is a change for an image redrawn, though its details are the same', () => {
    const redrawn = {...photoA, modified_timestamp: '1800000000000'};
    const taken = merge({base: {images: [photoA]}, device: {notes: 'Red'}, server: {images: [redrawn]}});
    expect(taken.spot.properties.images).toEqual([redrawn]);
    const {conflicts} = merge(
      {base: {images: [photoA]}, device: {images: [{...photoA, title: 'Outcrop'}]}, server: {images: [redrawn]}});
    expect(withoutChoiceKeys(conflicts)).toEqual([{id: photoA.id, path: ['images']}]);
  });
});

// Told apart by id, one of the two would be lost
it.each([
  ['a record has no id', [{strike: 1}, {id: 'x'}]],
  ['two records have the same id', [{id: 'x', strike: 1}, {id: 'x', strike: 2}]],
])('merges a list as one value when %s', (_, list) => {
  const {conflicts, spot} = merge({device: {orientation_data: list}, server: {orientation_data: [bedding]}});
  expect(withoutChoiceKeys(conflicts)).toEqual([{path: ['orientation_data']}]);
  expect(spot.properties.orientation_data).toEqual(list);
});

it('keeps a field that is false', () => {
  expect(merge({base: {isSample: false}, device: {notes: 'Red'}}).spot.properties.isSample).toBe(false);
});

it('changes none of the copies it is given', () => {
  const freeze = (value) => {
    if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(freeze);
    return value;
  };
  expect(() => mergeSpot({
    base: freeze(makeSpot({images: [photoA]}, 1)),
    device: freeze(makeSpot({images: [photoA, photoB]}, 5)),
    server: freeze(makeSpot({images: [photoC], notes: 'Red'}, 9)),
  })).not.toThrow();
});

it('leaves only the features in conflict to show', () => {
  const device = makeSpot({images: [photoA, photoB], notes: 'Red', orientation_data: [{...bedding, strike: 90}, joint]}, 5);
  const server = makeSpot(
    {images: [{...photoA, title: 'Z'}], notes: 'Gray', orientation_data: [bedding, {...joint, dip: 85}]}, 9);
  const shown = getDifferencesInConflict(getSpotDifferences(device, server),
    [{id: String(photoA.id), path: ['images']}, {id: 'm1', path: ['orientation_data']}]);
  expect(shown.map(({key}) => key)).toEqual(['images', 'orientation_data']);
  expect(shown[0].imagesThatDiffer.map(({deviceImage}) => deviceImage.id)).toEqual([photoA.id]);
  expect(shown[1].differences.map(({path}) => path.map(step => step.key ?? step.id)))
    .toEqual([['orientation_data', 'm1', 'strike']]);
});

describe('whether a Spot in conflict can be merged', () => {
  const conflict = {datasetId: 12, serverSpot: makeSpot({notes: 'Red'}, 9), spotId: 1};
  const getState = (project = {}) => ({
    project: {
      baseSpots: {1: makeSpot({}, 1)},
      datasets: {12: {id: 12, spotIds: [1]}},
      expectedServerTimestamps: {spots: {1: 1}},
      movedSpotsToUpload: [],
      ...project,
    },
    spot: {spots: {1: makeSpot({name: 'Renamed'}, 5)}},
  });

  it('is so with the copy the server had', () => {
    expect(getSpotMerge(getState(), conflict, {otherSpots: []}).spot.properties).toMatchObject({name: 'Renamed', notes: 'Red'});
  });

  it.each([
    ['there is no such copy', {baseSpots: {}}],
    ['the copy is not the one recorded', {expectedServerTimestamps: {spots: {1: 3}}}],
    ['it was moved here', {movedSpotsToUpload: [{datasetId: 13, spotId: 1}]}],
    ['it is not in the dataset here', {datasets: {12: {id: 12, spotIds: []}}}],
  ])('is not so when %s', (_, project) => {
    expect(getSpotMerge(getState(project), conflict, {otherSpots: []})).toBeNull();
  });

  it('is not so when it was deleted on either side', () => {
    expect(getSpotMerge(getState(), {...conflict, serverSpot: null}, {otherSpots: []})).toBeNull();
    expect(getSpotMerge({...getState(), spot: {spots: {}}}, conflict, {otherSpots: []})).toBeNull();
  });
});
