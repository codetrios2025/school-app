# Multi-School SaaS Migration Plan

## Current state

- Authentication currently uses one `User` collection and JWTs containing `id` and the legacy role. `authMiddleware` reloads the user and permission-bearing `Role` for each request.
- `schoolId` exists on selected academic models, portal models, fees/attendance, roles, and users. Core models such as `Class`, `Student`, `Subject`, `TeacherAssignment`, `Notification`, `AttendanceSettings`, and `SchoolSettings` do not consistently carry it.
- Controllers issue direct Mongoose reads and writes. Existing `schoolId` constraints are local conventions rather than a universal tenant boundary.
- The frontend uses one `DashboardLayout`, `Header`, and permission-filtered `Sidebar`; login, store, and routes do not distinguish platform operators from tenant users.

## Tenant model

```text
Platform
  PlatformUser
  Organization (customer / school group)
    Branch (campus; independent customers receive Main Campus)
      Tenant User (role and branch assignment)
      Branch-owned school data
    Plan -> Subscription
    Module overrides, invoices, and support tickets
```

- `Organization` is the tenant boundary. `Branch.organizationId` belongs to exactly one organization.
- New and migrated tenant documents receive both `organizationId` and `branchId`. Existing `schoolId` values are treated as legacy branch identifiers during migration and then backfilled to the default branch. The compatibility field is retained for a staged rollout and removed only in a separately reviewed migration.
- Platform identities live in `PlatformUser`; they do not share tenant roles or tenant data scopes.
- Tenant JWTs carry `userType: "tenant"`, `organizationId`, `branchId`, role name/ID, and the user ID. Platform JWTs carry `userType: "platform"` and platform role/permissions.
- `Org Admin` can switch between branches belonging to their organization. Branch users are pinned to their assigned branch; a supplied foreign branch ID is rejected.
- `Role` is organization-scoped (not branch-scoped), so each organization keeps its own Roles & Permissions matrix.

## Tenant boundary and authorization

1. Authenticate the token and resolve an active tenant user or platform user.
2. Tenant requests enter one `AsyncLocalStorage` context containing organization, selected branch, and scope mode. Branch selection is verified against the organization; branch users cannot override their branch.
3. A Mongoose tenant plugin/query helper adds tenant predicates to reads, counts, updates, deletes, and aggregations and stamps organization/branch IDs on inserts. Tenant APIs return not-found for IDs outside the active scope.
4. `requireModule(module)` resolves the organization subscription, plan catalog, and explicit organization override. Coming-soon modules are always unavailable.
5. Plan-limit middleware guards student, teacher, and branch creation/import operations before writes.
6. Platform routes require `userType: "platform"` and platform permissions. They use organization IDs explicitly and audit mutating actions.

## Safe, repeatable migration

- Create or reuse one default Organization named **Holy Child Public School**, one **Main Campus** Branch, an unlimited active Plan, and an active Subscription.
- Backfill each tenant collection using `$set` only when `organizationId`/`branchId` is absent. Map current `schoolId` values to the default branch and retain the original value during the compatibility period.
- Backfill tenant users and roles without changing password hashes, legacy roles, or existing role permissions. The old login remains supported during rollout.
- Migrate school settings from the singleton record into the default organization/branch scope.
- Create module catalog defaults idempotently; current modules are available on the unlimited plan, and on-hold modules are marked `comingSoon`.
- Add compound tenant indexes before enforcing required tenant fields. Run in report/dry-run mode first, then apply; never delete or rewrite historical records.

## Module-by-module changes

| Area | Tenant changes |
|---|---|
| Auth, Users, Roles | Add tenant identity claims, separate platform identity, organization-scoped roles, Org Admin role, branch switcher context, platform-only guards. |
| Dashboard and reports | Apply organization/branch scope to metrics and add platform dashboard/report aggregates. |
| Classes, Subjects, Students, Teachers, Assignments | Add tenant identifiers/indexes, central query scope, branch-level usage checks, organization/branch management. |
| Attendance and Attendance Reports | Add tenant identifiers/indexes; preserve academic-year scope and add tenant predicates to every read/write. |
| Fees | Add tenant identifiers/indexes; retain school fee records separately from platform subscription invoices. |
| Academic Year and Promotions | Scope academic years and promotion history by organization/branch; migrate existing year references without deleting history. |
| Exams, Marks, Results, Report Cards | Scope models and routes by organization/branch plus academic year; protect exports and direct-ID reads. |
| Timetable and Substitutions | Scope templates, entries, and substitutions by organization/branch and academic year. |
| Notifications / Communication | On hold: do not redesign or extend its product behavior. Include its current module in the catalog and route entitlement boundary only. |
| School Settings | Replace singleton access with organization/branch settings while retaining the existing settings UI. Add platform branding/settings separately. |
| Parent and Student Portal | Keep ownership checks and additionally enforce organization/branch scope in every portal query. |
| Platform operations | Add organizations, branches, plans, subscriptions, invoices, platform users, tickets, module catalog, audit logs, reports, and settings. |
| On-hold Admissions, Certificates, Staff/Payroll, Library, Transport, Events, Backup | Do not implement or modify. Catalog entries are marked coming soon. |

## Platform API and UI plan

- Add versioned platform auth and `/api/platform/*` endpoints for dashboard, organization onboarding/CRUD/status/impersonation, branches, plans, subscriptions, invoices/payments, platform users, support, module control, reports, audit logs, and system settings.
- Onboarding creates an organization, first branch, subscription, and Org Admin in one operation. Temporary credentials are returned once and never stored in plaintext.
- Impersonation uses a short-lived tenant-scoped token, visible banner, and immutable audit entry; platform APIs remain unavailable under the impersonation token.
- Use a separate platform layout with the specified menu and existing shared design components. Tenant Org Admin users receive organization/branch management, subscription, and support pages without changing the existing school shell.
- Add CSV exports for platform reports and PDF generation for platform invoices. Payments use an adapter interface; no live gateway integration is included.

## Validation plan

- Unit tests for tenant plugin read/write/aggregate scope, branch override rejection, organization-wide role scope, module entitlement, subscription state, and plan limits.
- API tests for cross-organization and cross-branch direct-ID reads/updates returning 404/403, platform-only endpoints, impersonation audit records, and migration idempotency.
- Run backend tests and syntax checks, frontend lint/build, then exercise the old school login and selected-year workflows against the migrated default tenant.
- Do not run the migration against a production database without an explicit backup and operator approval.

## Implementation status

The current implementation adds the organization/branch/platform models, global Mongoose tenant plugin, tenant/platform login claims and guards, subscription/module checks, plan-limit guards for student/teacher/branch creation, a dry-run-by-default backfill, platform API foundations, platform and tenant self-service layouts, audit entries, and short-lived audited Org Admin impersonation.

The migration has **not** been run against any database. Run `npm run migrate:saas -- --apply` only after reviewing its dry-run counts and taking a database backup.

Seed the separate platform Super Admin by setting `SUPERADMIN_NAME`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, and `MONGO_URI`, then run `npm run seed:superadmin` from `backend/`. The seed is idempotent and does not reset an existing platform account's password unless `--reset-password` is explicitly supplied.

Before production rollout, complete database-backed isolation tests against two organizations and multiple branches, verify all data models and legacy unique indexes against a representative database snapshot, finish the organization detail/module override and subscription workflows in the UI, and exercise the billing, maintenance, migration, and impersonation flows end to end. The current platform invoice PDF is a client-generated basic invoice; no gateway integration or storage-quota enforcement is included yet.
