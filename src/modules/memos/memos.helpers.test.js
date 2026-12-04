import {getVisibleMemos, replaceMemo} from './memos.helpers';

describe('getVisibleMemos', () => {
  const mine = {id: 'a', straboUserId: 7};
  const theirs = {id: 'b', straboUserId: 3};
  const theirsPrivate = {id: 'c', report_privacy: 'only_me', straboUserId: 3};
  const noAuthorPrivate = {id: 'd', report_privacy: 'only_me'};

  it('hides another user\'s only_me memo', () => {
    expect(getVisibleMemos([mine, theirs, theirsPrivate], 7, 3)).toEqual([mine, theirs]);
  });

  it('shows an only_me memo to its author, comparing ids of different types', () => {
    expect(getVisibleMemos([theirsPrivate], '3', 7)).toEqual([theirsPrivate]);
  });

  it('gives an only_me memo with no author to the project owner', () => {
    expect(getVisibleMemos([noAuthorPrivate], 3, 3)).toEqual([noAuthorPrivate]);
    expect(getVisibleMemos([noAuthorPrivate], 7, 3)).toEqual([]);
  });
});

describe('replaceMemo', () => {
  const memos = [{id: 'a', subject: 'First'}, {id: 'b', subject: 'Second'}, {id: 'c', subject: 'Third'}];

  it('puts an edited memo back in its own place rather than at the end', () => {
    const editedMemo = {id: 'a', subject: 'First, edited'};
    expect(replaceMemo(memos, editedMemo)).toEqual([editedMemo, memos[1], memos[2]]);
  });

  it('leaves the other memos as they were', () => {
    const updatedMemos = replaceMemo(memos, {id: 'b', subject: 'Second, edited'});
    expect(updatedMemos[0]).toBe(memos[0]);
    expect(updatedMemos[2]).toBe(memos[2]);
  });

  it('leaves the list it was given unchanged', () => {
    replaceMemo(memos, {id: 'c', subject: 'Third, edited'});
    expect(memos[2].subject).toBe('Third');
  });
});
