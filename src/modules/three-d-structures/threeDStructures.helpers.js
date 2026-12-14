import {toTitleCase} from '../../shared/helpers';
import {getLabel} from '../form/form.helpers';

export const getThreeDStructureTitle = (threeDStructure) => {
  const firstClassTitle = toTitleCase(threeDStructure.type || '3D Structure');
  const secondClassTitle = getLabel(threeDStructure.feature_type || threeDStructure.fault_or_sz_type,
    ['_3d_structures', threeDStructure.type]).toUpperCase();
  return firstClassTitle + ' - ' + secondClassTitle;
};
