# School-App Project Review

Review date: 2026-11-30

## 1. Executive Summary

The application is a role-oriented MERN school management system with separate
admin, teacher, student, and parent experiences. It has a clear route/controller/
model layout and includes useful features beyond a basic CRUD app: imports,
file uploads, notifications, real-time Socket.IO updates, fee submissions,
attendance reports, and school branding.

The main risks are authentication and authorization hardening, public registration
of privileged accounts, exposed credentials in a local `.env`, unrestricted
CORS, a logout implementation that is not connected to the frontend, and the lack
of automated tests. Some modules also contain duplicate implementations and
inconsistent validation/loading/error behavior.

## 2. Architecture

### Frontend folder structure

```text
frontend/
  src/
    App.jsx                    Application bootstrap
    main.jsx                   React DOM/Redux entry point
    Routing/
      AppRoute.jsx             Main route table
      PrivateRoute.jsx         Token-presence guard
    layouts/
      DashboardLayout.jsx      Sidebar/header/outlet shell
      Header/                  Page title, notifications, logout
      Sidebar/                 Role-based menu and school branding
    pages/
      Role dashboards, CRUD pages, fee, attendance, reports,
      notifications, settings, and authentication screens
    pages/Students/            Nested student list/add/details routes
    pages/Teachers/            Nested teacher list/details routes
    components/                Modals, login, imports, notification UI
    features/
      auth/authSlice.js        Redux auth state
      notification/notificationSlice.js
    services/api.js            Axios instance and bearer interceptor
    socket.js                  Socket.IO client setup
    utils/exportExcel.js       Excel export helper
```

The React app uses Vite, React Router, Redux Toolkit, Axios, Formik/Yup,
Tailwind CSS, PrimeReact, and Socket.IO. Tailwind and module-CSS approaches
are both present.

### Backend folder structure

```text
backend/
  server.js                  Express app, middleware, Socket.IO, route mounts
  config/db.js              MongoDB connection
  routes/                    Express route definitions
  controllers/               Business logic and database operations
  models/                    Mongoose schemas
  validators/               express-validator input rules
  middleware/
    authMiddleware.js        JWT protect and role authorize
    validate.js             Validation-result handler
    *Upload.js               Multer and file parsing
  utils/                     Email, WhatsApp, templates, sanitization
  storage/                   Uploaded logos, photos, and documents
  seeds/adminSeed.js         Initial admin setup
```

The backend follows a route -> middleware/validator -> controller -> Mongoose
model flow. Socket.IO is created in `server.js`, and controllers receive its
instance through `app.set("io", io)`.

### Frontend routing

`App.jsx` supplies Redux and React Router context and renders `AppRoutes`.
The primary route table is [AppRoute.jsx](/e/personal/school-app/frontend/src/Routing/AppRoute.jsx).

- `/` and `/register` are public authentication routes.
- `/dashboard` and protected module routes are nested under `DashboardLayout`.
- `DashboardLayout` renders `Sidebar`, `Header`, and React Router's `<Outlet />`.
- `PrivateRoute` only checks whether `localStorage.token` exists. It does not
  validate expiration or JWT role data.
- Notification send/history and reports are restricted in the route table to
  admin or teacher.
- School settings is restricted to admin in the route table.
- Student, teacher, class, fee, and assignment routes are also wrapped by
  `PrivateRoute`, but their backend authorization determines the real access.

The route-level role checks are useful UX guards but are not security controls.
A stale or forged role in `localStorage` may change what is displayed, while
the backend independently checks the JWT role for protected APIs.

### Authentication and roles

Login calls `POST /api/auth/login`, fetches the user by email, verifies a bcrypt
password, rejects inactive users, and signs a one-day JWT containing:

```text
{ id: user._id, role: user.role }
```

The login response is dispatched to `authSlice.loginSuccess`; the slice stores
both token and user in Redux and in `localStorage`. Axios adds the token as
`Authorization: Bearer <token>`.

