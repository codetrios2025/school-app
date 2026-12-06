const CORE_MODULES = [
  "dashboard",
  "my_subscription",
  "support_tickets",
  "school_settings",
  "academic_year",
  "roles",
  "branches",
  "profile",
  "notifications_inbox",
];

const MODULES = [
  ...CORE_MODULES.filter((module) =>
    !["dashboard", "academic_year", "roles"].includes(module)),
  "dashboard",
  "portal",
  "classes",
  "subjects",
  "students",
  "teachers",
  "assignments",
  "attendance",
  "attendance_reports",
  "fees",
  "academic_year",
  "timetable",
  "exams",
  "results",
  "notifications",
  "settings",
  "roles",
  "organization",
  "branch",
  "subscription",
  "support",
];

const ACTIONS = ["view", "create", "edit", "delete", "export"];

const fullAccess = (modules) =>
  modules.flatMap((module) =>
    ACTIONS.map((action) => ({ module, action })),
  );

const permissionsFor = (grants) =>
  Object.entries(grants).flatMap(([module, actions]) =>
    actions.map((action) => ({ module, action })),
  );

const allModules = [...MODULES];
const allSchoolModules = MODULES.filter((module) =>
  ![
    "roles", "organization", "branch", "subscription", "support",
    "my_subscription", "support_tickets", "branches",
  ].includes(module),
);
const leadershipModules = [
  "dashboard",
  "portal",
  "classes",
  "subjects",
  "students",
  "teachers",
  "assignments",
  "timetable",
  "attendance",
  "attendance_reports",
  "exams",
  "results",
  "notifications",
  "notifications_inbox",
  "settings",
  "school_settings",
  "profile",
  "academic_year",
];

const SYSTEM_ROLE_DEFINITIONS = [
  {
    name: "Super Admin",
    description: "Full access to every school module and permission.",
    permissions: fullAccess(allModules),
  },
  {
    name: "Org Admin",
    description: "Organization-wide administration across all active branches.",
    permissions: fullAccess(MODULES),
  },
  {
    name: "Admin",
    description: "Full access to school modules, excluding role administration.",
    permissions: fullAccess(allSchoolModules),
  },
  {
    name: "Branch Admin",
    description: "Full access to the assigned branch's school modules.",
    permissions: fullAccess(allSchoolModules),
  },
  {
    name: "Principal",
    description: "Full academic and school operations access, with fee reporting.",
    permissions: [
      ...fullAccess(leadershipModules),
      ...permissionsFor({ fees: ["view", "export"] }),
      ...permissionsFor({ academic_year: ["view", "create", "edit"] }),
    ],
  },
  {
    name: "Teacher",
    description: "Classroom, attendance, and notification access.",
    permissions: permissionsFor({
      dashboard: ["view"],
      classes: ["view"],
      subjects: ["view"],
      students: ["view"],
      teachers: ["view"],
      assignments: ["view", "create", "edit"],
      timetable: ["view", "export"],
      attendance: ["view", "create", "edit"],
      attendance_reports: ["view", "export"],
      exams: ["view", "edit"],
      results: ["view", "export"],
      notifications: ["view", "create", "edit"],
      notifications_inbox: ["view", "edit"],
      academic_year: ["view"],
      profile: ["view"],
    }),
  },
  {
    name: "Accountant",
    description: "Fee management and read-only academic year selection.",
    permissions: permissionsFor({
      fees: ["view", "create", "edit", "export"],
      academic_year: ["view"],
    }),
  },
  {
    name: "Student",
    description: "Student self-service access.",
    permissions: permissionsFor({
      dashboard: ["view"],
      portal: ["view"],
      profile: ["view"],
      notifications_inbox: ["view"],
    }),
  },
  {
    name: "Parent",
    description: "Parent self-service access.",
    permissions: permissionsFor({
      dashboard: ["view"],
      portal: ["view"],
      profile: ["view"],
      notifications_inbox: ["view"],
    }),
  },
];

const LEGACY_ROLE_TO_SYSTEM_ROLE = {
  admin: "Admin",
  teacher: "Teacher",
  student: "Student",
  parent: "Parent",
};

const SYSTEM_ROLE_TO_LEGACY_ROLE = {
  "Super Admin": "admin",
  "Org Admin": "admin",
  Admin: "admin",
  "Branch Admin": "admin",
  Principal: "admin",
  Teacher: "teacher",
  Accountant: "admin",
  Student: "student",
  Parent: "parent",
};

const SYSTEM_ROLE_BY_NAME = new Map(
  SYSTEM_ROLE_DEFINITIONS.map((role) => [role.name, role]),
);
const FULL_ACCESS_PERMISSIONS = fullAccess(MODULES);

module.exports = {
  ACTIONS,
  CORE_MODULES,
  FULL_ACCESS_PERMISSIONS,
  LEGACY_ROLE_TO_SYSTEM_ROLE,
  MODULES,
  SYSTEM_ROLE_BY_NAME,
  SYSTEM_ROLE_DEFINITIONS,
  SYSTEM_ROLE_TO_LEGACY_ROLE,
};
