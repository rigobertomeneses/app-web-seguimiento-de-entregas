import { configureStore } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';
import { connectionSlice, daySlice, driverSlice, preferencesSlice, sessionSlice, shiftSlice } from './slices';

export const store = configureStore({
  reducer: {
    session: sessionSlice.reducer,
    driver: driverSlice.reducer,
    connection: connectionSlice.reducer,
    shift: shiftSlice.reducer,
    preferences: preferencesSlice.reducer,
    day: daySlice.reducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();

export { actions } from './slices';
