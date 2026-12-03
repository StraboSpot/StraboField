import {IMAGE_FILTERS} from './imageQuery.constants';
import {
  canFiltersShowMemoImages,
  canFiltersShowSpotImages,
  getImagesMatching,
  getReportsWithImagesMatching,
  getSpotsWithImagesMatching,
} from './imageQuery.helpers';
import {SPOT_FILTERS} from '../../spots/query/spotQuery.constants';

describe('canFiltersShowMemoImages', () => {
  it('shows memo images with no filter, an Image Data filter or In Memos', () => {
    expect(canFiltersShowMemoImages([])).toBe(true);
    expect(canFiltersShowMemoImages([IMAGE_FILTERS.PHOTO])).toBe(true);
    expect(canFiltersShowMemoImages([IMAGE_FILTERS.IN_MEMOS, IMAGE_FILTERS.IN_SPOTS])).toBe(true);
  });

  it('hides them under a Source filter without In Memos', () => {
    expect(canFiltersShowMemoImages([IMAGE_FILTERS.IN_SPOTS, IMAGE_FILTERS.IN_SAMPLES])).toBe(false);
  });

  // Memos aren't in a dataset or on the map
  it('hides them under Recent Views or Map Extent, even with In Memos', () => {
    expect(canFiltersShowMemoImages([SPOT_FILTERS.RECENT_VIEWS])).toBe(false);
    expect(canFiltersShowMemoImages([SPOT_FILTERS.MAP_EXTENT, IMAGE_FILTERS.IN_MEMOS])).toBe(false);
  });
});

describe('canFiltersShowSpotImages', () => {
  it('shows Spot and Sample images with no Source filter', () => {
    expect(canFiltersShowSpotImages([])).toBe(true);
    expect(canFiltersShowSpotImages([SPOT_FILTERS.MAP_EXTENT, IMAGE_FILTERS.SKETCH])).toBe(true);
  });

  it('shows them under In Spots or In Samples', () => {
    expect(canFiltersShowSpotImages([IMAGE_FILTERS.IN_SPOTS])).toBe(true);
    expect(canFiltersShowSpotImages([IMAGE_FILTERS.IN_SAMPLES, IMAGE_FILTERS.IN_MEMOS])).toBe(true);
  });

  it('hides them under In Memos alone', () => {
    expect(canFiltersShowSpotImages([IMAGE_FILTERS.IN_MEMOS])).toBe(false);
  });
});

describe('getImagesMatching', () => {
  const photo = {caption: 'Outcrop', id: 1, image_type: 'photo', title: 'North Face'};
  const sketch = {id: 2, image_type: 'sketch', title: 'Fold sketch'};
  const untitled = {id: 3, image_type: 'photo'};
  const images = [photo, sketch, untitled];

  it('keeps every image with no filter and no search', () => {
    expect(getImagesMatching(images, [], '')).toEqual(images);
  });

  it('keeps only the images passing every active Image Data filter', () => {
    expect(getImagesMatching(images, [IMAGE_FILTERS.PHOTO], '')).toEqual([photo, untitled]);
    expect(getImagesMatching(images, [IMAGE_FILTERS.PHOTO, IMAGE_FILTERS.DESCRIPTION], '')).toEqual([photo]);
  });

  it('ignores filters that are not about images', () => {
    expect(getImagesMatching(images, [SPOT_FILTERS.MAP_EXTENT, IMAGE_FILTERS.IN_MEMOS], '')).toEqual(images);
  });

  it('keeps only the images whose title holds the search, whatever its case', () => {
    expect(getImagesMatching(images, [], 'FOLD')).toEqual([sketch]);
  });

  it('gives an empty list for missing images', () => {
    expect(getImagesMatching(undefined, [], '')).toEqual([]);
  });
});

describe('getReportsWithImagesMatching', () => {
  const photo = {id: 1, image_type: 'photo', title: 'Contact'};
  const sketch = {id: 2, image_type: 'sketch', title: 'Fold'};
  const reports = [
    {id: 'a', images: [photo, sketch]},
    {id: 'b', images: [sketch]},
  ];

  it('lists every memo with no filter and no search', () => {
    expect(getReportsWithImagesMatching(reports, {activeFilters: [], search: ''})).toEqual(reports);
  });

  it('keeps only the images that pass the filters, dropping memos left with none', () => {
    expect(getReportsWithImagesMatching(reports, {activeFilters: [IMAGE_FILTERS.PHOTO], search: ''}))
      .toEqual([{id: 'a', images: [photo]}]);
  });

  it('keeps only the images whose title holds the search', () => {
    expect(getReportsWithImagesMatching(reports, {activeFilters: [], search: 'fold'}))
      .toEqual([{id: 'a', images: [sketch]}, {id: 'b', images: [sketch]}]);
  });

  it('lists none under a filter memos cannot pass', () => {
    expect(getReportsWithImagesMatching(reports, {activeFilters: [IMAGE_FILTERS.IN_SPOTS], search: ''})).toEqual([]);
    expect(getReportsWithImagesMatching(reports, {activeFilters: [SPOT_FILTERS.MAP_EXTENT], search: ''}))
      .toEqual([]);
  });
});

describe('getSpotsWithImagesMatching', () => {
  const photo = {id: 1, image_type: 'photo', title: 'Contact'};
  const sketch = {id: 2, image_type: 'sketch', title: 'Fold'};
  const spot = {properties: {id: 10, images: [photo, sketch]}};
  const sampleSpot = {properties: {id: 11, images: [sketch], isSample: true}};
  const spotWithoutImages = {properties: {id: 12}};
  const spots = [spot, sampleSpot, spotWithoutImages];
  const query = {activeFilters: [], search: ''};

  it('keeps the Spots with images, unchanged, with nothing to narrow them by', () => {
    const spotsListed = getSpotsWithImagesMatching(spots, query);
    expect(spotsListed).toEqual([spot, sampleSpot]);
    expect(spotsListed[0]).toBe(spot);
  });

  it('keeps only the sources checked', () => {
    expect(getSpotsWithImagesMatching(spots, {...query, activeFilters: [IMAGE_FILTERS.IN_SAMPLES]}))
      .toEqual([sampleSpot]);
    expect(getSpotsWithImagesMatching(spots, {...query, activeFilters: [IMAGE_FILTERS.IN_MEMOS]})).toEqual([]);
  });

  it('keeps each Spot with only its matching images, dropping Spots left with none', () => {
    expect(getSpotsWithImagesMatching(spots, {...query, activeFilters: [IMAGE_FILTERS.PHOTO]}))
      .toEqual([{properties: {id: 10, images: [photo]}}]);
  });
});
