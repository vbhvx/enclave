import type { Permission } from '@/modules/rbac/rules'

export const BOARD_TEMPLATES = [
  { key: 'launch', title: 'Product launch', description: 'A checklist board for a release.', cards: ['Confirm launch date', 'Write release notes', 'Update the status page', 'Brief support'] },
  { key: 'support', title: 'Support queue', description: 'Triage requests from new to done.', cards: ['Refund request', 'Login problem', 'Question about limits'] },
  { key: 'hiring', title: 'Hiring pipeline', description: 'Track candidates by stage.', cards: ['Screen applicants', 'Schedule interviews', 'Send offer'] },
]

export const ROLE_TEMPLATES: { key: string; name: string; description: string; permissions: Permission[] }[] = [
  { key: 'auditor', name: 'Auditor', description: 'Reads the audit log and usage. Cannot change anything.', permissions: ['audit.read', 'usage.read', 'members.read', 'boards.read', 'cards.read', 'notifications.read'] },
  { key: 'support-lead', name: 'Support lead', description: 'Invites people and works in boards.', permissions: ['members.read', 'members.invite', 'boards.read', 'cards.read', 'cards.create', 'cards.edit_any', 'usage.read', 'notifications.read', 'inbox.write'] },
  { key: 'contractor', name: 'Contractor', description: 'Works on cards, sees nothing else.', permissions: ['boards.read', 'cards.read', 'cards.create', 'cards.edit_own', 'notifications.read'] },
]

export const UPDATES = [
  { title: 'Isolation console', body: 'The probe suite runs as one tenant against another and reports whether row-level security or the service guard denied each one.' },
  { title: 'Hash-chained audit log', body: 'Audit entries are append-only and linked by hash, so the log can report tampering.' },
  { title: 'Planned', body: 'Outbound webhooks, file uploads, SAML and SCIM, and a real billing provider are not built yet.' },
]