Roles are `admin`, `teacher`, `student`, and `parent`. `protect` verifies the JWT
and blacklist entry, while `authorize(...roles)` checks `req.user.role`. This is
the real backend authorization boundary.

The frontend contains duplicate private-route components:
[Routing/PrivateRoute.jsx](/e/personal/school-app/frontend/src/Routing/PrivateRoute.jsx)
and [components/PrivateRoute.jsx](/e/personal/school-app/frontend/src/components/PrivateRoute.jsx).
Only the routing version is used by `AppRoute`.

Logout in the Redux slice only removes local data. A backend blacklist controller
exists, but there is no mounted logout route and the frontend header does not
call it, so blacklisting and server-side logout revocation are not active.

## 3. Module Workflows

### Dashboard

Frontend:
[AdminDashboard.jsx](/e/personal/school-app/frontend/src/pages/AdminDashboard.jsx),
[TeacherDashboard.jsx](/e/personal/school-app/frontend/src/pages/TeacherDashboard.jsx),
and [ParentDashboard.jsx](/e/personal/school-app/frontend/src/pages/ParentDashboard.jsx)
are selected in [Dashboard.jsx](/e/personal/school-app/frontend/src/pages/Dashboard/Dashboard.jsx)
by `state.auth.user.role`.

APIs:
- `GET /api/dashboard/admin` for admin summary, fee totals, recent attendance,
  and notifications.
- `GET /api/dashboard/teacher` for teacher assignments, classes, student counts,
  today's attendance, and unread notifications.
- `GET /api/parent/dashboard` for linked children, attendance, fee balances,
  and notifications.

Backend: `dashboardRoutes.js` / `parentRoutes.js` -> `dashboardController.js` /
`parentController.js` -> `Student`, `User`, `Class`, `Attendance`, `Fee`,
`Notification`, `TeacherAssignment`, and `SchoolSettings`.

Relationships: dashboard records aggregate each role's referenced users,
classes, students, assignments, attendance, fees, and notifications.

### Classes

Frontend: [ClassPage.jsx](/e/personal/school-app/frontend/src/pages/ClassPage.jsx)
and [ClassModal.jsx](/e/personal/school-app/frontend/src/components/ClassModal.jsx).

API:
- `GET /api/classes?page&limit&search&sortField&sortOrder`
- `POST /api/classes` with `{ className, section }`
- `PUT /api/classes/:id` with updated fields
- `PATCH /api/classes/:id/class-teacher` with `{ teacherId }`
- `DELETE /api/classes/:id`

Backend: `classRoutes.js` -> `classController.js` -> `Class`; class teacher
updates also read `User`.

Relationships: `Class.classTeacherId` references `User` and is populated for
the UI. Students, attendance, assignments, and fees depend on class/User IDs.

### Subjects

Frontend: [SubjectPage.jsx](/e/personal/school-app/frontend/src/pages/SubjectPage.jsx)
and [SubjectModal.jsx](/e/personal/school-app/frontend/src/components/SubjectModal.jsx).

API:
- `GET /api/subjects?page&limit&search&sortField&sortOrder`
- `POST /api/subjects` with `{ name }`
- `PUT /api/subjects/:id` with `{ name }`
- `DELETE /api/subjects/:id`

Backend: `subjectRoutes.js` -> `subjectController.js` -> `Subject`.

Relationships: subjects are linked through `TeacherAssignment.subjectId` and
`Attendance.subjectId`.

### Students

Frontend: [StudentList.jsx](/e/personal/school-app/frontend/src/pages/Students/StudentList.jsx),
[AddStudent.jsx](/e/personal/school-app/frontend/src/pages/Students/AddStudent.jsx),
[StudentDetails.jsx](/e/personal/school-app/frontend/src/pages/Students/StudentDetails.jsx),
and [StudentLayout.jsx](/e/personal/school-app/frontend/src/pages/Students/StudentLayout.jsx).

