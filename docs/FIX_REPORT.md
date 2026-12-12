# Tenant Audit and E2E Fix Report

## Bugs found and fixes

| Bug | Root cause | Fix | Covering test |
|---|---|---|---|
| Parent/student accounts could authenticate but fail protected portal requests with “No active branch is configured” | Tenant identity resolution spread a Mongoose document, omitting persisted `branchIds`, `branchId`, and `schoolId` from the plain object passed to branch-access lookup. | Convert the user document to a plain object before resolving accessible branches. | `npm run test:e2e`: portal login, password changes, parent fee dashboard, student assignment list, and report-card API calls. |
| Org Admin could not create timetable period templates or entries | Leadership guards compared `roleName` only against legacy `Admin` / `Principal` values; current seeded tenant roles use `Org Admin` and `Branch Admin`. | Include current organization/branch administrator names in the timetable and exam leadership guards while retaining route permission checks. | `npm run test:e2e`: Org Admin creates a template and timetable entry, then creates/publishes an exam. |
| Result calculation was blocked although the Trial plan included all catalog modules | The plan catalog has `exams`, while result routes ask the permission system for `results`; module availability looked for a `results` plan entry that cannot be selected in the catalog. | Map the plan-availability check for the `results` permission module to the `exams` catalog module. Keep the `results` permission grant separate. | `backend/tests/examPermissions.test.js`: results permission passes when exams is included and receives `MODULE_NOT_INCLUDED` when exams is disabled; also exercised by E2E. |
| Fee and attendance data could retain a different branch in legacy `schoolId` than the active branch | These writes preferred `AcademicYear.schoolId`; academic years are organization-wide, so this legacy field can point to the main branch while the user is operating in another branch. | Persist `req.user.branchId` first for fee create/import and attendance upsert. Tenant plugin continues enforcing canonical `organizationId` + `branchId`. | `backend/tests/feeBranchScope.test.js` sets the active and academic-year legacy branches to different IDs and asserts the active branch is persisted. `npm run test:e2e` additionally covers fee creation/collection and portal fee lookup. |
| An empty future year could show students who had not been promoted | The legacy academic-year migration backfilled every student into the current year, and student profile edits upserted an enrollment for whichever year was selected. Dashboard counts already filtered by selected year, so those extra enrollment records were the cause. | Tag migration backfills, make profile edits update existing enrollments only, and add a dry-run-first repair script that checks promotion history and year-linked attendance, fee, mark, and result data before deletion. Dashboard counts now require an active student and an `enrolled` or `repeated` enrollment in the selected year. | `backend/tests/studentPromotion.test.js`: year creation writes no enrollments, profile edits do not upsert, and repair is dry-run by default and preserves linked records. `npm run test:e2e`: a new year and a student profile edit both leave its count at zero until promotion. |
| Promotion conflicts did not identify students, and repeat always targeted the exact source section | Promotion failures exposed only student IDs; repeat logic hard-coded the source section, and the history API returned individual decisions instead of promotion runs. | Allow a repeat section selection within the same class level, make enrollment writes promotion-origin-aware and idempotent, report names and reasons, persist each run with selected/outcome counts, and add year/class-filtered run history. | `npm run test:e2e`: two promoted, one repeated into another section, one left, exact selected counts, idempotent retry, filtered run history, current-year switch, and closed-year write rejection. |
| Exam Schedule could appear stuck or show rows without a chosen exam | The page silently selected the first exam, and the schedule-loading effect returned early when no exam was selected without completing or clearing the schedule state. | Require an explicit selection, clear selection-dependent rows in the event handler, and always complete active request loading in `finally`; show a select-exam prompt, empty state, API error, and Retry action. | `frontend/src/pages/ExamsPage.jsx` build and targeted lint; schedule and exam setup are exercised by `npm run test:e2e`. |
| Results had no calculate-and-review stage before publication | Results were exposed only for published exams, while the calculate endpoint existed but was not part of the staff workflow. | Allow class results to be reviewed in `marks_entry`, add Calculate results and Publish results actions, and keep publication behind the guarded state action. | `npm run test:e2e`: calculate, read and review class results, publish, and verify post-publish report-card data. |
| Report-card failures were generic and class downloads could silently omit incomplete records | Report-card endpoints did not consistently check exam publication, scheduled subjects, complete marks, enrollments, or calculated results before building cards. | Add shared availability checks with specific reasons; validate exact schedule/student mark coverage and require one calculated result per eligible student. Add staff report-card selection/view/download and portal access for students and parents. | `backend/tests/examWorkflow.test.js` checks missing schedule, marks, enrollment, and calculation; `npm run test:e2e` checks student/parent cards and class report-card data. |
| Marks could be saved from an invalid UI value, and remarks were undocumented | Client validation only rejected values above the maximum; it did not explicitly require each student to have marks or be marked absent. | Validate missing, non-numeric, negative, and over-maximum values before saving; explain that remarks are optional comments shown on the report card. | `frontend/src/pages/ExamsPage.jsx` targeted lint/build; `npm run test:e2e` covers mark save and locked/unlocked edits. |
| Exam lifecycle could be bypassed by direct status edits, and active type weights could be incomplete | Status and weightage constraints were not enforced consistently across update, calculation, and publication paths. | Block direct entry to marks-entry/published states, calculate only from marks-entry, publish only through the guarded action, and require active exam-type weights to total 100% before calculation. | `backend/tests/examWorkflow.test.js` covers exact weight total; `npm run test:e2e` covers status guards, calculation, review, publish, lock, unlock, and unpublish. |

## E2E workflow

The HTTP-only workflow in `backend/scripts/testE2E.js` runs against a disposable in-memory MongoDB, not the configured `.env` database. It covers:

1. Platform seed and environment-based Super Admin bootstrap.
2. Trial plan creation and Independent organization setup.
3. Org Admin login, dashboard, subscription, and support ticket.
4. Academic year, class, subject, teacher, class-subject mapping, student, and portal accounts.
5. Student and parent login/password changes.
6. Fee creation, parent due summary, and fee collection.
7. Timetable setup/save and assignment create/list in the student portal.
8. Exam setup, schedule, validated marks, pre-publish calculation/review, publication, locked/unlocked marks, unpublish, staff/student/parent report cards, and class report-card data.
9. Empty next-year dashboard count, profile edit without auto-enrollment, mixed promotion/repeat/left decisions, repeat-section selection, idempotent rerun, filtered promotion history, year switching, and closed-year write rejection.
10. A second organization and cross-tenant read denial.

## Commands

From `backend`:

```powershell
npm run test:e2e
node --test tests/tenantScope.test.js tests/examPermissions.test.js tests/assignmentCreation.test.js tests/timetableClasses.test.js
node --test tests/feeBranchScope.test.js
node --test tests/studentPromotion.test.js
npm run repair:auto-enrollments
```

`npm run repair:auto-enrollments` is a dry run. Review its named candidates before running `npm run repair:auto-enrollments -- --apply`. The E2E command passed using MongoDB 7.0.14 in memory. It does not modify the database configured in `.env`.

## Latest reported regressions

