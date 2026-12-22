import {
  compareDatasetSpots,
  getImagesThatDiffer,
  getNestedDifferences,
  getSpotDifferences,
  getSyncSummaryItems,
} from './sync.helpers';
import {TRANSFER_DIRECTION} from '../../connections/connections.constants';

// What a sync's summary lists, each row marked with the way it went, in the order the sync runs its steps
describe('the summary of a sync', () => {
  const datasets = {
    1: {id: 1, name: 'Bedding'},
    2: {id: 2, name: 'Faults'},
    3: {id: 3, name: 'Folds'},
    4: {id: 4, name: 'Veins'},
    5: {id: 5, name: 'Joints'},
  };

  it('lists what went up, then what came down, in the order of the steps', () => {
    const result = {imageStatus: {success: 3}, receivedDatasetIds: ['2', '3'], sentDatasetIds: ['1']};
    expect(getSyncSummaryItems(result, datasets)).toEqual([
      {direction: TRANSFER_DIRECTION.SENT, text: 'Sent changes in Bedding.'},
      {direction: TRANSFER_DIRECTION.SENT, text: 'Uploaded 3 images.'},
      {direction: TRANSFER_DIRECTION.RECEIVED, text: 'Brought in changes to Faults and Folds.'},
    ]);
  });

  it.each([
    [['1', '2', '3'], 'Bedding, Faults and Folds'],
    [['1', '2', '3', '4'], 'Bedding, Faults and 2 other datasets'],
    [['1', '2', '3', '4', '5'], 'Bedding, Faults and 3 other datasets'],
  ])('names up to three datasets, and counts the rest past that: %j', (sentDatasetIds, list) => {
    expect(getSyncSummaryItems({sentDatasetIds: sentDatasetIds}, datasets))
      .toEqual([{direction: TRANSFER_DIRECTION.SENT, text: `Sent changes in ${list}.`}]);
  });

  it('says a dataset with no name is unnamed', () => {
    expect(getSyncSummaryItems({sentDatasetIds: ['6']}, {6: {id: 6}}))
      .toEqual([{direction: TRANSFER_DIRECTION.SENT, text: 'Sent changes in an unnamed dataset.'}]);
  });

  // A step with nothing to do has nothing to say
  it('leaves out the steps that did nothing', () => {
    expect(getSyncSummaryItems({imageStatus: {success: 0}, receivedDatasetIds: [], sentDatasetIds: ['1']}, datasets))
      .toEqual([{direction: TRANSFER_DIRECTION.SENT, text: 'Sent changes in Bedding.'}]);
  });

  // Put together without asking, so the user is told which to look over
  it('names the Spots merged from both sides', () => {
    expect(getSyncSummaryItems({mergedSpotNames: ['Ridge', 'Creek'], sentDatasetIds: ['1']}, datasets)[1])
      .toEqual({direction: null, text: 'Combined changes from this device and the server in Ridge, Creek.'});
  });

  it('says the project was sent when only its own changes went up', () => {
    expect(getSyncSummaryItems({isProjectSent: true, sentDatasetIds: []}))
      .toEqual([{direction: TRANSFER_DIRECTION.SENT, text: 'Sent changes to the project.'}]);
  });

  it('says so when there was nothing to do', () => {
    expect(getSyncSummaryItems({})).toEqual([{direction: null, text: 'Everything was already up to date.'}]);
  });

  // Not up to date while Spots wait for the user to choose a copy
  it('says only that nothing moved when Spots are left in conflict', () => {
    expect(getSyncSummaryItems({conflictCount: 2}))
      .toEqual([{direction: null, text: 'Nothing new to send or bring in.'}]);
  });
});

// What differs inside a field, such as one value in one measurement, rather than the field as a whole
describe('the differences inside a field of a Spot', () => {
  const planar = {id: 'p1', label: 'Planar 1', strike: 120, dip: 30, modified_timestamp: 1};
  const linear = {id: 'l1', label: 'Linear 1', trend: 45};

  const planarStep = {deviceCount: 2, deviceName: 'Planar 1', devicePosition: 1, id: 'p1', nameKey: 'label',
    serverCount: 2, serverName: 'Planar 1', serverPosition: 1, type: undefined};

  it('gives only the value that differs, under the record it is in', () => {
    expect(getNestedDifferences([planar, linear], [{...planar, strike: 125, modified_timestamp: 2}, linear],
      [{key: 'orientation_data'}]))
      .toEqual([{device: 120, path: [{key: 'orientation_data'}, planarStep, {key: 'strike'}], server: 125}]);
  });

  // So the values of a record renamed or moved on one side can still be told to be one record's, and found in each list
  it('names and places a record as each side does', () => {
    const [{path}] = getNestedDifferences([planar], [linear, {...planar, label: 'Bedding'}]);
    expect(path[0]).toMatchObject({deviceName: 'Planar 1', devicePosition: 1, deviceCount: 1, serverName: 'Bedding',
      serverPosition: 2, serverCount: 2});
  });

  // So the field holding the name, which is shown with the record, is the one left out of its rows
  it('says which field a record is named by', () => {
    const [{path}] = getNestedDifferences([{id: 'r1', name: 'Granite'}], [{id: 'r1', name: 'Gabbro'}]);
    expect(path[0]).toMatchObject({deviceName: 'Granite', nameKey: 'name', serverName: 'Gabbro'});
  });

  it('gives a record on only one side whole, with nothing on the other', () => {
    const [difference] = getNestedDifferences([planar], [planar, linear]);
    expect(difference).toMatchObject({device: null, isRecord: true, server: linear});
    expect(difference.path[0]).toMatchObject({deviceName: null, devicePosition: null, id: 'l1', serverName: 'Linear 1',
      serverPosition: 2});
  });

  it('goes into records inside records, such as an associated orientation', () => {
    const withAssociated = {...planar, associated_orientation: [{id: 'a1', trend: 10}]};
    const changed = {...planar, associated_orientation: [{id: 'a1', trend: 12}]};
    expect(getNestedDifferences([withAssociated], [changed]).map(({path}) => path.map(step => step.key ?? step.id)))
      .toEqual([['p1', 'associated_orientation', 'a1', 'trend']]);
  });

  // No data is lost whichever copy's order is kept
  it('finds nothing in a list only in another order', () => {
    expect(getNestedDifferences([planar, linear], [linear, planar], [{key: 'orientation_data'}])).toEqual([]);
  });

  it('finds nothing where only the app\'s own fields differ, or one side left out what the other emptied', () => {
    expect(getNestedDifferences({...planar, notes: ''}, {...planar, modified_timestamp: 5})).toEqual([]);
  });
});