API:
- `GET /api/students?page&limit&search&classId&status`
- `GET /api/students/:id`
- `POST /api/students` multipart form-data
- `PUT /api/students/:id` multipart form-data
- `PATCH /api/students/:id/status` with `{ status }`
- `DELETE /api/students/:id`
- `POST /api/students/import` JSON `{ rows }`
- `GET /api/students/:id/files/:fileId` photo/document or `photo`

Backend: `studentRoutes.js` -> `studentController.js` -> `Student` plus `User`
and `Class`. Student creation generates a `User` account and sends welcome
credentials.

Relationships: `Student.userId` references `User`; `Student.classId` references
`Class`; attendance records reference student IDs; fees reference student IDs.
Parent linking uses `Student.parentEmail` and, for student accounts,
`Student.userId`.

### Teachers

Frontend: [TeacherList.jsx](/e/personal/school-app/frontend/src/pages/Teachers/TeacherList.jsx),
[TeacherDetails.jsx](/e/personal/school-app/frontend/src/pages/Teachers/TeacherDetails.jsx),
and [TeacherFormModal.jsx](/e/personal/school-app/frontend/src/components/TeacherFormModal.jsx).

API:
- `GET /api/teachers?page&limit&search&status`
- `GET /api/teachers/:id`
- `POST /api/teachers` multipart form-data
- `PUT /api/teachers/:id` multipart form-data
- `PATCH /api/teachers/:id/status` with `{ status }`
- `POST /api/teachers/:id/send-credentials`
- `POST /api/teachers/import` JSON `{ rows }`
- `GET /api/teachers/:id/photo`
- `DELETE /api/teachers/:id`

Backend: `teacherRoutes.js` -> `teacherController.js` -> `User`, with `Class`
and `TeacherAssignment` used for deletion/reference checks.

Relationships: a teacher is a `User` with `role=teacher` and an embedded
`teacherProfile`. Assignments reference the teacher through `teacherId`;
classes may reference a teacher as `classTeacherId`.

### Assignments

Frontend: [AssignmentPage.jsx](/e/personal/school-app/frontend/src/pages/AssignmentPage.jsx)
and [AssignmentModal.jsx](/e/personal/school-app/frontend/src/components/AssignmentModal.jsx).

API:
- `GET /api/classes?page&limit=100`
- `GET /api/subjects?limit=100`
- `GET /api/teachers?page&limit=100`
- `GET /api/assignments?page&limit&search&teacherId&classId&subjectId`
- `POST /api/assignments` with teacher, class, subject, title, description,
  and optional allocations
- `PUT /api/assignments/:id`
- `PATCH /api/classes/:id/class-teacher`
- `DELETE /api/assignments/:id`

Backend: `teacherAssignmentRoutes.js` ->
`teacherAssignmentController.js` -> `TeacherAssignment`, plus `User`, `Class`,
and `Subject`.

Relationships: `TeacherAssignment` joins a teacher, class, and subject and is
unique by all three IDs.

### Attendance

Frontend: [AttendancePage.jsx](/e/personal/school-app/frontend/src/pages/AttendancePage.jsx),
selected by admin/teacher role menu.

API:
- `GET /api/attendance/classes`
- `GET /api/attendance/students/:classId`
- `GET /api/attendance/by-date?classId&subjectId&date`
- `POST /api/attendance` with class, subject, date, and student statuses

Backend: `attendanceRoutes.js` -> `attendanceController.js` -> `Attendance`,
`AttendanceSettings`, `Student`, `Class`, `Subject`, `User`, and
`TeacherAssignment`.

Relationships: attendance joins class, subject, teacher, and embedded
student/status records. Attendance settings are stored separately.

### Attendance Reports

Frontend: [StudentAttendanceHistory.jsx](/e/personal/school-app/frontend/src/pages/StudentAttendanceHistory.jsx)
and [ReportPage.jsx](/e/personal/school-app/frontend/src/pages/ReportPage.jsx).

