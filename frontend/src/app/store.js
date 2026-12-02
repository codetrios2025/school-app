import { configureStore } from "@reduxjs/toolkit";
import authReducer from "../features/auth/authSlice";
import notificationReducer from "../features/notification/notificationSlice";
import academicYearReducer from "../features/academicYear/academicYearSlice";
import portalReducer from "../features/portal/portalSlice";

export const store = configureStore({
  reducer: {
    auth: authReducer,
    notification: notificationReducer,
    academicYear: academicYearReducer,
    portal: portalReducer,
  },
});