| Item | Root cause / reproduction | Fix | Regression test |
|---|---|---|---|
| Shared name, phone, and email inputs | Several forms used plain inputs with inconsistent filtering; API-side rules were not shared across student, staff, and registration paths. The routed sign-in page used a separate native email input, and Yup's `.email()` accepted `meera.code@gmaicom` without an inline error. | Reused `NameInput`, `PhoneInput`, and `EmailInput` in student, teacher, staff, branch, school settings, platform, routed login, registration, and password recovery forms. Login uses the shared email pattern on blur and submit. Added shared server-side contact rules to related create/update paths, including registration. | `sharedInputs.test.jsx`: typing/paste name filtering, phone normalization, and email blur error. `Login.test.jsx`: invalid email errors on blur and submit. `contactValidation.test.js`: student, staff, and registration API validation. |
| Confirm-popup footer | The shared ConfirmDialog accepted PrimeReact's stretched defaults, leaving inconsistent action widths and loading behavior. | Applied shared cancel/danger action styles, sizing, spacing, focus states, and a disabled/loading Delete action. | `ConfirmPopup.test.jsx`: normal-width Cancel and disabled Delete while loading. |
| Duplicate close control in student/parent portal dialog | The dialog supplied both PrimeReact's close control and a custom header close action. | Kept the standard dialog close control only. | `PortalAccountsResultDialog.test.jsx`: `shows only the standard single close button`. |
| Org Admin sidebar branding | Branding resolution returned the branch name as `identityName`, and the sidebar preferred that value over the saved School Settings name. | Use the saved branch School Settings name (then organization name) as the title and browser tab title; return branch name/count separately and show the branch subtitle only for multi-branch Org Admin/multi-branch users. | `Sidebar.test.jsx`: saved school title, branch switching, and no `Main Campus` for a single branch; `schoolBranding.test.js`: configured school name wins and branch identity remains separate. |
| School Settings blank after refresh | The branding lookup projected only the school name/logo, so GET omitted saved contact and location fields used by the settings form. | Read the tenant-scoped settings record without the narrow projection and return all editable fields. | `schoolBranding.test.js`: verifies school name, email, phone, address, and city in the settings GET response. |
| Duplicate organization roles | Role listing combined organization roles with global copies; role creation lacked a stable tenant key. | Restrict listing to the organization scope, derive `roleKey`, add a compound unique index, and provide a dry-run-first merge migration that reassigns users and merges permissions. | `roleList.test.js`: `organization role list excludes global role copies`; `roleMigration.test.js`: duplicate merge and user reassignment tests. |
| Org Admin Support Tickets action | The page checked a legacy permission alias instead of `support_tickets`, hiding New Ticket for Org Admin. | Use the support-ticket permission and render the visible New Ticket form/list/detail flow. | `TenantAdminPage.test.jsx`: `shows a New Ticket action and opens the ticket form`; `npm run test:e2e`: support ticket creation and plan-change request. |
| Timetable copy and substitutions | Copy reported a generic conflict without a scoped count. Substitution period/free-teacher requests had no visible pending/empty/error guidance in the dialog. | Count destination rows by organization, branch, year, class, and section; offer confirmed replacement. Show affected-period and free-teacher loading, empty, and error states; retain server-side availability checks and scoped save/cancel actions. | `timetableCopy.test.js`: exact scoped destination count; `timetableSubstitutions.test.js`: `free substitute lookup excludes the original, scheduled, and already-substituting teachers`; timetable save/copy exercised by E2E. |
| Fee concessions absent | No concession record, management API, or invoice discount snapshot existed. | Added scoped concession CRUD, active-year enrollment validation, approval tracking, fee-head/total percent or fixed discounts, automatic invoice/import application, gross/discount/net snapshots, portal invoice display, and dashboard report totals. | `feeConcessions.test.js`: fee-head precedence, invoice snapshots, enrollment and approval; `FeePage.test.jsx`: concession tab and required help text; `npm run test:e2e`: concession API, discounted invoice/collection, parent portal, and dashboard totals. |
| Exam Schedule indefinite wait and unclear result readiness | A request that never settles could hold the schedule tab indefinitely; the results workflow lacked explicit completeness feedback before calculation. | Added a 15-second aborting timeout and retry/error/empty states, request cleanup on exam changes, marks-completeness counts, Calculate results, and next-step guidance before publishing. | `examScheduleRequest.test.js`: `aborts and rejects a schedule request that never completes`; `ExamMarksReadiness.test.jsx`; `examWorkflow.test.js`; `npm run test:e2e` exercises schedule, marks, calculation, publication, and report cards. |
| Portal attendance month change | **Not reproduced on the current code.** The page sends a `YYYY-MM` value, the route validates that shape, and no records produce an empty calendar summary. No speculative date-parsing change was made. | Added API and rendered-page coverage for a month with no records; the UI continues to display the calendar rather than the generic reload error. | `PortalPage.test.jsx`: `requests a 1-based YYYY-MM month and renders an empty calendar without an error`; E2E loads `/api/portal/attendance?month=2099-01` and asserts an empty result. |
| Entity names rejected digits | Person `NameInput` and backend `validateName` were reused for organization, school, branch, class, subject, plan, exam, and assignment names. | Added `EntityNameInput` and `validateEntityName` with the specified 2–100 character alphabet/punctuation rule and mandatory letter. Kept `NameInput` for people, applied entity validation to create/update handlers, and aligned related model maximum lengths. | `sharedInputs.test.jsx`: entity digits/punctuation accepted while names without letters show an error; `contactValidation.test.js` and `entityNameEndpoints.test.js`; `npm run test:e2e` creates a numbered organization, branch, plan, class, subject, assignment, and exam. |
| New organization branding and report-card identity | Organization setup created a `Main Campus` branch but no branch-scoped School Settings record, so first login had no configured school name; report-card branding read that record directly with no organization fallback. | Create default School Settings for the new organization's main branch using the organization name, keep branch name separate, and resolve report-card branding through the shared school identity service. | `platformBilling.test.js`: onboarding seeds the organization name into School Settings; `npm run test:e2e`: first-login settings, branch name/count, save/reload, and report-card title. |
| Sidebar branding stale after School Settings save | Save dispatched a notification without the saved data, causing Sidebar to make another GET and rely on a later request to refresh its local state. | Publish the successful save response in the existing branding event; Sidebar applies the saved school name, branch details, and logo immediately, while normal initial loading reads the persisted record. | `SchoolSettingsPage.test.jsx`: saved name updates without a follow-up GET and persists after remount; `schoolBranding.test.js`; `npm run test:e2e` verifies scoped settings GET after update. |
| Teacher dashboard, attendance, students, classwork, and notifications used inconsistent scope rules | Controllers mixed class-teacher IDs, legacy teacher assignments, and unscoped/currently enrolled student queries; each surface could return a different set of classes or students for the same teacher. | Added `getTeacherScope` as the shared current-branch/current-year source of class-teacher classes, Class > Subjects mappings, and active-enrollment student IDs; applied it to dashboard counts/due work, attendance options and write authorization, student list/detail, classwork options/list/create, and notification audiences/recipients. | `teacherScope.test.js`: active tenant, branch, and year scope; `npm run test:e2e`: teacher dashboard metrics, own/other student access, attendance, classwork, and notification audience workflow; `StudentList.test.jsx`; `TeacherDashboard.test.jsx`; `NotificationPage.test.jsx`. |
| Teacher branding depended on School Settings permission | Sidebar and header requested the protected settings resource, so a teacher without settings permission could not load school name/logo. | Added authenticated tenant branding and logo routes and switched the shared sidebar/header identity loading to those endpoints. | `schoolBranding.test.js`: branding lookup by tenant user; `Sidebar.test.jsx`: branding render; `npm run test:e2e`: authenticated tenant branding response. |
| Class subject teacher picker hid teacher accounts without legacy profile subject IDs | The picker filtered `/teachers` by `teacherProfile.subjectIds` even though year-specific Class > Subjects mappings are the source of truth for teaching assignments. | List active teachers without the legacy subject filter and describe the class mapping as the teaching assignment; the backend accepts active Teacher-role accounts and validates the resulting mapping. | `ClassSubjectsDialog.test.jsx`: offers a teacher with no subject profile; `academicYearAndSubscription.test.js`: active teacher class-subject mapping; `npm run test:e2e`: mapping and classwork workflow. |

Receipt branding was checked, but the repository currently has no printable/downloadable fee-receipt view or receipt endpoint to update or test. Report-card branding is covered by the E2E workflow; receipt branding remains unverified until a receipt surface exists.

### Current-pass validation

```powershell
# backend (from backend/)
npm test
npm run test:e2e

# frontend (from frontend/)
npm test -- --run
npm run build
npx eslint src/components/UI/ValidatedInputs.jsx src/components/UI/sharedInputs.test.jsx src/components/ClassModal.jsx src/components/SubjectModal.jsx src/components/ClassSubjectsDialog.jsx src/components/ClassSubjectsDialog.test.jsx src/pages/SchoolSettingsPage.jsx src/pages/SchoolSettingsPage.test.jsx src/pages/Platform/PlatformSection.jsx src/pages/TenantAdminPage.jsx src/pages/AssignmentPage.jsx src/pages/ExamsPage.jsx src/layouts/Sidebar/Sidebar.jsx src/layouts/Sidebar/Sidebar.test.jsx --rule 'react-hooks/set-state-in-effect: off'
```

The backend suite passed (121 tests) and the isolated API E2E workflow passed. The frontend suite passed (22 tests), the production build passed, and touched-file ESLint passed with the existing `react-hooks/set-state-in-effect` findings suppressed for `AssignmentPage.jsx`; without that suppression, ESLint reports two pre-existing synchronous-effect state updates in that file. Build output retains existing stale Browserslist and large-chunk warnings.

