import { describe, expect, it } from 'vitest'
import { canAssignRole, canGrantPermissions, canManageMember, rankForPermissions, isPermission, SYSTEM_ROLE_RANK } from '@/modules/rbac/rules'
import { evaluateLimit, meterState, periodStart, thresholdCrossed } from '@/modules/limits/rules'
import { slugProblem, slugify, slugCooldownRemainingMs, SLUG_CHANGE_COOLDOWN_DAYS } from '@/modules/orgs/rules'

describe('role ceiling', () => {
  it('allows assigning equal or lower rank only', () => {
    expect(canAssignRole(SYSTEM_ROLE_RANK.admin, SYSTEM_ROLE_RANK.member)).toBe(true)
    expect(canAssignRole(SYSTEM_ROLE_RANK.admin, SYSTEM_ROLE_RANK.admin)).toBe(true)
    expect(canAssignRole(SYSTEM_ROLE_RANK.admin, SYSTEM_ROLE_RANK.owner)).toBe(false)
    expect(canAssignRole(SYSTEM_ROLE_RANK.member, SYSTEM_ROLE_RANK.admin)).toBe(false)
  })
  it('does not let a lower role manage a higher one', () => {
    expect(canManageMember(SYSTEM_ROLE_RANK.admin, SYSTEM_ROLE_RANK.owner)).toBe(false)
    expect(canManageMember(SYSTEM_ROLE_RANK.owner, SYSTEM_ROLE_RANK.admin)).toBe(true)
  })
})

describe('custom roles', () => {
  it('ranks above Member only when administrative permissions are present', () => {
    expect(rankForPermissions(['boards.read', 'cards.read'])).toBe(150)
    expect(rankForPermissions(['boards.read', 'members.invite'])).toBe(250)
    expect(rankForPermissions(['roles.manage'])).toBeLessThan(SYSTEM_ROLE_RANK.admin)
  })
  it('never lets someone grant a permission they lack', () => {
    const actor = new Set(['boards.read', 'members.invite'])
    expect(canGrantPermissions(actor, ['boards.read'])).toBe(true)
    expect(canGrantPermissions(actor, ['boards.read', 'billing.manage'])).toBe(false)
  })
  it('recognises only known permissions', () => {
    expect(isPermission('members.invite')).toBe(true)
    expect(isPermission('members.invite; drop table')).toBe(false)
  })
})

describe('limit evaluation', () => {
  it('allows up to and including the limit', () => {
    expect(evaluateLimit(3, 2, 1)).toMatchObject({ allowed: true, remaining: 1, next: 3 })
    expect(evaluateLimit(3, 3, 1)).toMatchObject({ allowed: false, remaining: 0 })
  })
  it('blocks creates while over limit after a downgrade', () => {
    expect(evaluateLimit(3, 7, 1).allowed).toBe(false)
    expect(evaluateLimit(3, 7, 1).remaining).toBe(0)
  })
  it('reports threshold crossings once', () => {
    expect(thresholdCrossed(3, 4, 5)).toBe(80)
    expect(thresholdCrossed(4, 5, 5)).toBe(100)
    expect(thresholdCrossed(0, 5, 5)).toBe(100)
    expect(thresholdCrossed(4, 4, 5)).toBeNull()
    expect(thresholdCrossed(5, 4, 5)).toBeNull()
  })
  it('labels meter states for text and pattern, not colour alone', () => {
    expect(meterState(1, 5)).toBe('ok')
    expect(meterState(4, 5)).toBe('warning')
    expect(meterState(5, 5)).toBe('full')
    expect(meterState(6, 5)).toBe('over')
  })
  it('keys periods by UTC month', () => {
    expect(periodStart(new Date('2026-03-31T23:59:59Z'))).toBe('2026-03-01')
  })
})

describe('slugs', () => {
  it('derives a slug from a name', () => {
    expect(slugify('Acme, Inc.')).toBe('acme-inc')
    expect(slugify('  Ünïcode Café  ')).toBe('unicode-cafe')
  })
  it('enforces length, format and reserved words', () => {
    expect(slugProblem('ab')).toBe('length')
    expect(slugProblem('a'.repeat(41))).toBe('length')
    expect(slugProblem('Has-Caps')).toBe('format')
    expect(slugProblem('-lead')).toBe('format')
    expect(slugProblem('dou--ble')).toBe('format')
    expect(slugProblem('admin')).toBe('reserved')
    expect(slugProblem('acme-co')).toBeNull()
  })
  it('limits slug changes to once per cooldown', () => {
    const now = new Date('2026-01-10T00:00:00Z')
    expect(slugCooldownRemainingMs(null, now)).toBe(0)
    expect(slugCooldownRemainingMs(new Date('2026-01-08T00:00:00Z'), now)).toBeGreaterThan(0)
    expect(slugCooldownRemainingMs(new Date(now.getTime() - SLUG_CHANGE_COOLDOWN_DAYS * 86_400_000 - 1), now)).toBe(0)
  })
})