API:
- `GET /api/attendance/classes`
- `GET /api/attendance/report?classId&fromDate&toDate`
- `GET /api/attendance/my`
- `GET /api/reports/student?studentId&month`
- `PUT /api/attendance/settings/notifications`
- `GET /api/attendance/settings/notifications`

Backend: `attendanceRoutes.js` and `reportRoutes.js` -> `attendanceController.js`
and `reportController.js` -> `Attendance` and `AttendanceSettings`.

Relationships: reports are derived from attendance records joined to classes,
subjects, and students.

### Fees

Frontend: [FeePage.jsx](/e/personal/school-app/frontend/src/pages/FeePage.jsx)
and [FeeImportModal.jsx](/e/personal/school-app/frontend/src/components/FeeImportModal.jsx).

API:
- `GET /api/fees?page&limit&search&studentId&academicYear&status`
- `POST /api/fees` with student, title, year, amount, currency, due date,
  and description
- `POST /api/fees/import` JSON with fee rows
- `POST /api/fees/:id/payments` with an amount, method, reference, and received
  date
- `POST /api/fees/:id/submissions` for student/parent payment claims
- `PUT /api/fees/:id/submissions/:submissionId/review` with status and note

Backend: `feeRoutes.js` -> `feeController.js` -> `Fee`, `Student`, `User`, and
`Notification`.

Relationships: `Fee.studentId` references `Student`. Approved payments and
pending submissions are embedded in the fee document. Payments reference the
admin receiving them; submissions reference the submitting and reviewing users.

### Notifications

Frontend: [NotificationPage.jsx](/e/personal/school-app/frontend/src/pages/NotificationPage.jsx)
and [NotificationHistory.jsx](/e/personal/school-app/frontend/src/pages/NotificationHistory.jsx).

API:
- `GET /api/notifications/classes`
- `GET /api/notifications/recipients`
- `POST /api/notifications` with title, message, recipient type, class,
  recipients, and channels
- `GET /api/notifications/history`
- `DELETE /api/notifications/:id`

Backend: `notificationRoutes.js` ->
`notificationModuleController.js` -> `Notification`, with `User`, `Student`,
`Class`, `TeacherAssignment`, and `SchoolSettings` for recipient resolution
and email/WhatsApp delivery.

Relationships: notifications reference sender and recipient users, optionally
a class, and track read status with `readBy`.

### Notification Inbox

Frontend: [NotificationInbox.jsx](/e/personal/school-app/frontend/src/pages/NotificationInbox.jsx),
[NotificationBell.jsx](/e/personal/school-app/frontend/src/components/Notifications/NotificationBell.jsx),
and [NotificationDropdown.jsx](/e/personal/school-app/frontend/src/components/Notifications/NotificationDropdown.jsx).

API:
- `GET /api/notifications?page&limit`
- `GET /api/notifications/count`
- `PUT /api/notifications/:id/read`
- `PUT /api/notifications/read-all`

Backend: `notificationRoutes.js` -> `notificationModuleController.js` ->
`Notification`.

Relationships: recipient and read status are stored in `Notification.recipients`
and `Notification.readBy`.

### School Settings

Frontend: [SchoolSettingsPage.jsx](/e/personal/school-app/frontend/src/pages/SchoolSettingsPage.jsx).

API:
- `GET /api/school-settings`
- `GET /api/school-settings/logo`
- `PUT /api/school-settings` multipart form-data

Backend: `schoolSettingsRoutes.js` -> `schoolSettingsController.js` ->
`SchoolSettings`; logo upload middleware writes files under backend storage.

Relationships: settings are singleton document (`key="school"`). Identity is
read by the sidebar and dashboards. Notification credentials remain in environment
variables rather than the settings document.

## 4. Module Summary Table

