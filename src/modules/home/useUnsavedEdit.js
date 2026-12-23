import {useEffect, useId} from 'react';

import {useDispatch} from 'react-redux';

import {setUnsavedEdit} from './home.slice';

// Whether anything is open with changes not yet saved: a map edit, a Spot being drawn, or whatever useUnsavedEdit
// reports. Every sync waits for these, as one saved after a sync would go over what the sync brought in.
export const selectHasUnsavedEdits = state => state.map.isMapEditing || state.home.unsavedEditIds.length > 0;

// Reports that the page or modal calling it has unsaved changes, until they are saved or discarded or it closes
const useUnsavedEdit = (isUnsaved) => {
  /* Data Hooks */

  const dispatch = useDispatch();
  const id = useId();

  /* Side Effects */

  useEffect(() => {
    if (!isUnsaved) return;
    dispatch(setUnsavedEdit({id: id, isUnsaved: true}));
    return () => dispatch(setUnsavedEdit({id: id, isUnsaved: false}));
  }, [isUnsaved]);
};

export default useUnsavedEdit;
