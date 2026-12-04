import {migrateMemosPageKey} from './notebook.slice';
import {PAGE_KEYS} from '../page/pageKeys.constants';

// The Memos page's key was 'reports' before memos were renamed in code, and each device keeps the pages it has turned
// on, so the store's persist migration hands the saved list to this
describe('migrateMemosPageKey', () => {
  it('turns the old Memos page key into the new one, keeping its place', () => {
    expect(migrateMemosPageKey(['notes', 'reports', 'tags'])).toEqual(['notes', PAGE_KEYS.MEMOS, 'tags']);
  });

  it('leaves a list without the old key as it was', () => {
    expect(migrateMemosPageKey(['notes', PAGE_KEYS.MEMOS])).toEqual(['notes', PAGE_KEYS.MEMOS]);
  });

  it('keeps the Memos page once when the list somehow holds both keys', () => {
    expect(migrateMemosPageKey(['reports', 'notes', PAGE_KEYS.MEMOS])).toEqual([PAGE_KEYS.MEMOS, 'notes']);
  });

  it('hands back anything that is not a list untouched', () => {
    expect(migrateMemosPageKey(undefined)).toBeUndefined();
    expect(migrateMemosPageKey(null)).toBeNull();
  });
});
