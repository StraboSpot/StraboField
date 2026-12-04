import {Buffer} from 'buffer';

import RNFS from 'react-native-fs';

import installGlyphs from './installGlyphs';
import {OPEN_SANS_REGULAR_GLYPHS} from '../../../assets/glyphs/openSansRegularGlyphs';

const RANGES = Object.keys(OPEN_SANS_REGULAR_GLYPHS);
const sizeOf = range => Buffer.from(OPEN_SANS_REGULAR_GLYPHS[range], 'base64').length;
const writtenRanges = () => RNFS.writeFile.mock.calls.map(([path]) => path.split('/').pop().replace('.pbf', ''));

describe('installGlyphs', () => {
  beforeEach(() => jest.clearAllMocks());

  // Mapbox requests any 256-codepoint range a label uses; a missing file drops map tiles (#1043).
  it('bundles a file for every range Mapbox can request', () => {
    const expected = Array.from({length: 256}, (_, i) => `${i * 256}-${i * 256 + 255}`);
    expect(RANGES).toEqual(expected);
  });

  it('bundles real glyphs for General Punctuation (iOS Smart Punctuation)', () => {
    expect(sizeOf('8192-8447')).toBeGreaterThan(1000);
  });

  it('bundles real glyphs for Greek (σ, α, β in Spot names)', () => {
    expect(sizeOf('768-1023')).toBeGreaterThan(1000);
  });

  it('bundles real glyphs for Math Operators (≈ ≤ ≥)', () => {
    expect(sizeOf('8704-8959')).toBeGreaterThan(1000);
  });

  it('writes every range on a fresh install', async () => {
    RNFS.readDir.mockResolvedValueOnce([]);
    await installGlyphs();
    expect(writtenRanges()).toEqual(RANGES);
  });

  it('writes only ranges that are missing or differ in size', async () => {
    RNFS.exists.mockResolvedValueOnce(true);
    RNFS.readDir.mockResolvedValueOnce(RANGES
      .filter(range => range !== '512-767')
      .map(range => ({name: range + '.pbf', size: range === '8192-8447' ? 34 : sizeOf(range)})));
    await installGlyphs();
    expect(writtenRanges()).toEqual(['512-767', '8192-8447']);
  });
});
