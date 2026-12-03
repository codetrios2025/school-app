import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import API from "../../services/api";

export const fetchMyPermissions = createAsyncThunk(
  "auth/fetchMyPermissions",
  async (_, { rejectWithValue }) => {
    try {
      const response = await API.get("/roles/me/permissions");
      return response.data.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || "Unable to verify your permissions.",
      );
    }
  },
  {
    condition: (_, { getState }) =>
      getState().auth.permissionsStatus !== "loading",
  },
);

const initialState = {
  token: localStorage.getItem("token") || null,
  user: JSON.parse(localStorage.getItem("user")) || null,
  permissions: [],
  permissionModules: [],
  permissionActions: [],
  permissionsStatus: "idle",
  permissionsError: null,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    passwordChanged: (state) => {
      if (!state.user) return;
      state.user.mustChangePassword = false;
      localStorage.setItem("user", JSON.stringify(state.user));
    },
    loginSuccess: (state, action) => {
      state.token = action.payload.token;
      state.user = action.payload.user;
      state.permissions = [];
      state.permissionModules = [];
      state.permissionActions = [];
      state.permissionsStatus = "idle";
      state.permissionsError = null;

      localStorage.setItem("token", action.payload.token);
      localStorage.setItem("user", JSON.stringify(action.payload.user));
      if (action.payload.user.branchId) {
        localStorage.setItem("branchId", action.payload.user.branchId);
      } else {
        localStorage.removeItem("branchId");
        sessionStorage.removeItem("platformOriginToken");
        sessionStorage.removeItem("platformOriginUser");
      }
    },

    logout: (state) => {
      state.token = null;
      state.user = null;
      state.permissions = [];
      state.permissionModules = [];
      state.permissionActions = [];
      state.permissionsStatus = "idle";
      state.permissionsError = null;

      localStorage.removeItem("token");
      localStorage.removeItem("user");
      localStorage.removeItem("branchId");
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchMyPermissions.pending, (state) => {
        state.permissionsStatus = "loading";
        state.permissionsError = null;
      })
      .addCase(fetchMyPermissions.fulfilled, (state, action) => {
        state.permissions = action.payload.permissions || [];
        state.permissionModules = action.payload.modules || [];
        state.permissionActions = action.payload.actions || [];
        state.permissionsStatus = "succeeded";
        if (state.user) {
          state.user = {
            ...state.user,
            roleId: action.payload.roleId || null,
            roleName: action.payload.roleName || state.user.roleName,
            organizationId: action.payload.organizationId || state.user.organizationId,
            branchId: action.payload.branchId || state.user.branchId,
            moduleAvailability: action.payload.moduleAvailability || {},
            tenantReadOnly: Boolean(action.payload.tenantReadOnly),
            readOnlyReason: action.payload.readOnlyReason || "",
          };
          localStorage.setItem("user", JSON.stringify(state.user));
        }
      })
      .addCase(fetchMyPermissions.rejected, (state, action) => {
        state.permissions = [];
        state.permissionsStatus = "failed";
        state.permissionsError =
          action.payload || "Unable to verify your permissions.";
      });
  },
});

export const { loginSuccess, logout, passwordChanged } = authSlice.actions;
export default authSlice.reducer;
