import {getDownloadSummaryItems} from './download.helpers';
import {TRANSFER_DIRECTION} from '../../connections/connections.constants';

describe('getDownloadSummaryItems', () => {
  it('lists the Spots, memo images and linked sample data brought in', () => {
    expect(getDownloadSummaryItems({datasetCount: 2, linkedSampleCount: 1, memoImageCount: 3, spotCount: 1}))
      .toEqual([
        {direction: TRANSFER_DIRECTION.RECEIVED, text: 'Downloaded 1 Spot in 2 datasets.'},
        {direction: TRANSFER_DIRECTION.RECEIVED, text: 'Downloaded 3 memo images.'},
        {direction: TRANSFER_DIRECTION.RECEIVED, text: 'Updated the linked sample data of 1 sample.'},
      ]);
  });

  it('leaves out the memo images and linked sample data when there were none', () => {
    expect(getDownloadSummaryItems({datasetCount: 1, spotCount: 0}))
      .toEqual([{direction: TRANSFER_DIRECTION.RECEIVED, text: 'Downloaded 0 Spots in 1 dataset.'}]);
  });

  it('says a dataset was made for a project with none', () => {
    expect(getDownloadSummaryItems({datasetCount: 0, spotCount: 0}))
      .toEqual([{direction: null, text: 'The project had no datasets, so an empty one was made.'}]);
  });
});
