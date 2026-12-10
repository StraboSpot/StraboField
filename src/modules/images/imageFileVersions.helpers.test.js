import {
  getDiscardedFileVersions,
  getDiscardedIdsWithNoServerFile,
  getFileVersionChanges,
  getImageIdsToRedownload,
  getKeptDeviceFileVersions,
  getServerFileVersions,
  isFileMaybeBehind,
} from './imageFileVersions.helpers';

const PHOTO = {id: 17500000000003};  // Never redrawn, so made at 1750000000000
const SKETCH = {id: 17500000000004, modified_timestamp: 1760000000000};

describe('getFileVersionChanges', () => {
  it('records the file here as the version the image had, when a load brings it redrawn', () => {
    const redrawn = {...SKETCH, modified_timestamp: 1770000000000};
    expect(getFileVersionChanges([PHOTO, SKETCH], [{...PHOTO, modified_timestamp: 1770000000000}, redrawn], {}))
      .toEqual({[PHOTO.id]: 1750000000000, [SKETCH.id]: SKETCH.modified_timestamp});
  });

  // Such as one redrawn here and not yet uploaded, whose Spot comes back with the version of the server's file
  it('leaves a file already recorded, as the load did not change it', () => {
    const fromServer = {...SKETCH, modified_timestamp: '1750000000000'};
    expect(getFileVersionChanges([SKETCH], [fromServer], {[SKETCH.id]: 1770000000000})).toEqual({});
  });

  // A Spot from the server holds the version as a string, one made here as a number
  it('records nothing for an image that only came back from the server with its version as a string', () => {
    const fromServer = {...SKETCH, modified_timestamp: String(SKETCH.modified_timestamp)};
    expect(getFileVersionChanges([SKETCH], [fromServer], {})).toEqual({});
  });

  it('records nothing for an image unchanged or new here', () => {
    expect(getFileVersionChanges([SKETCH], [SKETCH, PHOTO], {})).toEqual({});
  });
});

describe('getDiscardedFileVersions', () => {
  it('throws away a file here other than the version of the server\'s copy kept', () => {
    const redrawnHere = {...SKETCH, modified_timestamp: 1770000000000};
    expect(getDiscardedFileVersions([redrawnHere, PHOTO], [SKETCH, PHOTO], {[SKETCH.id]: 1770000000000}))
      .toEqual({[SKETCH.id]: 0});
  });

  it('keeps a file that is the server\'s version', () => {
    expect(getDiscardedFileVersions([SKETCH], [{...SKETCH, modified_timestamp: '1760000000000'}], {})).toEqual({});
  });
});

describe('getKeptDeviceFileVersions', () => {
  // The server takes whatever file it is sent last, so the one here goes up as the newest
  it('records a file here other than the server\'s version as now, so it goes up over the server\'s', () => {
    const redrawnThere = {...SKETCH, modified_timestamp: '1770000000000'};
    expect(getKeptDeviceFileVersions([SKETCH, PHOTO], [redrawnThere, PHOTO], {}, 1780000000000))
      .toEqual({[SKETCH.id]: 1780000000000});
  });

  it('leaves a file that is already the server\'s version', () => {
    expect(getKeptDeviceFileVersions([SKETCH], [{...SKETCH, modified_timestamp: '1760000000000'}], {}, 1780000000000))
      .toEqual({});
  });

  // Not the picture this device's Spot says, so sent as the newest it would replace the server's newer one
  it('leaves a file that is behind its Spot, or thrown away', () => {
    const serverImages = [{...SKETCH, modified_timestamp: '1770000000000'}];
    expect(getKeptDeviceFileVersions([SKETCH], serverImages, {[SKETCH.id]: 1750000000000}, 1780000000000))
      .toEqual({});
    expect(getKeptDeviceFileVersions([SKETCH], serverImages, {[SKETCH.id]: 0}, 1780000000000)).toEqual({});
  });
});

describe('isFileMaybeBehind', () => {
  it('is when the Spot gives a newer version than the file recorded, or the file is thrown away', () => {
    expect(isFileMaybeBehind(SKETCH, {[SKETCH.id]: 1750000000000})).toBe(true);
    expect(isFileMaybeBehind(SKETCH, {[SKETCH.id]: 0})).toBe(true);
  });

  it('is not for a file as new as its Spot says, newer, or never recorded', () => {
    expect(isFileMaybeBehind(SKETCH, {[SKETCH.id]: SKETCH.modified_timestamp})).toBe(false);
    expect(isFileMaybeBehind(SKETCH, {[SKETCH.id]: 1770000000000})).toBe(false);
    expect(isFileMaybeBehind(SKETCH, {})).toBe(false);
  });
});

describe('getServerFileVersions', () => {
  it('gives the version of each file the server has', () => {
    expect(getServerFileVersions([{id: 1, modified_timestamp: '1760000000000'}, {id: 3, modified_timestamp: null}]))
      .toEqual({1: 1760000000000});
  });

  // An older app uploaded without one, from before an image could be redrawn under its id
  it('takes a file with no version as the one made when its id was', () => {
    expect(getServerFileVersions([{id: PHOTO.id, modified_timestamp: ''}])).toEqual({[PHOTO.id]: 1750000000000});
  });
});

describe('getDiscardedIdsWithNoServerFile', () => {
  // The only copy there is, so it is kept after all
  it('finds a file thrown away for the server\'s when the server has no file for it', () => {
    const serverImages = [{id: SKETCH.id, modified_timestamp: null}, {id: PHOTO.id, modified_timestamp: null}];
    expect(getDiscardedIdsWithNoServerFile([SKETCH, PHOTO], {[SKETCH.id]: 0}, serverImages)).toEqual([SKETCH.id]);
  });

  it('leaves one the server has a file for, or does not list', () => {
    expect(getDiscardedIdsWithNoServerFile([SKETCH], {[SKETCH.id]: 0}, [{id: SKETCH.id, modified_timestamp: '1'}]))
      .toEqual([]);
    expect(getDiscardedIdsWithNoServerFile([SKETCH], {[SKETCH.id]: 0}, [])).toEqual([]);
  });
});

describe('getImageIdsToRedownload', () => {
  it('takes a file only when the server\'s is newer than the one recorded here', () => {
    const fileVersions = {[PHOTO.id]: 1750000000000, [SKETCH.id]: 1750000000000};
    const serverVersions = {[PHOTO.id]: 1750000000000, [SKETCH.id]: 1760000000000};
    expect(getImageIdsToRedownload([PHOTO, SKETCH], fileVersions, serverVersions)).toEqual([SKETCH.id]);
  });

  it('takes the server\'s file in place of one thrown away', () => {
    expect(getImageIdsToRedownload([SKETCH], {[SKETCH.id]: 0}, {[SKETCH.id]: 1750000000000})).toEqual([SKETCH.id]);
  });

  // Redrawn here and not uploaded yet: it goes up instead
  it('leaves a file newer than the server\'s, and one never recorded', () => {
    expect(getImageIdsToRedownload([SKETCH], {[SKETCH.id]: 1770000000000}, {[SKETCH.id]: 1760000000000})).toEqual([]);
    expect(getImageIdsToRedownload([SKETCH], {}, {[SKETCH.id]: 1770000000000})).toEqual([]);
  });
});