| Module | Frontend file | API endpoint | Controller | Model |
|---|---|---|---|---|
| Dashboard | `pages/Dashboard/Dashboard.jsx`; role dashboard pages | `GET /api/dashboard/admin`, `/dashboard/teacher`, `/parent/dashboard` | `dashboardController`, `parentController` | `User`, `Student`, `Class`, `Attendance`, `Fee`, `TeacherAssignment`, `Notification`, `SchoolSettings` |
| Classes | `pages/ClassPage.jsx` | `/api/classes` CRUD and class-teacher update | `classController` | `Class`, `User` |
| Subjects | `pages/SubjectPage.jsx` | `/api/subjects` CRUD | `subjectController` | `Subject` |
| Students | `pages/Students/*`, `components/StudentModal.jsx` | `/api/students` CRUD/import/files | `studentController` | `Student`, `User`, `Class` |
| Teachers | `pages/Teachers/*`, `components/Teacher*Modal.jsx` | `/api/teachers` CRUD/import/photo/credentials/status | `teacherController` | `User`, `Class`, `TeacherAssignment` |
| Assignments | `pages/AssignmentPage.jsx`, `components/AssignmentModal.jsx` | `/api/assignments`; `/api/classes/:id/class-teacher` | `teacherAssignmentController`, `classController` | `TeacherAssignment`, `User`, `Class`, `Subject` |
| Attendance | `pages/AttendancePage.jsx` | `/api/attendance` and `/api/attendance/classes|students|by-date|my` | `attendanceController` | `Attendance`, `AttendanceSettings`, `Student`, `Class`, `Subject`, `User` |
| Attendance Reports | `pages/StudentAttendanceHistory.jsx`, `pages/ReportPage.jsx` | `/api/attendance/report`, `/api/attendance/my`, `/api/reports/student` | `attendanceController`, `reportController` | `Attendance`, `AttendanceSettings` |
| Fees | `pages/FeePage.jsx`, `components/FeeImportModal.jsx` | `/api/fees` CRUD/import/payment/submission/review | `feeController` | `Fee`, `Student`, `User`, `Notification` |
| Notifications | `pages/NotificationPage.jsx`, `NotificationHistory.jsx` | `/api/notifications` send/history/recipients/classes/delete | `notificationModuleController` | `Notification`, `User`, `Student`, `Class`, `TeacherAssignment`, `SchoolSettings` |
| Notification Inbox | `pages/NotificationInbox.jsx`, notification components | `/api/notifications`, `/count`, `/read-all`, `/:id/read` | `notificationModuleController` | `Notification` |
| School Settings | `pages/SchoolSettingsPage.jsx` | `/api/school-settings`, `/api/school-settings/logo` | `schoolSettingsController` | `SchoolSettings` |

## 5. Problems and Risks

### High

1. **Public registration can create an admin account**
   `/api/auth/register` accepts `role` and validation permits all four roles.
   This route has no authorization and can allow privilege escalation. Registration
   should create a default non-privileged role or be removed; admin creation
   should require an existing admin.

2. **Credentials are stored in the local environment file**
   The repository's backend `.env` contains MongoDB, JWT, Google/YouTube,
   email, and Twilio credentials. `.env` is ignored, so it is not currently
   shown by `git ls-files`, but the values must be considered exposed and
   should be rotated. Never commit real secrets and provide `.env.example`
   placeholders instead.

3. **CORS is unrestricted**
   `app.use(cors())` accepts cross-origin requests without an allowlist.
   In combination with bearer auth, this greatly increases the exposed API
   surface. Use an environment-configured frontend origin and explicit methods/
   headers.

4. **JWT is stored in localStorage**
   This exposes it to any successful XSS attack. Prefer short-lived HTTP-only,
   Secure, SameSite cookies or at minimum a strict CSP and XSS review. User,
   token, and role data should not be treated as trusted authorization state.

5. **Login/logout and token blacklist are incomplete**
   The frontend does not call a logout API, and no auth logout route is mounted.
   Clearing localStorage makes the UI forget the token but does not revoke it
   for already-open API/Socket.IO clients. Add a protected logout route and
   blacklist the token server-side.

