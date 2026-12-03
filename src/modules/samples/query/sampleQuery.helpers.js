import {SAMPLE_FILTERS} from './sampleQuery.constants';
import {isEmpty} from '../../../shared/helpers';
import {getActivePredicates} from '../../../shared/ui/query/listQuery.helpers';
import {getSampleMetadata} from '../samples.helpers';

const SAMPLE_DATA_PREDICATES = {
  [SAMPLE_FILTERS.SAMPLE_IGSN]: sample => !isEmpty(sample.Sample_IGSN),
  [SAMPLE_FILTERS.IS_ON_MY_SESAR]: sample => !!sample.isOnMySesar,
};

// The Spots the Samples page lists, each with only its samples that pass every active Sample Data filter and then
// match the search, by their own name or their Sample Spot's. A Sample Spot is also kept when its name matches.
export const getSpotsWithSamplesMatching = (spotsToNarrow, {activeFilters, search}, spots) => {
  // A parent holds only a stub of a sample made into a Sample Spot, so its IGSN and the rest are read off that Spot
  const getSampleRecord = sample => spots[sample.id] ? getSampleMetadata(spots[sample.id]) : sample;
  let spotsNarrowed = spotsToNarrow;
  const predicates = getActivePredicates(SAMPLE_DATA_PREDICATES, activeFilters);
  if (!isEmpty(predicates)) {
    spotsNarrowed = spotsNarrowed.reduce((acc, spot) => {
      const samples = spot.properties.samples?.filter(
        sample => predicates.every(predicate => predicate(getSampleRecord(sample))));
      if (!isEmpty(samples)) acc.push({...spot, properties: {...spot.properties, samples}});
      return acc;
    }, []);
  }
  if (isEmpty(search)) return spotsNarrowed;
  const searchText = search.toLowerCase();
  return spotsNarrowed.reduce((acc, spot) => {
    const isSampleSpotMatch = spot.properties?.isSample && spot.properties?.name?.toLowerCase().includes(searchText);
    const samples = spot.properties.samples?.filter(
      sample => sample.sample_id_name?.toLowerCase().includes(searchText)
        || getSampleRecord(sample).sample_id_name?.toLowerCase().includes(searchText)) || [];
    if (isSampleSpotMatch || !isEmpty(samples)) acc.push({...spot, properties: {...spot.properties, samples}});
    return acc;
  }, []);
};
