import { createSlice } from "@reduxjs/toolkit";
import { loginSuccess, logout } from "../auth/authSlice";

const portalSlice = createSlice({
  name: "portal",
  initialState: {
    children: [],
    selectedStudentId: null,
    childrenStatus: "idle",
    childrenError: null,
  },
  reducers: {
    portalChildrenRequested: (state) => {
      state.childrenStatus = "loading";
      state.childrenError = null;
    },
    setPortalChildren: (state, action) => {
      state.children = action.payload || [];
      const selectedExists = state.children.some(
        (student) => student._id === state.selectedStudentId,
      );
      if (!selectedExists) state.selectedStudentId = state.children[0]?._id || null;
      state.childrenStatus = "succeeded";
      state.childrenError = null;
    },
    portalChildrenFailed: (state, action) => {
      state.childrenStatus = "failed";
      state.childrenError = action.payload || "Unable to load linked students";
    },
    selectPortalStudent: (state, action) => {
      state.selectedStudentId = action.payload || null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loginSuccess, () => ({
        children: [],
        selectedStudentId: null,
        childrenStatus: "idle",
        childrenError: null,
      }))
      .addCase(logout, () => ({
        children: [],
        selectedStudentId: null,
        childrenStatus: "idle",
        childrenError: null,
      }));
  },
});

export const {
  portalChildrenFailed,
  portalChildrenRequested,
  selectPortalStudent,
  setPortalChildren,
} = portalSlice.actions;
export default portalSlice.reducer;
