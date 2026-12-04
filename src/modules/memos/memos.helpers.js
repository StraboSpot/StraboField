// The memos referencing a Spot
export const getMemosAtSpot = (memos, spotId) => (memos || []).filter(m => m.spots?.includes(spotId));

// The memos with an edited one put back in its own place, so saving an edit doesn't move it to the end
export const replaceMemo = (memos, editedMemo) => memos.map(m => m.id === editedMemo.id ? editedMemo : m);

// The memos this user may see. A memo marked only_me is its author's alone. One saved before authorship was
// recorded names no author, so it falls to whoever owns the project. The ids may differ in type, so they are
// compared as strings.
export const getVisibleMemos = (memos, straboUserId, ownerStraboUserId) => (memos || []).filter(
  m => m.report_privacy !== 'only_me'
    || String(m.straboUserId || ownerStraboUserId) === String(straboUserId));

// The memos this user may see, most recently edited first
export const getMemosToList = (memos, straboUserId, ownerStraboUserId) => getVisibleMemos(
  memos, straboUserId, ownerStraboUserId)
  .sort((a, b) => new Date(b.modified_timestamp) - new Date(a.modified_timestamp));

// The memos carrying a tag. A memo holds its own tag ids - the reverse of a tag, which holds its Spots - so a
// tag's memos are found by scanning the memos rather than by reading the tag
export const getMemosWithTag = (memos, tagId) => {
  const idText = tagId?.toString();
  return (memos || []).filter(memo => memo.tags?.some(id => id.toString() === idText));
};
