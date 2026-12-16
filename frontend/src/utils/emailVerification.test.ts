import { describe, it, expect } from 'vitest'
import {
  getEmailVerificationBadge,
  hasPendingVerification,
  trackVerificationProgress,
} from './emailVerification'

const lead = (
  id: number,
  emailVerificationStatus: 'PENDING' | 'VERIFIED' | 'INVALID' | 'FAILED' | null,
  emailVerified: boolean | null = null
) => ({ id, emailVerificationStatus, emailVerified })

describe('getEmailVerificationBadge', () => {
  it('shows progress while verification is pending', () => {
    expect(getEmailVerificationBadge(lead(1, 'PENDING'))).toEqual({ icon: '⏳', label: 'Verifying email…' })
  })

  it('shows a failure badge when verification could not complete', () => {
    expect(getEmailVerificationBadge(lead(1, 'FAILED'))).toEqual({
      icon: '⚠️',
      label: 'Verification failed, try again',
    })
  })

  it('falls back to the verified flag otherwise', () => {
    expect(getEmailVerificationBadge(lead(1, 'VERIFIED', true)).icon).toBe('✅')
    expect(getEmailVerificationBadge(lead(1, 'INVALID', false)).icon).toBe('❌')
    expect(getEmailVerificationBadge(lead(1, null, null)).icon).toBe('❓')
  })
})

describe('hasPendingVerification', () => {
  it('is true only when some lead is pending', () => {
    expect(hasPendingVerification([lead(1, 'VERIFIED'), lead(2, 'PENDING')])).toBe(true)
    expect(hasPendingVerification([lead(1, 'VERIFIED'), lead(2, null)])).toBe(false)
    expect(hasPendingVerification(undefined)).toBe(false)
  })
})

describe('trackVerificationProgress', () => {
  const pending = (...ids: number[]) => ({ pendingIds: new Set(ids), finished: { verified: 0, invalid: 0, failed: 0 } })

  it('does not report while any lead of the batch is still pending', () => {
    const leads = [lead(1, 'VERIFIED'), lead(2, 'INVALID'), lead(3, 'PENDING')]

    const { summary, state } = trackVerificationProgress(pending(1, 2, 3), leads)

    expect(summary).toBeNull()
    expect([...state.pendingIds]).toEqual([3])
    expect(state.finished).toEqual({ verified: 1, invalid: 1, failed: 0 })
  })

  it('reports the whole batch once the last pending lead finishes', () => {
    const first = trackVerificationProgress(pending(1, 2, 3), [lead(1, 'VERIFIED'), lead(2, 'INVALID'), lead(3, 'PENDING')])

    const second = trackVerificationProgress(first.state, [lead(1, 'VERIFIED'), lead(2, 'INVALID'), lead(3, 'FAILED')])

    expect(second.summary).toEqual({ verified: 1, invalid: 1, failed: 1 })
    expect(second.state).toEqual(pending())
  })

  it('keeps waiting when new leads start verifying mid-batch', () => {
    const first = trackVerificationProgress(pending(1), [lead(1, 'VERIFIED'), lead(2, 'PENDING')])

    expect(first.summary).toBeNull()
    expect([...first.state.pendingIds]).toEqual([2])

    const second = trackVerificationProgress(first.state, [lead(1, 'VERIFIED'), lead(2, 'VERIFIED')])
    expect(second.summary).toEqual({ verified: 2, invalid: 0, failed: 0 })
  })

  it('reports nothing when no verification was in progress', () => {
    expect(trackVerificationProgress(pending(), [lead(1, 'VERIFIED')]).summary).toBeNull()
  })

  it('does not count leads that disappear (e.g. deleted) as finished', () => {
    const { summary, state } = trackVerificationProgress(pending(1, 2), [lead(2, 'PENDING')])

    expect(summary).toBeNull()
    expect([...state.pendingIds]).toEqual([2])
    expect(state.finished).toEqual({ verified: 0, invalid: 0, failed: 0 })
  })
})
