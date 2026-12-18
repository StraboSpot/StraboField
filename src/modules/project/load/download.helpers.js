import {pluralize} from '../../../shared/helpers';
import {TRANSFER_DIRECTION} from '../../connections/connections.constants';

// What a project download brought in, from what initializeDownload reports, a row each. A project with no datasets on
// the server gets an empty one made here, which brought nothing in.
export const getDownloadSummaryItems = ({datasetCount, linkedSampleCount = 0, memoImageCount = 0, spotCount}) => {
  const items = [datasetCount > 0
    ? {direction: TRANSFER_DIRECTION.RECEIVED,
      text: `Downloaded ${pluralize(spotCount, 'Spot')} in ${pluralize(datasetCount, 'dataset')}.`}
    : {direction: null, text: 'The project had no datasets, so an empty one was made.'}];
  if (memoImageCount > 0) {
    items.push({direction: TRANSFER_DIRECTION.RECEIVED, text: `Downloaded ${pluralize(memoImageCount, 'memo image')}.`});
  }
  if (linkedSampleCount > 0) {
    items.push({direction: TRANSFER_DIRECTION.RECEIVED,
      text: `Updated the linked sample data of ${pluralize(linkedSampleCount, 'sample')}.`});
  }
  return items;
};