6. **Login validation/rate-limiting hardening is incomplete**
   `/auth/login` has no validator attached, unlike registration. The global API
   limiter is active for login, but the route should additionally validate email/
   password and return generic, consistent errors.

### Medium

7. **Frontend authorization is mostly role arrays and token presence**
   `PrivateRoute` trusts `localStorage.token`. Backend authorization is mostly
   good, but it should be strengthened with server-side ownership checks and
   route coverage review. For example, the student report endpoint is protected
   but not role/owner constrained.

8. **Hardcoded API and Socket.IO URLs**
   `services/api.js` uses `http://localhost:5000/api` and `server.js` allows
   only `http://localhost:5173` for Socket.IO. Use `VITE_API_URL` and environment
   origin settings for deployments.

9. **No automated tests**
   Neither package manifest defines a test runner or test script, and no tests
   were found. This is especially risky for auth, role boundaries, fee payment
   state, attendance uniqueness, and import transactions.

10. **Missing or inconsistent loading/error states**
    Dashboards and list/detail pages have varied states. Some pages have only
    basic text, some use no loading state, and several actions omit disabling,
    empty-state handling, retry behavior, or success/failure feedback.

11. **Duplicate notification UI and routing components**
    There are duplicate notification bell/dropdown implementations and duplicate
    `PrivateRoute` implementations. This creates divergent behavior and extra
    maintenance.

12. **Duplicate page implementations**
    Legacy pages such as `StudentPage.jsx`, `TeacherPage.jsx`, and
    `SubjectPage.jsx` coexist with the newer nested student/teacher layouts
    and can be confusing. Remove or clearly deprecate unused routes/components.

13. **Unnecessary and repeated API calls**
    School settings are fetched in both sidebar and settings/dashboard flows.
    Notification bell and dropdown each query notifications. Some form pages
    fetch classes/subjects/teachers and list data simultaneously or reload after
    mutations instead of updating local state.

14. **Pagination is inconsistent**
    Classes, subjects, students, teachers, assignments, fees, and notifications
    use pagination at least partially. Several lookup calls request high limits
    (`100`) rather than server-side search, and some dashboard/report queries
    fetch unbounded or large result sets. Standardize cursor/page metadata and
    server-side filtering.

15. **Deletion can leave dangling references**
    Class, subject, student, teacher, and assignment deletions need checks or
    cascading/archival rules. Deleting a referenced class or user can leave
    attendance, fee, assignment, or notification records with broken population
    and reports.

16. **Import and aggregate operations need stronger transactions**
    Large student/teacher/fee imports create multiple documents and may send
    credentials. Partial writes, duplicate handling, and rollback behavior
    should be explicit. MongoDB transactions and per-row results are needed for
    reliable bulk operations.

17. **Sensitive document storage**
    Uploaded student documents, Aadhaar numbers, and teacher photos are personal
    data. Audit logging, access control, secure storage, retention, encryption
    at rest, and private serving behavior should be defined. Student file routes
    currently require role presence but should also enforce record ownership.

### Low

18. **Inconsistent API error handling**
    Some catch blocks expose `error.message`, while login uses `err?.res` instead
    of `err?.response`. Standardize a typed frontend error extractor and generic
    backend 500 responses.

19. **Console logging and comments**
    Debug `console.log` calls remain (including login), and there are many
    development comments. Remove debug logs and use a structured logger.

20. **Sort/query parameter validation**
    Class sorting and pagination use request values that need strict allowlists
    and finite limits. Untrusted sort fields and very large limits can introduce
    runtime issues or abuse.

21. **Database index/uniqueness consistency**
    Subject uniqueness is not case-insensitive despite the comment, and
    Subject's schema does not actually define a case-insensitive collation.
    Add normalized names or a case-insensitive unique index strategy.

22. **Password and account security**
    Password minimum is only six characters. Add configurable complexity policy,
    password reset throttling, reset invalidation, and account lockout/risk
    controls.

