import {compareDatasetSpots, getSpotDifferences} from './syncConflicts.helpers';

const makeSpot = (id, modifiedTimestamp, properties = {}) => ({
  geometry: {coordinates: [0, 0], type: 'Point'},
  properties: {id: id, modified_timestamp: modifiedTimestamp, name: 'Spot ' + id, ...properties},
  type: 'Feature',
});

// The server returns ids as it stores them, so a Spot is matched whether its id came back as a number or a string
describe('comparing a dataset\'s Spots on this device and on the server', () => {
  it('sorts them into only here, only there and different on each', () => {
    const deviceSpots = [makeSpot(1, 5), makeSpot(2, 9), makeSpot(3, 5)];
    const serverSpots = [makeSpot('2', 7), makeSpot('3', 5), makeSpot(4, 5)];
    const {different, onlyDevice, onlyServer} = compareDatasetSpots(deviceSpots, serverSpots);
    expect(onlyDevice.map(spot => spot.properties.name)).toEqual(['Spot 1']);
    expect(onlyServer.map(spot => spot.properties.name)).toEqual(['Spot 4']);
    expect(different).toEqual([{deviceSpot: deviceSpots[1], serverSpot: serverSpots[0]}]);
  });

  it('finds no difference between identical copies', () => {
    const spots = [makeSpot(1, 5)];
    expect(compareDatasetSpots(spots, spots)).toEqual({different: [], onlyDevice: [], onlyServer: []});
  });
});

describe('the fields that differ between two copies of a Spot', () => {
  it('lists each with its value in either copy, the location included', () => {
    const deviceSpot = makeSpot(1, 9, {notes: 'Fault gouge'});
    const serverSpot = {...makeSpot(1, 7, {notes: 'Fault gouge, red', orientation_data: [{}]}),
      geometry: {coordinates: [1, 1], type: 'Point'}};
    expect(getSpotDifferences(deviceSpot, serverSpot)).toEqual([
      {device: deviceSpot.geometry, key: 'geometry', server: serverSpot.geometry},
      {device: 'Fault gouge', key: 'notes', server: 'Fault gouge, red'},
      {device: undefined, key: 'orientation_data', server: [{}]},
    ]);
  });

  it('counts a field missing on one side and empty on the other as the same', () => {
    const deviceSpot = makeSpot(1, 9, {notes: '', samples: []});
    const serverSpot = makeSpot(1, 7);
    expect(getSpotDifferences(deviceSpot, serverSpot)).toEqual([]);
  });

  // They change with any edit, so they would make every pair look different
  it('leaves out what the app keeps for itself', () => {
    const deviceSpot = makeSpot(1, 9, {notesTimestamp: 'Mon Dec 07 2026'});
    const serverSpot = makeSpot(1, 7, {self: 'https://strabospot.org/db/feature/1'});
    expect(getSpotDifferences(deviceSpot, serverSpot)).toEqual([]);
  });
});
