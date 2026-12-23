import {createContext, useContext, useEffect} from 'react';

// What the check is while nothing is being edited
export const canLeave = () => true;

// A ref to the check that what is being edited in the main menu can be left. Provided by HomeContainer to whatever
// closes the main menu, which has to stop when the check resolves false.
export const LeaveMainMenuContext = createContext({current: canLeave});

export const useAskBeforeMainMenuCloses = (confirmLeave) => {
  const confirmLeaveRef = useContext(LeaveMainMenuContext);

  // Every render, so the check always works from this render's values
  useEffect(() => {
    confirmLeaveRef.current = confirmLeave;
    return () => {
      confirmLeaveRef.current = canLeave;
    };
  });
};