// The server's Spot gives the version of its file, as a string
describe('the images that differ between two copies of a Spot', () => {
  const PHOTO = {id: 17500000000003, title: 'Photo'};  // Never redrawn
  const SKETCH = {id: 17500000000004, modified_timestamp: 1760000000000};

  it('pairs an image redrawn on one side, one renamed, and one on only one side', () => {
    const renamedThere = {...PHOTO, title: 'Renamed'};
    const redrawnThere = {...SKETCH, modified_timestamp: '1770000000000'};
    const onlyThere = {id: 17500000000005};
    expect(getImagesThatDiffer([PHOTO, SKETCH], [renamedThere, redrawnThere, onlyThere], {})).toEqual([
      {deviceImage: PHOTO, serverImage: renamedThere},
      {deviceImage: SKETCH, serverImage: redrawnThere},
      {deviceImage: null, serverImage: onlyThere},
    ]);
  });

  // The server gives the id and version as strings, and its own address for the image, so the same image would otherwise
  // read as changed
  it('finds none for the same images, whatever the type of their id and version', () => {
    const sketchFromServer = {...SKETCH, id: String(SKETCH.id), modified_timestamp: '1760000000000', self: 'https://x'};
    expect(getImagesThatDiffer([PHOTO, SKETCH], [PHOTO, sketchFromServer], {})).toEqual([]);
  });

  it('does not make images only in another order a difference between two copies of a Spot', () => {
    const deviceSpot = {geometry: null, properties: {id: 1, images: [PHOTO, SKETCH]}};
    const reordered = {...deviceSpot, properties: {...deviceSpot.properties, images: [SKETCH, PHOTO]}};
    expect(getSpotDifferences(deviceSpot, reordered)).toEqual([]);
  });

  it('makes the images a difference between two copies of a Spot only when one of them differs', () => {
    const deviceSpot = {geometry: null, properties: {id: 1, images: [SKETCH], notes: 'a'}};
    const sameImages = {...deviceSpot, properties: {...deviceSpot.properties,
      images: [{...SKETCH, modified_timestamp: '1760000000000'}], notes: 'b'}};
    expect(getSpotDifferences(deviceSpot, sameImages).map(({key}) => key)).toEqual(['notes']);
  });

  // Its Spot came back from the server with the old version before the file redrawn here went up
  it('goes by the version of the file here where it is recorded', () => {
    const fromServer = {...SKETCH, modified_timestamp: String(SKETCH.modified_timestamp)};
    expect(getImagesThatDiffer([SKETCH], [fromServer], {[SKETCH.id]: 1770000000000}))
      .toEqual([{deviceImage: SKETCH, serverImage: fromServer}]);
    expect(getImagesThatDiffer([SKETCH], [fromServer], {})).toEqual([]);
  });

  it('gives an image deleted on one side with nothing on the other', () => {
    expect(getImagesThatDiffer([SKETCH], undefined, {})).toEqual([{deviceImage: SKETCH, serverImage: null}]);
  });
});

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
    expect(getSpotDifferences(deviceSpot, serverSpot)).toMatchObject([
      {device: deviceSpot.geometry, key: 'geometry', server: serverSpot.geometry},
      {device: 'Fault gouge', key: 'notes', server: 'Fault gouge, red'},
      {device: undefined, key: 'orientation_data', server: [{}]},
    ]);
  });

  // So the comparison works out what differs once, rather than again to show it
  it('gives with each field what differs inside it', () => {
    const deviceSpot = makeSpot(1, 9, {notes: 'Fault gouge'});
    const serverSpot = makeSpot(1, 7, {notes: 'Fault gouge, red'});
    expect(getSpotDifferences(deviceSpot, serverSpot)[0].differences)
      .toEqual([{device: 'Fault gouge', path: [{key: 'notes'}], server: 'Fault gouge, red'}]);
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