## Notification bell and assignment submission regressions

| Item | Root cause | Fix | Regression test |
|---|---|---|---|

| Header bell and inbox did not share a recipient-safe notification source | Some notification history used shared `Notification.recipients/readBy` documents, while tenant, student, parent, and platform headers used separate permission-gated endpoints or user-specific Redux state. | Added `UserNotification` per-user records and permission-free `/notifications/my`, read-one, and read-all endpoints. Added 60-second/focus/socket refresh, unread badge, category dropdown, inbox navigation, and mark-read behavior. | `backend/tests/userNotifications.test.js`: tenant/platform recipient isolation, recipient de-duplication, class recipient filtering, and authenticated inbox scope. `frontend/src/components/Notifications/NotificationBell.test.jsx` and `NotificationDropdown.test.jsx`: refresh, focus, read-one/read-all, and inbox routing. `npm run test:e2e`: bell inbox for Super Admin, Org Admin, teacher, student, parent, and custom-role users. |
| Fee, exam, support, plan, and announcement events could notify the wrong users or none | Event producers wrote legacy shared records or external recipients, but did not consistently insert one `UserNotification` per exact recipient user; support and platform participants were also selected without a precise tenant/platform distinction. | Added shared `createUserNotifications` delivery and class/support/platform recipient helpers; wired fee, fee reminder, exam publish, announcement, assignment, support, plan decision, and platform invoice events to per-recipient records. | `backend/tests/notificationDelivery.test.js`, `feeReminders.test.js`, `platformBilling.test.js`, and `userNotifications.test.js`; E2E asserts student/parent fee and exam recipients, other-class exclusion, support reply/status, plan approval, and platform notifications. |
| Assignment route static paths were intercepted by dynamic classwork detail route | `/assignments/options`, `/assignments/manage`, and `/assignments/manage/:id/submissions` were declared after `/assignments/:id`, so Express resolved the dynamic portal detail route first and applied `portal.view` authorization. | Moved static and multi-segment assignment management routes before dynamic `/:id` routes and verified each route keeps assignment-module authorization. | `npm run test:e2e`: classwork options/manage/submissions routes pass for Admin and Teacher; dynamic other-class and cross-student requests remain 403. |
| Assignment submitted count and total showed 0/0 even for enrolled students | The submitted-count aggregation existed, but the separate student totals aggregation used a result shape that did not map to the populated class ID; it therefore rendered a missing denominator. | Added real submitted and distinct enrolled-student counts: submissions are grouped per assignment, and active enrolled/repeated/promoted student IDs are counted per class by academic year and branch. | `backend/tests/classwork.test.js` and `npm run test:e2e`: `0/5` before submission, `1/5` after submission, and edit/review transitions. |
| Students could not submit or edit classwork through the UI | `PortalAssignment` had no submission lifecycle or submission route UI; the assignment list exposed no student status, and the portal had no detail/submit/attachment dialog. | Added `AssignmentSubmission`, student submit/detail/attachment endpoints, teacher list/review/close endpoints, late/mark-done/maximum-mark fields, and ownership checks. | `frontend/src/pages/PortalPage.test.jsx`: student submit and parent read-only behavior. E2E: create, submit, edit, count 0→1, review, reviewed immutability, late allowed/forbidden, closed rejection, cross-student 403, and attachment download. |
| Teacher submissions page/row action was not present | The teacher assignment table only had view/edit/delete and had no route or detail component for enrolled students and submission records. | Added a `/assignments/:id/submissions` route, teacher submission table, status filter, attachment download, marks/comment review, and close-confirmation UI using existing shared components. | E2E: teacher loads 5 students, reviews 1 submission, receives submission notification, and closes the assignment. |
| Deleting classwork left submission attachments and records behind | The delete handler removed only the assignment and its main attachment. | Delete scoped submission records and remove all submission attachment files when classwork is deleted. | `backend/tests/classwork.test.js`: edit/delete remains scoped and returns success. |
| Late submission lifecycle was based on exact timestamp rather than due date | The server used `Date.now() > dueDate timestamp`, while UI status used a calendar/active-overdue split and could disagree near the due-date boundary. | Submission uses due day vs UTC calendar day and assignment state; disabled late work is 409, allowed late work is `late`, mark-as-done is accepted only when enabled. | E2E: allowed mark-done/late is `late`, disabled late is 409, closed work is 409. |
| Reviewed submission editing and cross-student attachment access were not covered by browser/API tests | The controller had a reviewed check and submission ownership check, but tests did not prove them after the UI additions. | Retained 409 reviewed-lock and 403 cross-student/parent enforcement, and added explicit E2E assertions. | E2E: reviewed submission cannot be edited, parent cannot submit, outside student cannot read attachment/detail, and another user's notification cannot be marked read. |

### Latest changed files

- Backend: `models/AssignmentSubmission.js`, `models/UserNotification.js`, `controllers/assignmentSubmissionController.js`, `controllers/userNotificationController.js`, `services/userNotifications.js`, `routes/portalRoutes.js`, `routes/notificationRoutes.js`, `middleware/authMiddleware.js`, event writers in fee/exam/platform/support/notification/portal controllers, and `scripts/testE2E.js`.
- Frontend: `components/Notifications/NotificationBell.jsx`, `components/Notifications/NotificationDropdown.jsx`, `pages/NotificationInbox.jsx`, `pages/AssignmentPage.jsx`, `pages/AssignmentSubmissionsPage.jsx`, `pages/PortalPage.jsx`, `Routing/AppRoute.jsx`, and focused notification/portal tests.

### Latest validation

```powershell
cd backend
npm test
npm run test:e2e

cd ../frontend
npm test
npm run build
```

### Employment-date boundaries and Add Staff phone validation

| Item | Root cause | Fix | Regression coverage |
|---|---|---|---|
| Add Staff accepted malformed or overlong phone values | The form did not use the shared `PhoneInput`, and the API lacked a strict optional-phone guard. | Use the shared input with digit filtering, 10-digit limit, optional `+91`, and inline blur/submit errors; reject invalid values in the Staff API. | `StaffPage.test.jsx`, `sharedInputs.test.jsx`, and `staffHr.test.js` verify sanitizing, inline validation, and server rejection. |
| Attendance and leave were possible outside employment dates | HR writes and employee self-service did not consistently check joining/leaving dates, and bulk attendance could write valid rows before encountering a conflicting row. | Centralize inclusive employment checks; validate before any attendance writes; reject attendance, CSV-import rows, leave requests, and approvals outside employment dates. | `staffHr.test.js` covers pre-join and post-leaving rejection, import preview, no partial bulk save, and inclusive date bounds. |
| Mid-year joiner balances were not prorated or explained | Leave balance initialization used the full annual entitlement and had no school-level proration setting. | Add default-on joiner proration for yearly Casual/Other leave, rounded to the nearest half-day, and expose the proration note and setting. | `staffHr.test.js` checks the default prorated entitlement and joining-date note. |
| Historical HR records could contradict a changed employment date | Date edits had no conflict check or explicit cleanup workflow, and the initial conflict handlers were nested inside the monthly-register callback. | Block conflicting Staff and Teacher date changes; move the dry-run report and selected-removal handlers to module scope; require HR Manager/Org Admin, a reason, and append-only delete audit entries. | `staffHr.test.js` covers Staff/Teacher edit blocking, read-only report, selected deletion, and delete audit action. |
| My HR displayed legacy attendance outside employment | The calendar and attendance summaries used existing records without applying the employee's joining/leaving boundaries. | Return `Not joined`/`Left school/organization` calendar statuses, omit outside-employment records from My HR attendance, suppress invalid check-in actions, and render future pre-join dates with the shared status label. | `staffHr.test.js`, `LeaveBalanceRegister.test.jsx`, and `utils/staffHr.test.js` cover server data, calendar rendering, check-in availability, and labels. |
| Payroll proration ignored joining dates | Monthly payroll considered all calendar days when calculating paid and loss-of-pay days. | Skip dates outside employment in the shared paise calculation so payroll starts on the joining date and produces no earlier-month pay. | `payrollCalculations.test.js`: a 15,000-rupee monthly salary with a December 16 start in a 31-day month yields 16 paid days and half-up prorated earnings; November yields zero. |

#### Focused verification

