import {SAMPLE_FILTERS} from './sampleQuery.constants';
import {getSpotsWithSamplesMatching} from './sampleQuery.helpers';

describe('getSpotsWithSamplesMatching', () => {
  const sampleWithIgsn = {Sample_IGSN: 'IEABC0001', id: 21, sample_id_name: 'Basalt A'};
  const sampleOnMySesar = {id: 22, isOnMySesar: true, sample_id_name: 'Granite B'};
  const spot = {properties: {id: 10, samples: [sampleWithIgsn, sampleOnMySesar]}};
  const otherSpot = {properties: {id: 11, samples: [sampleOnMySesar]}};
  const query = {activeFilters: [], search: ''};
  const spots = {};

  it('keeps every Spot as it is with no filter and no search', () => {
    expect(getSpotsWithSamplesMatching([spot, otherSpot], query, spots)).toEqual([spot, otherSpot]);
  });

  it('keeps each Spot with only its samples that pass the filters, dropping Spots left with none', () => {
    const igsnQuery = {...query, activeFilters: [SAMPLE_FILTERS.SAMPLE_IGSN]};
    expect(getSpotsWithSamplesMatching([spot, otherSpot], igsnQuery, spots))
      .toEqual([{properties: {id: 10, samples: [sampleWithIgsn]}}]);
  });

  it('keeps each Spot with only its samples whose name holds the search', () => {
    expect(getSpotsWithSamplesMatching([spot, otherSpot], {...query, search: 'GRANITE'}, spots)).toEqual([
      {properties: {id: 10, samples: [sampleOnMySesar]}},
      {properties: {id: 11, samples: [sampleOnMySesar]}},
    ]);
  });

  // A parent holds only a stub of each sample; the name is on the Sample Spot the stub points to
  it('matches a sample by the name on its Sample Spot', () => {
    const stub = {id: 31};
    const sampleSpot = {properties: {id: 31, isSample: true, samples: [{id: 31, sample_id_name: 'Schist C'}]}};
    const parent = {properties: {id: 30, samples: [stub]}};
    expect(getSpotsWithSamplesMatching([parent], {...query, search: 'schist'}, {31: sampleSpot})).toEqual([parent]);
  });

  it('filters a sample by the IGSN on its Sample Spot', () => {
    const stub = {id: 31};
    const sampleSpot = {properties: {id: 31, isSample: true, samples: [{Sample_IGSN: 'IEABC0002', id: 31}]}};
    const parent = {properties: {id: 30, samples: [stub]}};
    const igsnQuery = {...query, activeFilters: [SAMPLE_FILTERS.SAMPLE_IGSN]};
    expect(getSpotsWithSamplesMatching([parent], igsnQuery, {31: sampleSpot})).toEqual([parent]);
  });

  it('searches only the samples the filters left', () => {
    const igsnQuery = {activeFilters: [SAMPLE_FILTERS.SAMPLE_IGSN], search: 'granite'};
    expect(getSpotsWithSamplesMatching([spot], igsnQuery, spots)).toEqual([]);
  });
});
