import {replaceMemo} from './memos.helpers';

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
