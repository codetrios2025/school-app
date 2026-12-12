import { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Navigate, Route, Routes } from "react-router-dom";
import { fetchMyPermissions } from "../features/auth/authSlice";
import AssignmentPage from "../pages/AssignmentPage";
import AssignmentSubmissionsPage from "../pages/AssignmentSubmissionsPage";
import AttendancePage from "../pages/AttendancePage";
import ClassPage from "../pages/ClassPage";
import Dashboard from "../pages/Dashboard/Dashboard";
import FeePage from "../pages/FeePage";
import Login from "../components/Common/LoginScreen/Login";
import MyAttendance from "../pages/StudentAttendanceHistory";
import NoAccessPage from "../pages/NoAccessPage";
import NotificationHistory from "../pages/NotificationHistory";
import NotificationInbox from "../pages/NotificationInbox";
import NotificationPage from "../pages/NotificationPage";
import Register from "../pages/Register";
import ReportPage from "../pages/ReportPage";
import SchoolSettingsPage from "../pages/SchoolSettingsPage";
import StudentList from "../pages/Students/StudentList";
import StudentLayout from "../pages/Students/StudentLayout";
import AddStudent from "../pages/Students/AddStudent";
import StudentDetails from "../pages/Students/StudentDetails";
import StudentAttendanceHistory from "../pages/StudentAttendanceHistory";
import SubjectPage from "../pages/SubjectPage";
import TeacherDetails from "../pages/Teachers/TeacherDetails";
import TeacherLayout from "../pages/Teachers/TeacherLayout";
import TeacherList from "../pages/Teachers/TeacherList";
import RolesPage from "../pages/RolesPage";
import AcademicYearPage from "../pages/AcademicYearPage";
import PromotionPage from "../pages/PromotionPage";
import ExamsPage from "../pages/ExamsPage";
import TimetablePage from "../pages/TimetablePage";
import DashboardLayout from "../layouts/DashboardLayout";
import PermissionRoute from "../components/PermissionRoute";
import PrivateRoute from "../components/PrivateRoute";
import ChangePassword from "../pages/ChangePassword";
import PortalPage from "../pages/PortalPage";
import PlatformLayout from "../layouts/PlatformLayout";
import PlatformDashboard from "../pages/Platform/PlatformDashboard";
import PlatformSection from "../pages/Platform/PlatformSection";
import TenantAdminPage from "../pages/TenantAdminPage";
import OrganizationDetail from "../pages/Platform/OrganizationDetail";
import ChooseBranchPage from "../pages/ChooseBranchPage";
import BranchDetailPage from "../pages/BranchDetailPage";
import UsersStaffPage from "../pages/UsersStaffPage";
import CommunicationPage from "../pages/CommunicationPage";
import EventsPage from "../pages/EventsPage";
import DataManagementPage from "../pages/DataManagementPage";
import AdmissionsPage from "../pages/AdmissionsPage";
import PublicAdmissionsForm from "../pages/PublicAdmissionsForm";
import CertificatesPage from "../pages/CertificatesPage";
import IDCardsPage from "../pages/IDCardsPage";
import CertificateVerificationPage from "../pages/CertificateVerificationPage";
import IDCardScanPage from "../pages/IDCardScanPage";
import StaffPage from "../pages/StaffPage";
import StaffAttendancePage from "../pages/StaffAttendancePage";
import LeavePage from "../pages/LeavePage";
import MyHRPage from "../pages/MyHRPage";
import PayrollPage from "../pages/PayrollPage";
import LibraryPage from "../pages/LibraryPage";
import MyLibraryPage from "../pages/MyLibraryPage";
import TransportPage from "../pages/TransportPage";
import MyTransportPage from "../pages/MyTransportPage";