```powershell
# backend
cd backend
node --test tests\staffHr.test.js tests\payrollCalculations.test.js tests\rolePermissions.test.js

# frontend
cd frontend
npm test -- --maxWorkers=1 --run src\pages\LeaveBalanceRegister.test.jsx src\pages\StaffAttendancePage.test.jsx
npm test -- --run src\pages\StaffPage.test.jsx src\components\UI\sharedInputs.test.jsx src\utils\staffHr.test.js
npx eslint src\pages\StaffPage.jsx src\pages\StaffPage.test.jsx src\pages\StaffAttendancePage.jsx src\pages\LeavePage.jsx src\pages\MyHRPage.jsx src\pages\LeaveBalanceRegister.test.jsx src\components\UI\ValidatedInputs.jsx src\components\UI\sharedInputs.test.jsx src\utils\staffHr.js src\utils\staffHr.test.js --rule 'react-hooks/set-state-in-effect: off'
npm run build

# repository
git diff --check
```

Validation completed: backend focused tests passed (43/43); the two frontend test runs passed (11/11 and 8/8); changed-file ESLint passed with the existing My HR `react-hooks/set-state-in-effect` finding suppressed; and the production build passed with the repository's existing large-chunk and stale Browserslist warnings.

Final validation: backend unit suite `125/125` passed; API E2E passed; frontend suite `27/27` passed; frontend production build passed. Frontend lint still reports existing repository-wide legacy hook issues in several old pages, plus some touched-page effect rules that were addressed for Assignment pages; no lint blocker is reported as a runtime/API failure.

## Plan-change request workflow

| Item | Root cause | Fix | Regression test |
|---|---|---|---|
| Org Admin plan-change action was hidden during permission loading; support navigation and pending-request badge were incomplete | My Subscription gated the request button on both a loaded subscription and `usePermission("subscription", "create")`, which is false while permission loading is unresolved; the support action opened a second ticket form, and the Super Admin menu had no pending-request count. | Render the request action for every Org Admin regardless of plan or permission-loading state; show the pending state and latest decision/date; replace the support form action with navigation to Support; add an authorized pending-request count endpoint, accessible Subscriptions badge, and refresh it after request/decision events. | `TenantAdminPage.test.jsx`: `shows the request action to an Org Admin on Trial even before create permission resolves`, `shows the latest request decision and blocks a second pending request`, `shows a rejected plan request and its reason`, `navigates to Support without opening a ticket form`, and selected-plan details; `Sidebar.test.jsx`: `shows and refreshes the pending plan-request count on the platform Subscriptions menu`; `platformBilling.test.js`: `platform pending plan-request count is scoped to pending requests`; `npm run test:e2e`: pending count rises to 1 after request and returns to 0 after approval. |

Validation for this workflow: backend unit suite `128/128` passed; API E2E passed, including pending count changes from 1 to 0; frontend suite `34/34` passed; production build passed; touched subscription and sidebar files passed ESLint.

## Branch management and subscription limits

| Item | Root cause | Fix | Regression test |
|---|---|---|---|
| Org Admin could not create or suspend organization branches | The Branches page gated “Add Branch” on `usePermission("branch", "create")`, a singular legacy module check that is false while permissions are loading, instead of the Org Admin role; creation also enforced only the base plan limit and had no audited subscription override. | Show create/edit controls to Org Admin independent of permission-loading state; show active branch usage and limit state with a My Subscription link; enforce the effective branch limit in tenant and platform APIs; add a Super Admin-managed `extraBranches` subscription override with an audit entry; expose suspended status in the Org Admin edit form. | `TenantAdminPage.test.jsx`: `shows Add Branch to Org Admin while permissions are unresolved` (observed failing before the fix), `disables branch creation at the plan limit and links to My Subscription`, and `lets Org Admin edit and suspend an existing branch`; `PlatformSection.test.jsx`: `allows Super Admin to set extra branches for one subscription`; `platformBilling.test.js`: `platform extra branch overrides are saved and audited`; `npm run test:e2e`: Org Admin branch creation below limit, 400 at 3/3, override to 4, extra branch creation, and Branch Admin create/edit 403 checks. |

Validation for branch management: frontend suite `38/38` passed; backend suite `129/129` passed; API E2E passed; production build and changed-file ESLint passed.

## Communication module

| Item | Root cause | Fix | Regression test |
|---|---|---|---|
| Communication was unavailable as a tenant module and had no tenant-safe announcement delivery workflow | The module was still marked `coming_soon`; there were no scoped announcement, delivery, preference, provider, or alert records and no shared audience/queue service. | Enabled and seeded the plan-controlled module and role permissions; added tenant-scoped models/APIs, teacher-scope checks, encrypted provider settings, mock-by-default adapters, a DB queue with scheduling/retries/deduplication, channel opt-outs, monthly SMS/WhatsApp quota enforcement, delivery logs, and the shared-component Communication page. | `communication.test.js`: `scheduled announcements retain their scheduled quota date and tenant`, `automatic alerts respect email opt-out and enqueue each recipient only once`, `communication quota blocks SMS above the organization's monthly plan limit`, `teachers cannot preview or message a class outside their teaching scope`, `communication announcement queries are explicitly restricted to the active tenant branch`, `delivery retries stop after three retries and retain unavailable-provider information`, plus mock-provider and encryption tests; `CommunicationPage.test.jsx`: organization tabs/quota and teacher provider-tab visibility. |
| Communication route prevented the API server from starting | The route called `.single()` on an exported upload middleware that already wraps Multer's `.single()` handler. | Mount the upload middleware directly in the announcement route. | `npm run test:e2e`: starts the API server and completes the tenant workflow and isolation assertions. |
| Subscription and invoice unit tests timed out after quota usage was added to My Subscription | Existing controller tests did not stub the new delivery-log quota count, so they attempted to query MongoDB without a test connection. | Stub and restore `DeliveryLog.countDocuments` in both affected controller tests. | `academicYearAndSubscription.test.js`: `My Subscription tolerates a subscription with no plan or status`; `platformBilling.test.js`: `organization admins can see their invoices and payment instructions`. |
| Org Admin Communication GETs failed for tenants with no defaults | MongoDB reproduced `MongoServerError: An existing index has the same name as the requested index ... existing index ... unique: true` during `CommunicationSettings.init()`: the global tenant plugin registered `{ organizationId, branchId }` again as non-unique after the model declared it unique. The lazy-upsert stack also showed `Plan executor error during update :: caused by :: cannot infer query fields to set, path 'branchId' is matched twice` because the ensure helper combined an explicit tenant filter with an AsyncLocalStorage tenant filter. | Skip the plugin's generic compound index when the schema already declares the same key pattern; run default upserts with explicit tenant filters only. Added idempotent `ensureCommunicationDefaults`, called on organization creation, plan/organization enablement, and both GET handlers; migration covers existing organizations and branches. Defaults turn on only Student absent, and exact legacy generated defaults are migrated without overwriting customized settings. The GET handlers log the stack and return operation-specific errors; the UI has empty states and functional retry. | `communicationDefaults.test.js`: `communication tenant models register only one compound tenant index`, `fresh and newly enabled tenants get idempotent defaults through both GET handlers`; `platformBilling.test.js`: onboarding and `enabling Communication for a plan or organization seeds every existing branch`; `CommunicationPage.test.jsx`: `shows helpful empty states and retries a failed initial load`. A MongoDB 8.2.6 smoke run returned templates `200/3`, alerts `200/8` with only `student_absent` enabled, and isolated records for a second organization. |

### Communication verify checklist

- [x] Communication routes start with authentication, module availability, and action authorization.
- [x] Admin UI exposes Announcements, Compose, Templates, Delivery Log, Alert Settings, and Provider Settings; teachers do not see shared provider controls.
- [x] Recipient resolution, opt-outs, scheduled enqueue, delivery deduplication/retries, teacher scope, and tenant scoping have focused tests.
- [x] SMS/WhatsApp monthly quota enforcement and informational mock-provider behavior have focused tests.
- [x] API E2E starts the application and completes existing tenant workflows and cross-organization isolation checks.
- [x] Frontend tests and production build pass; changed frontend files pass targeted ESLint.
- [x] `npm run migrate:communication-defaults` is available for provisioning existing organizations and branches.

Current validation: backend unit suite `141/141` passed; API E2E passed; frontend suite `41/41` passed; production build, changed-file ESLint, and `git diff --check` passed. The repository-wide frontend lint still reports pre-existing legacy-file findings documented above.

