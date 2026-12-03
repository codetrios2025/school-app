import axios from "axios";

const API = axios.create({
  baseURL: "http://localhost:5000/api",
});

API.interceptors.request.use((req) => {
  const token = localStorage.getItem("token");
  if (token) {
    req.headers.Authorization = `Bearer ${token}`;
  }
  const branchId = localStorage.getItem("branchId");
  const user = localStorage.getItem("user");
  if (branchId && user?.includes('"userType":"tenant"')) {
    req.headers["X-Branch-Id"] = branchId;
  }
  const academicYearId = localStorage.getItem("academicYearId");
  if (academicYearId) {
    req.headers["X-Academic-Year-Id"] = academicYearId;
  }
  return req;
});

export default API;
