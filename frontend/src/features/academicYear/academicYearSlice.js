import { createSlice } from "@reduxjs/toolkit";
import { loginSuccess, logout } from "../auth/authSlice";

const storedYearId = localStorage.getItem("academicYearId") || null;

const academicYearSlice = createSlice({
  name: "academicYear",
  initialState: {
    years: [],
    selectedYearId: storedYearId,
    refreshVersion: 0,
  },
  reducers: {
    setAcademicYears: (state, action) => {
      state.years = action.payload || [];
      const selectedExists = state.years.some(
        (year) => year._id === state.selectedYearId,
      );
      if (!selectedExists) {
        const currentYear = state.years.find((year) => year.isCurrent);
        state.selectedYearId = currentYear?._id || null;
        if (state.selectedYearId) {
          localStorage.setItem("academicYearId", state.selectedYearId);
        } else {
          localStorage.removeItem("academicYearId");
        }
      }
    },
    selectAcademicYear: (state, action) => {
      state.selectedYearId = action.payload || null;
      if (state.selectedYearId) {
        localStorage.setItem("academicYearId", state.selectedYearId);
      } else {
        localStorage.removeItem("academicYearId");
      }
    },
    refreshAcademicYears: (state) => {
      state.refreshVersion += 1;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loginSuccess, (state) => {
        state.years = [];
        state.selectedYearId = null;
        localStorage.removeItem("academicYearId");
      })
      .addCase(logout, (state) => {
        state.years = [];
        state.selectedYearId = null;
        localStorage.removeItem("academicYearId");
      });
  },
});

export const {
  refreshAcademicYears,
  selectAcademicYear,
  setAcademicYears,
} = academicYearSlice.actions;
export default academicYearSlice.reducer;