### Communication upsert collision follow-up

**Reproduced root cause:** Under the authenticated request's `AsyncLocalStorage` tenant context, `ensureCommunicationDefaults` passed `{ organizationId, branchId, ... }` to an upsert while the tenant query plugin appended the same organization and branch predicates. MongoDB then failed to infer the upsert document:

```text
MongoServerError: Plan executor error during update :: caused by ::
cannot infer query fields to set, path 'branchId' is matched twice
at CommunicationTemplate.updateOne (services/communication.js)
```

The same condition existed in alert, provider, and parent-preference upserts. Provider settings had an additional context-lifetime bug: returning a lazy Mongoose query from `withTenantContext(null, () => query)` caused it to execute after the outer tenant context was restored, reproducing `Plan executor error during findAndModify ... path 'branchId' is matched twice`.

The defaults service now performs explicit-tenant upserts inside an awaited tenant-context-free callback, with each tenant field exactly once in the filter and again in `$setOnInsert`. Alert settings use one record per key with a unique `(organizationId, branchId, key)` index; duplicate-key races are ignored only for E11000. Alert, provider, and parent-preference writes use the same explicit-scope pattern. Existing array-based alert settings are migrated into keyed records and removed only after all defaults exist. The existing migration remains re-runnable across organizations and branches. When default initialization fails, templates and alerts GETs log the real stack and return HTTP 200 with an empty list and retry guidance; errors after successful initialization remain explicit.

| Verification | Result |
|---|---|
| MongoMemoryServer integration under an active tenant context; concurrent calls, repeat calls, two branches, two organizations, and controller upserts for alerts/provider settings/preferences | `communicationDefaults.test.js` |
| Initialization failure is logged and both defaults GET endpoints return `200` with empty data | `communicationDefaults.test.js` |
| Automatic alert defaults, opt-outs, deduplication, and onboarding/module enablement | `communication.test.js`, `platformBilling.test.js` |

Follow-up validation: backend `npm test` passed `142/142`; `npm run test:e2e` passed; the targeted frontend Communication page test passed `3/3`.

## Events & Holiday calendar

The Events catalog entry was still marked `coming_soon`, and the management and portal routes referenced an `EventsPage` that did not exist. The implementation now enables the module and its plan/role permission entry, adds tenant- and academic-year-scoped calendar storage and API routes, and provides a shared-component calendar page with month/week/list views, audience/type/class filters, holiday creation, event editing/cancellation/deletion, and CSV preview/import.

Teacher and portal calendar reads are audience- and class-scoped; teacher/portal create and edit access remains denied by role permissions and backend guards. Portal class options are restricted to the linked students' enrolled classes. Dashboard cards load upcoming events for management, teacher, and parent/student dashboards. Event creation also creates recipient-specific bell notifications; the optional external holiday notice uses the existing `holiday_notice` Communication setting and is disabled by default.

Weekly-off settings are branch-scoped in School Settings. Attendance checks holidays and weekly offs on both the page and API; only administrators can override, and a reason is required and recorded. Class and student attendance reports omit non-working dates. Assignment, exam schedule, fee due-date, and timetable substitution forms show a warning when a selected date is a holiday or weekly off; fee due dates remain allowed.

### Verification

| Area | Coverage |
|---|---|
| Calendar API storage and tenant isolation | `backend/tests/calendarEvents.test.js` checks branch and organization boundaries, branch-wide events, weekly-offs, holidays, teacher attendance blocking, and administrator override reasons. |
| Plan/module and role permissions | `backend/tests/platformSeed.test.js` and `backend/tests/rolePermissions.test.js` check enabled Events catalog status, teacher/portal read-only grants, module-off denial, and Accountant read-only access. |
| Calendar UI | `frontend/src/pages/EventsPage.test.jsx` checks event display, holiday form, CSV preview, invalid dates, import request, and teacher read-only controls. |
| Date warnings and Communication handoff | `frontend/src/components/CalendarDateWarning.test.jsx` checks holiday warning lookup and copy; event notices navigate to Communication Compose with event details and audience prefilled. |

Focused tests passed: backend calendar/seed/permission tests `19/19`; frontend calendar, date-warning, and Communication tests `7/7`. Final validation passed: backend suite `148/148`, frontend suite `45/45`, API E2E, production build, touched-file ESLint, and `git diff --check`. The build still reports the repository's existing stale Browserslist database and large-chunk warnings.

## School Audit Log, Data Export, and Backup/Restore

### Implementation

- Enabled `audit_log` and `backup_export` in the module catalog, included them in seeded plan modules, granted the school administrator roles their scoped permissions, and added school navigation and routed pages. Management APIs require authentication, module availability, and action-level authorization.
- Added append-only tenant audit entries and an automatic Mongoose change hook. Audit values are reduced to changed fields and secret-like keys are excluded. Login, logout, and known-user failed login events are recorded explicitly. Audit reads and record-history queries restrict Branch Admins to their active branch; exports are filtered and formula-safe CSV.
- Added an audit retention setting and cleanup worker. The API rejects audit updates/deletes; replacement restore preserves existing audit entries and only inserts missing historical entries.
- Added fixed dataset exports as background jobs (CSV and generated XLSX), with selected branch/year/class filters, dataset-level export permission checks, 100,000-row/50 MB limits, sensitive-field exclusion, private file storage, SHA-256 checksums, and a 24-hour download expiry.
- Added tenant/branch-scoped ZIP backups with a manifest, counts, checksum, schedule, and plan-based retention. Restore previews counts and verifies the checksum, format version, and organization. Merge inserts only missing records. Replace queues a safety backup first; branch backups replace only their branch. Restore is Org Admin-only and requires typing the organization name.
- Added history tabs for student, fee invoice, and exam records. Super Admin platform audit filtering accepts an organization, and the platform backup overview can show/trigger organization backups.
- Added [README.md](../README.md) instructions for full-database `mongodump` / `mongorestore`, separate from tenant backups.

### Regression coverage

`backend/tests/dataManagement.test.js` covers automatic create/update/upsert/bulk-write auditing and secret masking, append-only enforcement (including replace restore), Branch Admin audit isolation, filtered/formula-safe CSV, XLSX generation, tenant-scoped export jobs, invalid and unsupported filters, private-download isolation and expiry, backup manifests, checksum validation, merge behavior, branch-only replace, safety-backup scope, default retention cleanup, and cross-organization restore rejection.

`frontend/src/pages/DataManagementPage.test.jsx` covers audit detail rendering, manual filter application, export queue payload, and hiding restore/delete controls from Branch Admin. `frontend/src/pages/FeePage.test.jsx` covers access to an invoice History tab.

### Verification

Run from the repository root:

```powershell
Set-Location backend
node --test tests/dataManagement.test.js tests/platformSeed.test.js tests/rolePermissions.test.js
Set-Location ..\frontend
npx vitest run --environment jsdom src/pages/DataManagementPage.test.jsx src/pages/FeePage.test.jsx
npx eslint src/pages/DataManagementPage.jsx src/pages/ExamsPage.jsx src/pages/FeePage.jsx src/components/RecordAuditHistory.jsx src/pages/DataManagementPage.test.jsx src/pages/FeePage.test.jsx
npm run build
```

Final verification passed:

- Backend `npm test`: **170/170**.
- Backend `npm run test:e2e`: all tenant workflow and isolation assertions passed.
- Frontend `npx vitest run --environment jsdom`: **22 files, 50/50 tests**.
- Production frontend build passed.
- Targeted ESLint on all changed frontend implementation and test files passed.
- `git diff --check` passed.

The production build reports existing stale Browserslist data and a large-chunk warning; neither blocks the build.

## Admissions & Enquiry module

Added tenant-scoped admissions workflows for enquiries, applications, follow-ups, private documents, class/year seat capacity, settings, and reports. All records are scoped by organization, branch, and (where applicable) academic year. Admissions is registered as an enabled module; access still depends on the selected plan or an organization-level module override. Org Admin, Branch Admin, and Admission Officer receive admissions permissions; teachers do not.

The public school enquiry form is CAPTCHA-protected and rate-limited. Staff can track stage history and follow-ups, import enquiry CSVs with a preview, manage applications, and admit approved applications. Admission creates the student, parent profile, and enrollment in a transaction, prevents duplicate admission on retry, validates seat capacity, and permits a Branch Admin capacity override only with a reason. Parent notification preferences are respected, and scheduled follow-up reminders notify the assigned staff member once. Uploaded application documents are stored outside the public web root and require authenticated tenant access.

