import {getTimestampFromId} from '../../shared/helpers';

// A redrawn image keeps its id, so its file is synced by version: the device's file goes up when it is newer than the
// server's, and the server's comes down when it is newer than the device's. imageFileVersions (connections slice)
// records the version of the file here for each image that needs it, as a Spot does not say it: once the server has an
// image's file, every Spot it gives back carries that file's version, whatever version the Spot was sent with. 0 is a
// file to throw away, as the user kept the server's copy of its Spot.

// The version of an image as its Spot gives it: when it was last redrawn, or for one never redrawn when it was made, as
// its upload sends (useUploadImages). A number, as a Spot from the server holds it as a string and one made here as a
// number.
export const getImageVersion = image => Number(image.modified_timestamp) || getTimestampFromId(image.id);

// The version of the file here: as recorded, or with no record, the one its Spot gives
export const getFileVersion = (image, fileVersions) => fileVersions[image.id] ?? getImageVersion(image);

// Every image in the Spots and memos given
export const getImagesOf = (spots, memos) => [
  ...(spots ?? []).flatMap(spot => spot?.properties?.images ?? []),
  ...(memos ?? []).flatMap(memo => memo.images ?? []),
];

// When a load changes the version of an image with no record, the file here is still the one its Spot gave before, so
// that is recorded. A recorded file has not changed with the load. An image new here has no file yet to record.
export const getFileVersionChanges = (imagesBefore, imagesAfter, fileVersions) => {
  const imagesBeforeById = new Map(imagesBefore.map(image => [String(image.id), image]));
  return Object.fromEntries(imagesAfter.flatMap((image) => {
    const imageBefore = imagesBeforeById.get(String(image.id));
    if (!imageBefore || fileVersions[image.id] !== undefined
      || getImageVersion(imageBefore) === getImageVersion(image)) return [];
    return [[image.id, getImageVersion(imageBefore)]];
  }));
};

// The server's copy of these Spots kept over this device's: each file here other than the version the server's Spot
// gives is thrown away (0), so it is not uploaded and the server's is downloaded in its place
export const getDiscardedFileVersions = (localImages, serverImages, fileVersions) => {
  const localImagesById = new Map(localImages.map(image => [String(image.id), image]));
  return Object.fromEntries(serverImages.flatMap((image) => {
    const localImage = localImagesById.get(String(image.id));
    return localImage && getFileVersion(localImage, fileVersions) !== getImageVersion(image) ? [[image.id, 0]] : [];
  }));
};

// This device's copy of these Spots kept over the server's: each file here other than the version the server's Spot
// gives is recorded as now, so it goes up over the server's, as the Spots holding them are stamped now to do. The
// server takes whatever file it is sent last. A file that may be behind (isFileMaybeBehind) is not what this device's
// Spot says, so it is left for the server's newer one rather than sent over it.
export const getKeptDeviceFileVersions = (localImages, serverImages, fileVersions, now) => {
  const serverImagesById = new Map(serverImages.map(image => [String(image.id), image]));
  return Object.fromEntries(localImages.flatMap((image) => {
    const serverImage = serverImagesById.get(String(image.id));
    return serverImage && !isFileMaybeBehind(image, fileVersions)
    && getFileVersion(image, fileVersions) !== getImageVersion(serverImage) ? [[image.id, now]] : [];
  }));
};

// Whether the server may have a newer file than the one here: its Spot gives a newer version, or the file is thrown away
export const isFileMaybeBehind = (image, fileVersions) => {
  const fileVersion = fileVersions[image.id];
  return fileVersion !== undefined && (fileVersion === 0 || getImageVersion(image) > fileVersion);
};

// projectImages' answer as id → the version of the server's file, for each it has a file for (null is none). An older
// app uploaded without a timestamp (""), from before an image could be redrawn under its id, so that file is the one
// made when its id was.
export const getServerFileVersions = serverImages => Object.fromEntries(serverImages
  .filter(image => image.modified_timestamp !== null && image.modified_timestamp !== undefined)
  .map(image => [String(image.id), getImageVersion(image)]));

// The ids of files thrown away for the server's (0) that the server has no file for (null), going by projectImages'
// answer. Each is the only copy there is, so it is to be kept, and sent.
export const getDiscardedIdsWithNoServerFile = (images, fileVersions, serverImages) => {
  const idsWithNoFile = new Set(serverImages.filter(image => image.modified_timestamp === null)
    .map(image => String(image.id)));
  return images.filter(image => fileVersions[image.id] === 0 && idsWithNoFile.has(String(image.id)))
    .map(image => image.id);
};

// The ids of the images the server has a newer file for than the one recorded here
export const getImageIdsToRedownload = (images, fileVersions, serverVersions) => images
  .filter(image => fileVersions[image.id] !== undefined && serverVersions[String(image.id)] > fileVersions[image.id])
  .map(image => image.id);