export default function AppRoutes() {
  const dispatch = useDispatch();
  const { token, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (token && user?.userType !== "platform") dispatch(fetchMyPermissions());
  }, [dispatch, token, user?.userType]);

  return (
    <Routes>
      <Route path="/" element={<Login />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/apply/:schoolSlug" element={<PublicAdmissionsForm />} />
      <Route path="/verify/:token" element={<CertificateVerificationPage />} />
      <Route
        path="/choose-branch"
        element={<PrivateRoute><ChooseBranchPage /></PrivateRoute>}
      />
      <Route
        path="/platform/login"
        element={token && user?.userType === "tenant"
          ? <Navigate to="/dashboard" replace />
          : <Login platform />}
      />
      <Route path="/platform" element={<PlatformLayout />}>
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="change-password" element={<ChangePassword platform />} />
        <Route path="dashboard" element={<PlatformDashboard />} />
        <Route path="notifications" element={<NotificationInbox platform />} />
        <Route path="organizations/:id" element={<OrganizationDetail />} />
        {["organizations", "branches", "subscriptions", "plans", "invoices", "users", "tickets", "modules", "reports", "audit-logs", "backups"].map((section) => (
          <Route key={section} path={section} element={<PlatformSection section={section} />} />
        ))}
        <Route path="settings" element={<PlatformSection section="settings" />} />
      </Route>
      <Route
        path="/change-password"
        element={<PrivateRoute><ChangePassword /></PrivateRoute>}
      />
      <Route element={<DashboardLayout />}>
        {[
          ["dashboard", "Dashboard"],
          ["attendance", "Attendance"],
          ["timetable", "Timetable"],
          ["assignments", "Assignments"],
          ["results", "Results"],
          ["fees", "Fees"],
          ["notifications", "Notifications"],
          ["certificates", "Certificates"],
          ["id-cards", "ID Cards"],
          ["profile", "Profile"],
        ].map(([page, label]) => (
          <Route
            key={page}
            path={`/portal/${page}`}
            element={page === "certificates"
              ? <PermissionRoute module="certificates" action="view" roles={["student", "parent"]}><CertificatesPage portal /></PermissionRoute>
              : page === "id-cards"
                ? <PermissionRoute module="id_cards" action="view" roles={["student", "parent"]}><IDCardsPage portal /></PermissionRoute>
                : <PermissionRoute module="portal" action="view" roles={["student", "parent"]}><PortalPage page={page} title={label} /></PermissionRoute>}
          />
        ))}
        <Route
          path="/portal/library"
          element={
            <PermissionRoute module="portal" action="view" roles={["student", "parent"]}>
              <MyLibraryPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/portal/transport"
          element={
            <PermissionRoute module="portal" action="view" roles={["student", "parent"]}>
              <MyTransportPage />
            </PermissionRoute>
          }
        />
      </Route>
      <Route element={<DashboardLayout />}>
        <Route
          path="/dashboard"
          element={
            <PermissionRoute module="dashboard" action="view">
              <Dashboard />
            </PermissionRoute>
          }
        />
        <Route
          path="/classes"
          element={
            <PermissionRoute module="classes" action="view">
              <ClassPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/subjects"
          element={
            <PermissionRoute module="subjects" action="view">
              <SubjectPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/exams"
          element={
            <PermissionRoute module="exams" action="view">
              <ExamsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/timetable"
          element={
            <PermissionRoute module="timetable" action="view">
              <TimetablePage />
            </PermissionRoute>
          }
        />
        <Route
          path="/students"
          element={
            <PermissionRoute
              module="students"
              action="view"
              roles={["admin", "teacher"]}
            >
              <StudentLayout />
            </PermissionRoute>
          }
        >
          <Route index element={<StudentList />} />
          <Route
            path="add-student"
            element={
              <PermissionRoute module="students" action="create" roles={["admin"]}>
                <AddStudent />
              </PermissionRoute>
            }
          />
          <Route
            path=":id"
            element={
              <PermissionRoute module="students" action="view" roles={["admin"]}>
                <StudentDetails />
              </PermissionRoute>
            }
          />
          <Route
            path=":id/edit"
            element={
              <PermissionRoute module="students" action="edit" roles={["admin"]}>
                <AddStudent />
              </PermissionRoute>
            }
          />
        </Route>
        <Route
          path="/teachers"
          element={
            <PermissionRoute module="teachers" action="view" roles={["admin"]}>
              <TeacherLayout />
            </PermissionRoute>
          }
        >
          <Route index element={<TeacherList />} />
          <Route
            path=":id"
            element={
              <PermissionRoute module="teachers" action="view" roles={["admin"]}>
                <TeacherDetails />
              </PermissionRoute>
            }
          />
        </Route>
        <Route
          path="/staff"
          element={
            <PermissionRoute module="staff" action="view" roles={["admin"]}>
              <StaffPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/staff-attendance"
          element={
            <PermissionRoute module="staff_attendance" action="view" roles={["admin"]}>
              <StaffAttendancePage />
            </PermissionRoute>
          }
        />
        <Route
          path="/leave"
          element={
            <PermissionRoute module="leave" action="view" roles={["admin"]}>
              <LeavePage />
            </PermissionRoute>
          }
        />
        <Route
          path="/my-hr"
          element={
            <PermissionRoute module="leave" action="view" roles={["teacher", "staff"]}>
              <MyHRPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/payroll"
          element={
            <PermissionRoute module="payroll" action="view">
              <PayrollPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/library"
          element={
            <PermissionRoute module="library" action="view">
              <LibraryPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/transport"
          element={
            <PermissionRoute module="transport" action="view">
              <TransportPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/my-transport"
          element={
            <PermissionRoute module="portal" action="view" roles={["teacher", "staff"]}>
              <MyTransportPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/my-library"
          element={
            <PermissionRoute module="portal" action="view" roles={["teacher", "staff"]}>
              <MyLibraryPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/notification"
          element={
            <PermissionRoute
              module="notifications"
              action="create"
              roles={["admin", "teacher"]}
            >
              <NotificationPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/communication"
          element={
            <PermissionRoute module="communication" action="view" roles={["admin", "teacher"]}>
              <CommunicationPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/admissions"
          element={
            <PermissionRoute module="admissions" action="view" roles={["admin"]}>
              <AdmissionsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/certificates"
          element={
            <PermissionRoute module="certificates" action="view">
              <CertificatesPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/id-cards"
          element={
            <PermissionRoute module="id_cards" action="view" roles={["admin", "teacher"]}>
              <IDCardsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/id-cards/scan"
          element={
            <PermissionRoute module="id_cards" action="view" roles={["admin", "teacher"]}>
              <IDCardScanPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/portal/events"
          element={
            <PermissionRoute module="events" action="view" roles={["student", "parent"]}>
              <EventsPage readOnly />
            </PermissionRoute>
          }
        />
        <Route
          path="/notification-history"
          element={
            <PermissionRoute
              module="notifications"
              action="view"
              roles={["admin", "teacher"]}
            >
              <NotificationHistory />
            </PermissionRoute>
          }
        />
        <Route
          path="/events"
          element={
            <PermissionRoute module="events" action="view" roles={["admin", "teacher"]}>
              <EventsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/notification-inbox"
          element={<NotificationInbox />}
        />
        <Route
          path="/school-settings"
          element={
            <PermissionRoute module="school_settings" action="view">
              <SchoolSettingsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/audit-log"
          element={
            <PermissionRoute module="audit_log" action="view" roles={["admin"]}>
              <DataManagementPage initialTab="audit" />
            </PermissionRoute>
          }
        />
        <Route
          path="/data-management"
          element={
            <PermissionRoute module="backup_export" action="view" roles={["admin"]}>
              <DataManagementPage initialTab="exports" />
            </PermissionRoute>
          }
        />
        <Route
          path="/branches"
          element={
            <PermissionRoute module="branches" action="view">
              <TenantAdminPage page="branches" />
            </PermissionRoute>
          }
        />
        <Route
          path="/branches/:id"
          element={
            <PermissionRoute module="branches" action="view">
              <BranchDetailPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/my-subscription"
          element={
            <PermissionRoute module="my_subscription" action="view">
              <TenantAdminPage page="subscription" />
            </PermissionRoute>
          }
        />
        <Route
          path="/support"
          element={
            <PermissionRoute module="support_tickets" action="view">
              <TenantAdminPage page="support" />
            </PermissionRoute>
          }
        />
        <Route
          path="/roles"
          element={
            <PermissionRoute module="roles" action="view">
              <RolesPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/users-staff"
          element={
            <PermissionRoute module="roles" action="view">
              <UsersStaffPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/academic-years"
          element={
            <PermissionRoute module="academic_year" action="view">
              <AcademicYearPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/promotions"
          element={
            <PermissionRoute module="academic_year" action="create">
              <PromotionPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/fees"
          element={
            <PermissionRoute module="fees" action="view">
              <FeePage />
            </PermissionRoute>
          }
        />
        <Route
          path="/assignments"
          element={
            <PermissionRoute
              module="assignments"
              action="view"
              roles={["admin", "teacher"]}
            >
              <AssignmentPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/assignments/:id/submissions"
          element={
            <PermissionRoute
              module="assignments"
              action="view"
              roles={["admin", "teacher"]}
            >
              <AssignmentSubmissionsPage />
            </PermissionRoute>
          }
        />
        <Route
          path="/attendance"
          element={
            <PermissionRoute
              module="attendance"
              action="view"
              roles={["admin", "teacher"]}
            >
              <AttendancePage />
            </PermissionRoute>
          }
        />
        <Route
          path="/attendance-history"
          element={
            <PermissionRoute
              module="attendance_reports"
              action="view"
              roles={["admin", "teacher"]}
            >
              <StudentAttendanceHistory />
            </PermissionRoute>
          }
        />
        <Route
          path="/my-attendance"
          element={
            <PermissionRoute
              module="attendance"
              action="view"
              roles={["student", "parent"]}
            >
              <MyAttendance />
            </PermissionRoute>
          }
        />
        <Route
          path="/reports"
          element={
            <PermissionRoute
              module="attendance_reports"
              action="view"
              roles={["admin", "teacher"]}
            >
              <ReportPage />
            </PermissionRoute>
          }
        />
        <Route path="/no-access" element={<PrivateRoute><NoAccessPage /></PrivateRoute>} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