**Settings GET upsert collision:** `ensureSettings` returned a lazy Mongoose query from inside `withTenantContext(null, ...)`, so the query executed after the context had reverted to the request tenant. The tenant plugin then added organization and branch predicates already present in the upsert filter, causing MongoDB's duplicate `branchId` query-field error. The callback now awaits the query while the tenant context is cleared and uses `returnDocument: "after"`. A regression test deletes the branch/year settings record and exercises `GET /api/admissions/settings`.

### Admissions verification checklist

- [x] Public form resolves school/branch, validates CAPTCHA, creates a website enquiry, records initial stage history, and rate-limits repeated CAPTCHA requests.
- [x] Direct API access is denied to teachers and when the organization disables the module.
- [x] `GET /api/admissions/settings` creates missing settings without duplicate tenant predicates.
- [x] Admission is transactional and idempotent; capacity is enforced and a reasoned Branch Admin override is audited.
- [x] Follow-up reminders are idempotent, and parent email opt-out is respected.
- [x] Application documents require staff authentication and cannot be fetched from another branch.
- [x] Admissions UI and public form pass production build and targeted ESLint.

### Admissions-focused validation

```powershell
# backend (from backend/)
node --test tests/admissions.test.js tests/communicationDefaults.test.js tests/dataManagement.test.js tests/platformSeed.test.js tests/rolePermissions.test.js

# frontend (from frontend/)
npx eslint src/pages/AdmissionsPage.jsx src/pages/PublicAdmissionsForm.jsx src/Routing/AppRoute.jsx src/layouts/Sidebar/Sidebar.jsx src/pages/DataManagementPage.jsx
npm run build
```

The focused backend admissions, communication, export, seed, and permissions tests passed (45/45). The full frontend suite passed (50/50); targeted frontend lint and production build passed. Existing build output still warns about stale Browserslist data and a large JavaScript chunk. Mongoose also reports a deprecation warning for existing `findOneAndUpdate()` calls using the `new` option.

## Certificates & ID Cards

Enabled the `certificates` and `id_cards` modules with route-level module and action authorization, Org Admin/Branch Admin permissions, and a Clerk system role. Existing Student and Parent role records now retain the portal certificate and ID-card permissions. Added tenant-scoped certificate templates, requests, number series, issue register/report APIs, portal requests/downloads, private PDFs, public rate-limited QR verification, and audit/Communication integrations. Transfer Certificate issue checks fee dues, requires a reason for Branch Admin overrides, ends the active enrollment, disables portal access at the leaving date, and supports Org Admin reversal with a reason and audit record.

Added branch-branded CR80 ID cards for students and staff, Org Admin template editing, single-card actions on Student and Teacher details, missing-photo reports, square photo cropping and validation, reissue/status workflows, optional student replacement invoices through Fees, authenticated branch-scoped QR scans, and duplex/front/back A4 PDF sheets with 10 cards and crop marks per sheet. The student/parent portal includes a scoped ID-card list and private download; students see their own card, and parents see only linked children. Reissue and fee creation run in one transaction. Card output reads school identity, logo, colors, signature, and seal from the active branch's School Settings. Certificate and ID-card datasets are included in export and backup.

### Certificates & ID Cards verification checklist

- [x] New modules and Clerk permissions are available in the role/module configuration; routes enforce both module availability and action permissions.
- [x] Certificate templates validate variables; concurrent number allocation is unique and gap-free.
- [x] TC fee dues block issue, Branch Admin override requires a reason, issue updates student/enrollment/portal state, and Org Admin reversal restores the saved state.
- [x] Certificate PDFs include rendered student and branch-school values; public QR verification is rate-limited, exposes only the allow-listed fields, and reflects cancellation.
- [x] Parent certificate requests are scoped to linked children; teachers without module permission receive 403.
- [x] Student and parent portal navigation displays Certificates and ID Cards when enabled; ID-card list/download access is restricted to the student's own record or linked children.
- [x] ID-card records are tenant/branch/year scoped; staff selection is restricted to active users of the branch.
- [x] ID-card output supports A4 duplex/front/back modes, ten cards per sheet, crop marks, branch branding, and missing-photo initials; configured student replacement fees create Fees invoices.
- [x] Certificate and ID-card exports/backups and audit/Communication hooks are registered.
- [x] Targeted frontend lint and production build pass.

### Certificates & ID Cards focused validation

```powershell
# backend (from backend/)
node --test --test-concurrency=1 tests/certificates.test.js tests/idCards.test.js tests/rolePermissions.test.js tests/platformSeed.test.js tests/communicationDefaults.test.js tests/communication.test.js tests/dataManagement.test.js tests/schoolBranding.test.js

# frontend (from frontend/)
npx eslint src/pages/CertificatesPage.jsx src/pages/CertificateVerificationPage.jsx src/pages/IDCardsPage.jsx src/pages/IDCardScanPage.jsx src/pages/Students/StudentDetails.jsx src/pages/Teachers/TeacherDetails.jsx src/pages/DataManagementPage.jsx src/Routing/AppRoute.jsx src/layouts/Sidebar/Sidebar.jsx
npm run build
```

Serial execution is recommended for the backend selectors because several test files start in-memory MongoDB instances and can exceed their startup timeout when launched concurrently. The focused backend selectors passed (66/66), the frontend suite passed (59/59), targeted frontend ESLint and the production build passed. The build still reports stale Browserslist data and a large-chunk warning.

## Staff Attendance and Leave — Part A

Added tenant-scoped non-teaching Staff records, staff attendance and month locks/settings, leave types/balances/requests, and private leave attachments. Staff, Staff Attendance, and Leave are registered as enabled modules and added to role templates, routes, navigation, dashboards, export, and backup. HR Manager and Staff templates support management and employee self-service; Accountant permissions are prepared for the later Payroll part, but `staff_payroll` remains on hold. Holidays and weekly offs continue to come from the shared Events & Holiday calendar.

Staff attendance supports daily marking, read-only holidays/weekly offs, shift suggestions, server-time check-in/out, reasoned edits after month lock, a monthly register, CSV export and import preview. Leave supports branch/year balances, holiday-skipping day counts, overlap and balance checks, approvals/rejections/cancellation, attendance updates for approved days, and teacher timetable-period links for substitute planning. Employees have a My HR page limited to their own records; leave attachments are private and tenant-scoped. Validation found that MongoDB rejected Staff HR upserts because tenant identity fields (notably `branchId`) were repeated by both tenant filters and `$setOnInsert`. Tenant filters now avoid re-adding matching organization/branch equality fields; settings use race-safe find/create logic, and leave/attendance upserts no longer repeat identity fields. Also fixed invalid audit action values, a half-day variable used before initialization, lean leave types treated as Mongoose documents, unauthorized parent access to leave attachments, and Mongoose 9 deprecation warnings from `new: true`. Unexpected Staff HR controller errors are logged server-side while client responses remain generic. Regression tests cover first-load endpoints, tenant-filter deduplication and upsert insert values.

### Staff HR Part A verify checklist

- [x] Staff, attendance, leave, balances, settings, and attachments carry organization/branch scope; academic-year data is scoped where relevant.
- [x] HR Manager and Staff role templates are defined; Teacher self-service permissions and admin-only management routes are enforced.
- [x] Calendar holidays/weekly offs cannot be edited or counted as leave; overlapping requests and paid-balance overuse are rejected.
- [x] Locked-month attendance edits require a reason and create an audit entry; check-in uses server time and rejects a second check-in for the day.
- [x] Leave approval updates paid balance and marks working days On leave; employee responses and attachments are restricted to the signed-in employee.
- [x] Tenant/branch employee list isolation and teacher management-route denial are covered by regression tests.
- [x] Staff HR data and private attachments are registered for backup/export; dashboards, notifications, and communication alert defaults are wired.
- [x] Production frontend build and targeted frontend ESLint pass.

### Part A focused verification

```powershell
# backend (from backend/)
node --test tests\staffHr.test.js

# frontend (from frontend/)
npx eslint src\pages\StaffPage.jsx src\pages\StaffAttendancePage.jsx src\pages\LeavePage.jsx src\pages\MyHRPage.jsx src\Routing\AppRoute.jsx src\layouts\Sidebar\Sidebar.jsx src\pages\TimetablePage.jsx src\pages\AdminDashboard.jsx src\pages\Dashboard\Dashboard.jsx src\pages\CommunicationPage.jsx src\pages\DataManagementPage.jsx
npm run build
```

