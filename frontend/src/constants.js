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

// Shared demo login IDs published in the README (passwords stay in the README, never prefilled here).
export const DEMO_ACCOUNT_IDS = [
  { role: 'Student', id: 'student.demo' },
  { role: 'Faculty', id: 'faculty.demo' },
  { role: 'HOD', id: 'hod.demo' },
  { role: 'Principal', id: 'principal.demo' },
  { role: 'Admin', id: 'admin.demo' },
];
