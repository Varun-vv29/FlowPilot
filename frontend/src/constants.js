// Workspace tabs and initial screen per signed-in role (ARCHITECTURE.md → Permissions).
export const TABS_BY_ROLE = {
  STUDENT: [
    { id: 'workflows', label: 'Workflows' },
    { id: 'mine', label: 'My Requests' },
  ],
  FACULTY: [
    { id: 'inbox', label: 'Inbox' },
    { id: 'workflows', label: 'Workflows' },
    { id: 'mine', label: 'My Requests' },
  ],
  HOD: [
    { id: 'inbox', label: 'Inbox' },
    { id: 'workflows', label: 'Workflows' },
    { id: 'mine', label: 'My Requests' },
  ],
  PRINCIPAL: [
    { id: 'inbox', label: 'Inbox' },
    { id: 'workflows', label: 'Workflows' },
    { id: 'mine', label: 'My Requests' },
  ],
  ADMIN: [
    { id: 'build', label: 'Build' },
    { id: 'workflows', label: 'Workflows' },
    { id: 'inbox', label: 'Inbox' },
    { id: 'all', label: 'All Requests' },
    { id: 'audit', label: 'Audit Log' },
  ],
};

export const DEFAULT_TAB_BY_ROLE = {
  STUDENT: 'workflows',
  FACULTY: 'inbox',
  HOD: 'inbox',
  PRINCIPAL: 'inbox',
  ADMIN: 'build',
};

export function tabsForRole(role) {
  return TABS_BY_ROLE[role] || [];
}

export function defaultTabForRole(role) {
  return DEFAULT_TAB_BY_ROLE[role] || 'workflows';
}

// Shared demo credentials published in the README (autofilled when the user clicks a demo row).
export const DEMO_ACCOUNTS = [
  { role: 'Student', id: 'student.demo', password: 'Campus-Fern-27' },
  { role: 'Faculty', id: 'faculty.demo', password: 'Lecture-Maple-48' },
  { role: 'HOD', id: 'hod.demo', password: 'Dept-Cedar-63' },
  { role: 'Principal', id: 'principal.demo', password: 'Hall-Aster-85' },
  { role: 'Admin', id: 'admin.demo', password: 'Office-Birch-94' },
];