The focused Part A backend tests passed (12/12), related backend regression selectors passed serially (42/42), targeted frontend ESLint passed, and the production build passed. The full frontend suite passed with one worker (59/59); its initial parallel run had worker-start timeouts and a `SchoolSettingsPage` timeout under load. Payroll implementation has not started; stop here for user testing before Part B.

### Leave balance register and employee drawer

Replaced the per-employee-per-leave-type balance list with one employee row, total balance, total used, low-balance status, department/role/leave-type filters, name search, and filtered CSV export. A balance is flagged low when it is at or below 20% of its entitlement. Selecting an employee opens the shared right-side detail drawer with balances, year-filtered leave history, and adjustment reasons; the employee id is preserved in `?employee=`. My HR uses the same drawer but only opens it for the signed-in employee. Balance adjustments now keep their own signed total and append reasoned history rather than changing the opening balance. HR can submit a leave request on an employee's behalf, which remains pending for approval and notifies the employee.

Verification covered aggregated employee data, durable reasoned adjustments, HR on-behalf requests, year/employee-scoped history, drawer URL behavior, and My HR self-only access. The Leave balance register frontend tests passed (3/3), Staff HR backend tests passed (14/14), and targeted frontend ESLint passed.

### Leave register and My HR refinements

| Area | Root cause | Fix | Regression coverage |
|---|---|---|---|
| Balance register layout and actions | The register still exposed per-type columns and relied on opening details from a name-only control rather than an employee-row action. | Show employee identity/role, total days left, used days, low-balance status, and a visible shared View icon; row clicks open the same URL-addressable drawer. | `LeaveBalanceRegister.test.jsx`: essential columns, View action, and row-click URL state. |
| Drawer history and balance actions | Long lists expanded the drawer body, and adjustment forms could lose the employee context supplied by the drawer. | Cap history and adjustment panels at 280px with independent scrolling; preset the employee in drawer-launched adjustment and on-behalf forms; keep toolbar adjustment's employee selector; refresh data without closing the drawer. | `LeaveBalanceRegister.test.jsx`: long list scroll regions, preset fields and IDs, refreshed data, and retained drawer URL. |
| Attendance labels and My HR leave balances | My HR and the attendance register rendered raw underscore statuses, while leave balances used generic stat cards without remaining/entitlement context. | Share attendance labels across My HR and attendance views/exports; use responsive leave cards with remaining, entitlement, used, pending, and token-colored progress. | `utils/staffHr.test.js` and `LeaveBalanceRegister.test.jsx`. |
| My HR attendance history | The endpoint only returned current-month-to-date records and the page rendered a flat list, with no way to represent calendar holidays/weekly offs or inspect a day. | Validate a 1-based `month` plus `year`, return month-scoped records and branch calendar days off, and reuse the Events month-grid for navigation, summary, status labels, and day details. | `backend/tests/staffHr.test.js`: month validation, holiday/weekly-off data and formatted CSV; `LeaveBalanceRegister.test.jsx` and `EventsPage.test.jsx`: month navigation, statuses, empty month, and day details. |

### Focused verification

```powershell
# backend (from backend/)
npm test -- tests\staffHr.test.js

# frontend (from frontend/)
npm test -- --maxWorkers=1 src\pages\LeaveBalanceRegister.test.jsx src\pages\EventsPage.test.jsx src\pages\StaffAttendancePage.test.jsx src\utils\staffHr.test.js
npx eslint src\pages\LeavePage.jsx src\pages\MyHRPage.jsx src\pages\StaffAttendancePage.jsx src\components\LeaveBalanceDrawer.jsx src\components\MonthCalendarGrid.jsx src\components\UI\PremiumDataTable.jsx src\pages\EventsPage.jsx src\utils\staffHr.js src\utils\staffHr.test.js src\pages\LeaveBalanceRegister.test.jsx
npm run build
```

### Staff attendance status dropdown visibility

The daily attendance dropdown stayed on "Not marked" because draft status lived only in the cell renderer's closure while the PrimeReact table's row data remained unchanged. Draft statuses are now merged into a new displayed row-data array, so individual selections and "Mark all present" render immediately without changing the saved attendance flow. The UI regression test verifies both interactions before save; it passed along with targeted ESLint.

### Payroll Part B

| Area | Root cause | Fix | Regression coverage |
|---|---|---|---|
| Payroll module and salary permissions | Payroll had no canonical implementation and the existing legacy catalog key was `staff_payroll`; audit and notification enums also rejected new Payroll actions/categories. | Added canonical `payroll` module registration and permissions, legacy plan/override compatibility, HR Manager and Accountant role templates, supported `read` audit actions, and the `payroll` notification category. | `platformSeed.test.js`, `rolePermissions.test.js`, `staffHr.test.js`, and `payrollCalculations.test.js`. |
| Salary component seeding | `ensureComponents` spread a component including `name` into `$setOnInsert` while also filtering by `name`, which creates the same duplicate matched-path error seen in earlier upserts. | Keep `name` only in the tenant/name filter and insert it explicitly with the remaining component fields in `$setOnInsert`. | Targeted Payroll controller/model validation and platform seed tests. |
| Money, proration, and statutory deductions | Floating-point or browser-rounded calculations could produce mismatched employee nets and run totals; statutory rules had no effective-dated source. | Added one paise-based helper using `BigInt` half-up rounding, effective-dated PF/ESI/PT settings, and stored Payroll run totals derived from integer employee snapshots. | `payrollCalculations.test.js` and `payrollMoney.test.js`: 30-day proration, unpaid/half leave, statutory ceilings, and half-up rounding. |
| Locked-month gating and approved-run immutability | Runs could otherwise be started or changed without evidence that Staff Attendance was locked, and direct writes needed stronger status guards. | Require `StaffAttendanceMonthLock` before run creation/calculation, allow recalculation only in draft/calculated status, block edits after approval, and require Org Admin plus a reason for reopen. | Payroll controller status guards and calculation tests; focused lock/immutability integration coverage should be run through the API suite. |
| Sensitive salary access and employee payslips | Salary and bank/PAN data were new sensitive fields that could leak through list snapshots or generic employee routes. | Restrict management APIs by Payroll permissions and employee routes by self-service ownership, mask account/PAN values in list/run responses, store snapshot values for PDF generation, and audit all reads, exports, downloads, and changes. | Payroll route guards plus `rolePermissions.test.js`; own-payslip and bank/PDF totals verified by Payroll calculation/controller coverage. |
| Payslip notification category | Payroll approval tried to create an unsupported notification category and could fail after the run was saved. | Added `payroll` to `UserNotification.category` and retain Communication-provider opt-in/email behavior for payslip-ready alerts. | Schema and notification integration validation. |
| Payroll lock error navigation | The API returned a lock action, but the UI only showed a generic toast and did not provide an in-app path to the attendance lock. | Preserve the lock action in `createRun` and render it as a shared theme-link to Staff Attendance. | Payroll UI lint/build and lock-action regression coverage. |

### Payroll focused verification

```powershell
# backend
cd backend
node --check controllers/payrollController.js
node --check routes/payrollRoutes.js
node --check services/payrollDocuments.js
node --check services/payrollCalculations.js
node --test tests/payrollCalculations.test.js tests/platformSeed.test.js tests/rolePermissions.test.js tests/staffHr.test.js

# frontend
cd frontend
npm test -- src/utils/payrollMoney.test.js
npx eslint src/pages/PayrollPage.jsx src/pages/MyHRPage.jsx src/pages/AdminDashboard.jsx src/Routing/AppRoute.jsx src/layouts/Sidebar/Sidebar.jsx src/utils/payrollMoney.js src/pages/DataManagementPage.jsx
npm run build

# repository
git diff --check
```

### Optional last working day and Payroll presentation

