import {TAG_FORM_NAMES} from './tags.constants';
import {isEmpty} from '../../shared/helpers';
import {getLabel} from '../form/form.helpers';
import {PAGE_KEYS} from '../page/pageKeys.constants';

export const filterTagsByTagType = (tags, tagType) => {
  if (isEmpty(tagType)) return tags;
  return tags.filter(tag => tag.type?.toUpperCase().startsWith(tagType.toUpperCase()));
};

export const getFeatureLabel = (feature) => {
  return feature && (feature.label || feature.name_of_experiment || 'Unknown Name');
};

export const getTagLabel = (key) => {
  const formName = key && key === PAGE_KEYS.GEOLOGIC_UNITS ? TAG_FORM_NAMES.GEOLOGIC_UNIT : TAG_FORM_NAMES.TAGS;
  if (key) return getLabel(key, formName);
  return 'No Type Specified';
};

export const getTagTitle = tag => tag.name || '';

export const tagSpotExists = (tag, spot) => {
  if (isEmpty(tag.spots)) return false;
  const i = tag.spots.indexOf(spot.properties.id);
  return i !== -1;
};
