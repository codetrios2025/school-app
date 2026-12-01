# UI QA Report

## Scope and method

This report covers batch 1: Dashboard, Students, and Teachers. The checks used the local app with an authenticated Super Admin session and existing development records. Browser checks were run at 375, 768, 1024, 1280, and 1920px. No create, update, or delete request was submitted to avoid changing live development records.

Status values: **Fixed** = corrected in this batch; **Verified** = observed working; **Needs decision** = requires data, scope, or write-test authorization; **Pending** = queued for a later batch.

## Dashboard

| Issue | Severity | File | Status |
|---|---|---|---|
| Admin dashboard data, stat cards, attendance/fee summaries, recent attendance, and announcements load from the existing endpoint. No list search, filters, sorting, or pagination apply to this page. | None | [AdminDashboard.jsx](../frontend/src/pages/AdminDashboard.jsx) | Verified |
| The page has attendance and fee progress summaries, but no attendance trend chart, fee comparison chart, or upcoming-events panel. The observed dashboard payload does not provide trend or event data. | Medium | [AdminDashboard.jsx](../frontend/src/pages/AdminDashboard.jsx) | Needs decision |
| Only the Super Admin dashboard was exercised; role-specific dashboards were not tested with teacher, parent, or student accounts. | Low | [Dashboard.jsx](../frontend/src/pages/Dashboard/Dashboard.jsx) | Needs decision |
| No document-level horizontal overflow was measured at the five tested widths. Inter rendered as the body font. | None | [AdminDashboard.jsx](../frontend/src/pages/AdminDashboard.jsx) | Verified |

## Students

| Issue | Severity | File | Status |
|---|---|---|---|
| Live records render. Search returned the matching student; class filtering returned the expected row; server sorting changed the displayed order. The list reports the current page range. | None | [StudentList.jsx](../frontend/src/pages/Students/StudentList.jsx) | Verified |
| Total and active stat cards previously reflected filtered counts while their labels implied school-wide totals. They now use an unfiltered summary request, so search and class filters leave those cards unchanged. | Medium | [StudentList.jsx](../frontend/src/pages/Students/StudentList.jsx) | Fixed |
| The Add Student route opened with its form. The detail view loaded the selected student's information. The edit route loaded with the selected student's name, admission number, and email prefilled. The delete confirmation opened and was canceled without deleting a record. Successful writes and post-write refreshes were not exercised. | Medium | [StudentDetails.jsx](../frontend/src/pages/Students/StudentDetails.jsx), [AddStudent.jsx](../frontend/src/pages/Students/AddStudent.jsx), [StudentList.jsx](../frontend/src/pages/Students/StudentList.jsx) | Needs decision |
| Three student photo requests returned HTTP 404 because photo metadata refers to files missing from `backend/storage/students`. The list retains its initials fallback; resolving the stale/missing upload data requires a data-owner decision. | Medium | [StudentList.jsx](../frontend/src/pages/Students/StudentList.jsx) | Needs decision |
| The current dataset has three students, below the page size of ten; moving between pages could not be exercised. | Low | [StudentList.jsx](../frontend/src/pages/Students/StudentList.jsx) | Needs decision |
| No document-level horizontal overflow was measured at 375, 768, 1024, 1280, or 1920px. Dark mode was toggled and rendered with the theme tokens. | None | [StudentList.jsx](../frontend/src/pages/Students/StudentList.jsx) | Verified |

## Teachers

| Issue | Severity | File | Status |
|---|---|---|---|
| Six live records render. Search returned the matching teacher, server sorting changed the displayed order, and the status filter is available. The list reports the current page range. | None | [TeacherList.jsx](../frontend/src/pages/Teachers/TeacherList.jsx) | Verified |
| The total card previously reflected the search-filtered count. Total and active cards now load from unfiltered school-wide counts. | Medium | [TeacherList.jsx](../frontend/src/pages/Teachers/TeacherList.jsx) | Fixed |
| Edit opened with the selected teacher's name, email, and employee ID prefilled. Add opened, and delete confirmation opened and was canceled without modifying records. Successful writes and post-write refreshes were not exercised. | Medium | [TeacherList.jsx](../frontend/src/pages/Teachers/TeacherList.jsx), [TeacherFormModal.jsx](../frontend/src/components/TeacherFormModal.jsx) | Needs decision |
| The current dataset has six teachers, below the page size of ten; moving between pages could not be exercised. No teacher API 4xx/5xx response was observed during the list check. | Low | [TeacherList.jsx](../frontend/src/pages/Teachers/TeacherList.jsx) | Needs decision |
| No document-level horizontal overflow was measured at 375, 768, 1024, 1280, or 1920px. | None | [TeacherList.jsx](../frontend/src/pages/Teachers/TeacherList.jsx) | Verified |

## Remaining modules

### Classes

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Subjects

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Assignments

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Attendance

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Attendance Reports

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Fees

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Notification

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Notification Inbox

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### School Settings

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Login

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

### Register

| Issue | Severity | File | Status |
|---|---|---|---|
| QA not started; queued for a later batch. | — | — | Pending |

## Batch 1 validation

- Frontend production build: passed.
- Focused ESLint on the changed Dashboard, Students, Teachers, table, and dialog files: passed.
- Browser: search, class filter, sort, selected-record view, edit prefill, add dialog open, and delete confirmation open/cancel were exercised.
- Browser: document overflow was false at all five tested widths for Dashboard, Students, and Teachers.
- Dark mode: toggled and checked on the Students list.
- Write operations were deliberately not submitted against existing development records.
- Known runtime issue: student photo requests return 404 for missing stored files; this remains unresolved pending a data decision.