| Item | Root cause | Fix | Regression coverage |
|---|---|---|---|
| Adding staff without a leaving date | An empty leaving-date value was treated as if it were a date, allowing date parsing/comparison to reject a valid current employee. | Normalize blank values to `null`; only validate a last working day when supplied. The Add Staff form omits it, while Edit Staff shows the optional field with joining-date minimum and employment help text. The directory marks the employee Left starting the day after the last working day. | `staffHr.test.js`: empty date creation, invalid/earlier date rejection and clearing; `StaffPage.test.jsx`: field absent on Add and optional/min-bounded on Edit; `utils/staffHr.test.js`: inclusive last working day and Left from the next day. |
| Payroll month employee selection | Payroll rows were not consistently restricted to employees whose employment overlaps the run month. | Filter the run calculation by required joining date <= month end and no leaving date or leaving date >= month start; exclude inactive/left states and invalid date ranges. Calculation continues to prorate service days within the month. | `payrollCalculations.test.js`: future joiner, mid-month joiner/leaver, employee leaving before the month, inactive, invalid range, missing joining date, and December 16 joining proration. |
| Payroll status labels and latest-status card | Status enums could appear in lowercase/snake_case, and the latest-status tag had no constrained layout slot. | Use a shared Payroll status formatter across the UI and backend response/export surfaces; render the latest status in the shared StatCard tag slot with non-wrapping truncation. Payroll uses the shared Tabs component used by Exams, without Payroll-only sizing classes. | `payrollStatus.test.js` and `StatCard.test.jsx`; Payroll and Staff page tests plus targeted frontend lint/build. |

#### Focused verification for this pass

```powershell
# backend (from backend/)
node --test tests\payrollCalculations.test.js tests\payrollStatus.test.js
node --check services\payrollCalculations.js
node --check controllers\payrollController.js
node --check controllers\staffHrController.js

# frontend (from frontend/)
npm test -- src\pages\StaffPage.test.jsx src\utils\staffHr.test.js src\utils\payrollStatus.test.js src\components\UI\StatCard.test.jsx
npx eslint src\pages\StaffPage.jsx src\pages\StaffPage.test.jsx src\utils\staffHr.js src\utils\staffHr.test.js src\pages\PayrollPage.jsx src\components\UI\StatCard.jsx src\components\UI\StatCard.test.jsx src\utils\payrollStatus.js src\utils\payrollStatus.test.js
npm run build

# repository
git diff --check
```

Payroll calculation/status tests passed (8/8); focused frontend regression tests passed (6/6), changed-file ESLint and backend syntax checks passed. The Staff HR API suite could not complete because `mongodb-memory-server` failed to start its MongoDB instance in this environment, so its leaving-date controller regression test remains unverified here.

### Payroll item and calculation TypeErrors

The one-time-item subdocument enabled timestamps, causing the global tenant and audit plugins to treat it as a top-level model. On saving the payroll run, the audit hook called `findOne` on an `EmbeddedDocument`, causing the reported TypeError. The subdocument now opts out of tenant scoping and model-level audit hooks while retaining timestamps; the parent PayrollRun remains audited. The item endpoint also initializes an absent item list and rejects malformed stored lists, and calculation validates item/component arrays and tolerates null optional professional-tax slabs. TypeError logs include source frames only, not request or salary data. The schema regression test plus payroll calculation/status tests passed (10/10).

### Library module

The branch had no enabled Library module, branch-scoped catalog/circulation records, or permissioned staff and member views. Added the Librarian role template and Library module access, branch-scoped catalog, copy accession allocation, CSV preview/import, circulation, renewals, returns, fines, reservations, labels and issue-slip PDFs, stock verification, date-filtered CSV reports, and member self-service. Reserved copies now appear in the Librarian queue and can be issued only to their reserved member. Active-enrollment checks include promoted students; parent portal results remain limited to linked children and active enrollment. Due-tomorrow and overdue alerts now run through the scheduled Communication worker. Fully paid Library fine invoices synchronize the Library fine and append an immutable transaction.

The Library integration also registers datasets for export/backup, adds dashboard summaries, and enforces pending-book/fine checks in Transfer Certificates. It uses existing shared UI components and theme tokens; no design-system components or tokens were changed.

The portal follow-up prevents issuing a second copy of the same title to a member by default, with a branch setting to opt in to multiple copies. Issue and reservation creation serialize through a unique per-member guard within MongoDB transactions, and copy claims remain conditional to prevent double issue. Portal reservations reject titles already held by the member, return their queue position, can be cancelled by the member or linked parent, and expired/cancelled holds are handed to the next queued member. My Library now opens on Browse books with summary cards, responsive shared tabs, catalog filters, child switching, per-title reservation eligibility, pickup deadlines, and cancellation.

#### Focused verification

```powershell
# backend (from backend/)
node --test tests\libraryRules.test.js tests\rolePermissions.test.js tests\platformSeed.test.js
node --check controllers\libraryController.js
node --check controllers\feeController.js
node --check routes\libraryRoutes.js
node --check models\LibraryTransaction.js
node --check server.js

# frontend (from frontend/)
npm test -- src\pages\LibraryPage.test.jsx src\pages\MyLibraryPage.test.jsx
npx eslint src\pages\LibraryPage.jsx src\pages\MyLibraryPage.jsx src\pages\LibraryPage.test.jsx src\pages\MyLibraryPage.test.jsx
npm run build

# repository
git diff --check
```

Latest verification: Library UI tests passed (10/10), Library rules tests passed (7/7), changed Library frontend files passed ESLint, backend syntax checks passed, and the production frontend build passed. The build reported existing Browserslist data-age and large-chunk warnings. Earlier full backend/frontend suites passed serially (235/235 and 81/81); repository-wide frontend ESLint still reports existing errors in unrelated attendance, notification, and staff files, which were not changed for this Library task.

### Transport module

The application had no Transport module, branch-scoped data models, or Transport role. Added the enabled Transport catalog module, a Transport Manager role template, tenant-scoped vehicle/staff-profile/stop/route/fee-plan/assignment/trip/change-request/settings/maintenance/fuel/incident records, and permission-gated management and member portal APIs. Assignment writes serialize through a per-member guard and a MongoDB transaction; the API verifies active membership/enrollment, route-stop membership, shift conflicts, vehicle capacity, and expired vehicle/driver documents. Student transport invoices use the existing Fees module and concession snapshots. The route sheet, assignment CSV, member portal, change requests, trips, operations, document alert worker, dashboard summaries, TC dues checks, audit entries, and export/backup datasets are wired to the existing platform services.

The manager and My Transport pages use the existing shared UI components and theme tokens. The existing design system was not changed. Stopping an assignment and issuing a Transfer Certificate now prorate first/last billing periods when enabled and cancel unpaid future transport invoices; invoices with payments are left unchanged.

Focused regression coverage was added for assignment shift/date overlap, capacity override reasons, fee period proration (including a Dec 16 start), and document expiry-day behavior. Role and module seed tests were updated for the Transport Manager and enabled catalog entry.

#### Transport verification checklist

- [x] Transport catalog entry is enabled and included in default module availability.
- [x] Transport Manager is seeded and has Transport permissions.
- [x] Tenant-scoped models, guarded routes, member portal filtering, and private vehicle-document endpoints are registered.
- [x] Fees are represented as existing Fee invoices; no separate payment ledger is introduced.
- [x] TC checklist includes transport dues and stops assignments on effective departure.
- [x] Audit, backup, export, dashboard, alert worker, route-sheet, and CSV integrations are registered.
- [x] Focused Transport rules tests and complete backend test suite pass.
- [ ] Full HTTP integration coverage for concurrent assignments, invoices, portal authorization/tenant isolation, TC dues, and document alerts remains to be added.
- [ ] Promotion carry-over, bulk assignment, trip-attendance reporting/UI, full report coverage, and accounting adjustments for already-paid invoices remain incomplete.

#### Focused verification

```powershell
# backend (from backend/)
npm test
node --test tests\transportRules.test.js tests\rolePermissions.test.js tests\platformSeed.test.js
node --check controllers\transportController.js
node --check services\certificates.js
node --check services\transportRules.js
node --check routes\transportRoutes.js

# frontend (from frontend/)
npm test
npx eslint src\pages\TransportPage.jsx src\pages\MyTransportPage.jsx src\Routing\AppRoute.jsx src\layouts\Sidebar\Sidebar.jsx src\pages\AdminDashboard.jsx
npm run build

# repository
git diff --check
```

Final verification: backend tests passed (243/243), focused Transport/role/seed tests passed (23/23), the existing tenant workflow E2E passed, frontend tests passed (90/90), changed-file ESLint passed, production build passed, and `git diff --check` passed. The build reports the repository's existing stale Browserslist data and large JavaScript chunk warnings. A concurrent frontend run under backend test load hit unrelated test timeouts; rerunning the frontend suite alone passed all 90 tests.