23. **Frontend bundle and code organization**
    Legacy duplicate pages and components increase bundle/maintenance cost.
    Introduce route-level or module-level lazy loading and shared UI primitives.

## 6. Missing Features Common to a School App

- Audit trail for admissions, grades, payments, attendance changes, and settings.
- Academic year/term management and promotion workflows.
- Timetable/scheduling and room management.
- Exams, grading, report cards, and gradebook.
- Leave and staff attendance.
- Student/parent account linking and parent-management workflow.
- Homework/assignment submissions and grading (currently only teaching assignments).
- Library, transport, inventory, hostel, and alumni modules if applicable.
- Data backup/restore, export, import validation history, and retention policies.
- Consent, privacy, data subject export/deletion, and document access logs.
- MFA, session management, password policy, and forced password change.
- Push/mobile notifications and delivery preferences.
- Soft delete and restore.
- Server-side authorization tests and role/permission matrix.
- Health, metrics, centralized logs, and production monitoring.

## 7. Positive Findings

- Clear separation of routes, controllers, models, validators, and middleware.
- JWT authentication and backend role middleware are applied broadly.
- Passwords use bcrypt with a strong cost in the Mongoose pre-save hook.
- Mongoose schemas include several unique indexes and relationship references.
- Many create/update routes validate IDs and request fields.
- Sensitive student Aadhaar data is schema-level `select: false`.
- Some controllers verify active user roles and validate referenced classes,
  subjects, and teachers.
- Pagination/search/sorting is present in several major list APIs.
- Duplicate classes/subjects/admission numbers/teacher assignments are checked.
- HTTP helmet, JSON limits, HPP, and an API rate limiter are configured.
- Dashboards, some lists, and import flows include useful loading, feedback,
  export, and file features.
- Notifications support real-time Socket.IO delivery and multiple channels.
- Fee payment and submission workflows include approval/rejection status.

## 8. Priority Remediation Plan

| Priority | Action |
|---|---|
| **High** | Remove public admin registration and secure registration with an existing-admin check or provisioning-only flow. |
| **High** | Rotate all credentials found in `.env`; replace with placeholder `.env.example` values and document secret management. |
| **High** | Configure CORS with explicit environment-based origins and methods/headers. |
| **High** | Replace localStorage JWT storage or harden with HTTP-only Secure SameSite cookies and CSP. |
| **High** | Mount a backend logout route, blacklist active tokens, and have the header call it. |
| **High** | Add login validators, generic auth errors, lockout/reset throttling, and password policy. |
| **High** | Establish automated auth and authorization tests before adding features. |
| **Medium** | Audit ownership of student, fee, attendance, report, notification, and file APIs. |
| **Medium** | Standardize loading, empty, retry, mutation, and API error states across pages. |
| **Medium** | Consolidate duplicate notification and PrivateRoute components and remove legacy pages. |
| **Medium** | Add server-side pagination/search limits, indexes, and lookup search rather than limit=100. |
| **Medium** | Protect and define bulk import transactions plus per-row success/failure reporting. |
| **Medium** | Add soft delete/reference safeguards and prevent orphaned records. |
| **Medium** | Use environment-based API/Socket.IO URLs and remove debug/development artifacts. |
| **Medium** | Add audit logging and private document storage/access controls. |
| **Low** | Add centralized logging, health checks, metrics, and production monitoring. |
| **Low** | Add academic terms, grades/report cards, timetable, leave, and other common modules based on school requirements. |

## 9. Suggested Target Architecture

Before significant feature expansion:

1. Centralize API configuration and error handling.
2. Introduce a shared role/permission map used by both route guards and menu
   rendering, while retaining backend authorization as the source of truth.
3. Extract shared tables, pagination, import modals, loading states, and form
   fields into reusable components.
4. Add service-level hooks or Redux Query endpoints to avoid duplicate calls and
   normalize cache/invalidation.
5. Add integration tests to cover the full route/controller/model chain.
6. Define transaction and archival policies before handling large school datasets.
