# Super Admin Guide

This guide explains the platform panel for a Super Admin. Demo data can be
created by running `npm run seed:saas-demo` from the `backend` directory.

## Platform login

1. Open `http://localhost:5173/platform/login`.
2. Sign in with the Super Admin account created by
   `npm run seed:superadmin`.
3. Change the temporary password if prompted.
4. Do not use `/login`; tenant school accounts use that login page.

## Demo data

The demo seed creates:

- **Demo School Group**: group organization, Standard subscription, and three
  branches: Main Campus, North Campus, and South Campus.
- **Demo Independent School**: independent organization, 14-day Trial
  subscription, and Main Campus.
- Demo teachers, classes, subjects, students, one pending platform invoice,
  and one support ticket.

The seed is development-only and refuses to run when `NODE_ENV=production`.
It is re-runnable. Existing demo organizations and demo accounts are updated;
unrelated records are not removed.
Rerunning resets only demo account passwords to the printed temporary password
and marks those demo accounts for a password change at next login.

Run it from the backend directory:

```sh
npm run seed:saas-demo
```

The terminal prints demo organization, Org Admin, teacher, and student login
emails with the temporary password. Demo accounts require a password change
at first login.

## Menu guide

### Platform Dashboard

Shows organizations, branches, subscriptions, students, teachers, monthly
revenue, overdue invoices, open tickets, and growth charts. Use it for a quick
platform-wide health check.

### Organizations

Shows every customer organization. Use **Onboard organization** to create an
organization, first branch, subscription, and Org Admin together. Open an
organization's more menu to:

- **Login as Org Admin** to open the organization in impersonation mode.
- **Suspend** or **Activate** the organization.

Suspended organizations cannot continue normal tenant operations.

### Branches

Lists campuses under all organizations. Filter or select an organization,
create a branch, and confirm that the organization has not reached its plan
branch limit.

### Subscriptions

Shows an organization's plan, status, start date, renewal date, and expiry.
Use a subscription action to change plan, status, trial, or renewal dates.

Subscription states:

- **trial**: temporary evaluation period.
- **active**: normal access.
- **past_due**: payment is overdue.
- **suspended**: organization access is blocked or restricted.
- **cancelled**: subscription has ended.

### Plans & Pricing

Creates and edits plans. Set monthly or yearly billing, trial duration,
branch/student/teacher/storage limits, and included modules. Premium plans
can be marked unlimited.

Changing a plan does not automatically activate a new subscription. Assign
the plan to the organization in **Subscriptions**.

### Payments & Invoices

Creates and lists platform invoices. Record a manual payment or download the
invoice PDF. Pending invoices remain visible until payment is recorded.

### Platform Users

Creates separate platform accounts for Super Admin, Support, or Billing roles.
These accounts are not tenant users and cannot access school data directly
unless an authorized impersonation workflow starts.

### Support Tickets

Lists support requests by organization. Open a ticket to review details and
reply. Reply, in-progress, resolved, and closed status updates provide the
support workflow.

### Module / Feature Control

Shows which modules are included by default and which modules are coming soon.
Use plan configuration and organization overrides to control availability.
If a module is disabled, school menus hide it and direct API requests receive
a module-not-included response.

### Platform Reports

Exports platform usage and revenue reports. Use CSV export for organization
growth, plan distribution, usage, and expiring-subscription analysis.

### Audit Logs

Lists Super Admin actions, target records, organization context, actor, IP
address, and time. Check this log after onboarding, suspending organizations,
changing plans, impersonating users, or changing system settings.

### System Settings

Updates platform name/logo, default trial duration, GST percentage, invoice
prefix, and maintenance mode. Maintenance mode affects tenant availability;
use it carefully and announce planned downtime first.

## Common workflow

1. Create or review a plan in **Plans & Pricing**.
2. Onboard an organization in **Organizations**.
3. Confirm the default branch and Org Admin account.
4. Review the subscription in **Subscriptions**.
5. Add another branch in **Branches** if the plan allows it.
6. Record or review invoices in **Payments & Invoices**.
7. Add Support or Billing platform users in **Platform Users**.
8. Use **Audit Logs** to verify changes.

## Tenant login

School or organization users continue to use `/login`. Branch Admin, Principal,
teachers, students, parents, and accountants cannot sign in through
`/platform/login`.
