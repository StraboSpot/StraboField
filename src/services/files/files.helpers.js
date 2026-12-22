import {TAG_TYPES} from '../../modules/tags/tags.constants';
import {getTemplateKeys, getTemplateList, setTemplateList} from '../../modules/templates/templates.helpers';
import {getTimestampFromId} from '../../shared/helpers';

export const getImageIds = (images) => {
  const imageIds = [];
  images.forEach(image => imageIds.push(image.id));
  console.log(imageIds);
  return imageIds;
};

// Sorts the image ids by what projectImages (serverImages) says of them: those whose file the server lacks or has an
// older copy of, as strings like verifyImages answers, and the rest, as they are, for verifyImages to be asked about.
// Those are the ones it does not list, as their Spot or memo is not uploaded yet, and the ones it seems to have, as
// the timestamp can be the one their Spot was sent with, with no file there. An image never redrawn has no
// modified_timestamp, so any copy on the server is current. One an older app uploaded with no timestamp is the one
// made when its id was.
export const getImageIdsToUpload = (images, serverImages) => {
  const serverTimestamps = new Map(serverImages.map(image => [String(image.id), image.modified_timestamp]));
  const imageIdsToUpload = [];
  const imageIdsToVerify = [];
  images.forEach((image) => {
    const serverTimestamp = serverTimestamps.get(String(image.id));
    const isNeeded = serverTimestamp === null || (serverTimestamp !== undefined
      && image.modified_timestamp > (Number(serverTimestamp) || getTimestampFromId(image.id)));
    if (isNeeded) imageIdsToUpload.push(String(image.id));
    else imageIdsToVerify.push(image.id);
  });
  return {imageIdsToUpload, imageIdsToVerify};
};

// Tags and geologic units share a store and are told apart by type. Spots and features are dropped because they
// reference this project's data and would not resolve in the project the backup is loaded into.
export const getTagsToBackup = (tags, isGeologicUnits) => {
  return (tags || []).reduce((acc, tag) => {
    const {spots, features, ...rest} = tag;
    return (isGeologicUnits && rest.type === TAG_TYPES.GEOLOGIC_UNIT)
    || (!isGeologicUnits && rest.type !== TAG_TYPES.GEOLOGIC_UNIT) ? [...acc, rest] : acc;
  }, []);
};

// Keeps only the template lists themselves — which templates are active is a per-project preference, not a template.
// Built through setTemplateList so a backup file keeps the shape of the templates it came from.
export const getTemplatesToBackup = (templates) => {
  return getTemplateKeys(templates).reduce((acc, key) => {
    const templatesForKey = getTemplateList(templates, key);
    if (Array.isArray(templatesForKey)) setTemplateList(acc, key, templatesForKey);
    return acc;
  }, {});
};
