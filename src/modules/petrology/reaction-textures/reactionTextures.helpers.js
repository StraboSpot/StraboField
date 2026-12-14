import {getLabels} from '../../form/form.helpers';

export const getReactionTextureTitle = (item) => {
  const formName = ['pet', 'reactions'];
  return (item.reactions || 'Unknown')
    + (item.based_on && (' - ' + getLabels(item.based_on, formName).toUpperCase()));
};
