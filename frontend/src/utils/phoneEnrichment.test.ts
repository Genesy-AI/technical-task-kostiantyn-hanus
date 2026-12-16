import { describe, expect, it } from 'vitest'
import {
  emptyPhoneProgress,
  getPhoneCell,
  hasPendingPhoneEnrichment,
  LeadPhoneEnrichment,
  trackPhoneProgress,
} from './phoneEnrichment'

const lead = (data: Partial<LeadPhoneEnrichment> = {}): LeadPhoneEnrichment => ({
  id: 1,
  phoneNumber: null,
  phoneEnrichmentStatus: null,
  phoneEnrichmentSteps: null,
  ...data,
})

describe('getPhoneCell', () => {
  it('shows a dash when nothing is known', () => {
    expect(getPhoneCell(lead())).toEqual({ text: '-', title: '', tone: 'default' })
  })

  it('names the provider being asked and what happened so far', () => {
    const cell = getPhoneCell(
      lead({
        phoneEnrichmentStatus: 'PENDING',
        phoneEnrichmentSteps: [
          { provider: 'orion', outcome: 'SKIPPED', reason: 'no company website' },
          { provider: 'astra', outcome: 'RUNNING' },
        ],
      })
    )
    expect(cell).toEqual({
      text: 'Searching Astra Dialer (2/3)…',
      title: 'Orion Connect: skipped (no company website)\nAstra Dialer: searching…',
      tone: 'pending',
    })
  })

  it('shows progress before the first provider is called', () => {
    expect(getPhoneCell(lead({ phoneEnrichmentStatus: 'PENDING', phoneEnrichmentSteps: [] })).text).toBe(
      'Starting search…'
    )
  })

  it('distinguishes no data from a failure', () => {
    expect(getPhoneCell(lead({ phoneEnrichmentStatus: 'NO_DATA' }))).toMatchObject({
      text: 'No data found',
      tone: 'muted',
    })
    expect(
      getPhoneCell(
        lead({
          phoneEnrichmentStatus: 'FAILED',
          phoneEnrichmentSteps: [
            { provider: 'orion', outcome: 'ERROR', reason: 'responded with 500' },
            { provider: 'astra', outcome: 'NOT_FOUND' },
          ],
        })
      )
    ).toEqual({
      text: 'Failed, try again',
      title: 'Orion Connect: failed (responded with 500)\nAstra Dialer: no phone found',
      tone: 'error',
    })
  })

  it('shows the number and its source', () => {
    expect(
      getPhoneCell(
        lead({
          phoneNumber: '5551234567',
          phoneEnrichmentStatus: 'FOUND',
          phoneEnrichmentSteps: [{ provider: 'orion', outcome: 'FOUND' }],
        })
      )
    ).toEqual({ text: '5551234567', title: 'Orion Connect: phone found', tone: 'default' })
  })

  it('prefers a number imported after an unsuccessful search', () => {
    expect(getPhoneCell(lead({ phoneNumber: '5551234567', phoneEnrichmentStatus: 'NO_DATA' }))).toEqual({
      text: '5551234567',
      title: '',
      tone: 'default',
    })
  })
})

describe('hasPendingPhoneEnrichment', () => {
  it('is true only when some lead is pending', () => {
    expect(hasPendingPhoneEnrichment([lead(), lead({ phoneEnrichmentStatus: 'PENDING' })])).toBe(true)
    expect(hasPendingPhoneEnrichment([lead({ phoneEnrichmentStatus: 'FAILED' })])).toBe(false)
    expect(hasPendingPhoneEnrichment(undefined)).toBe(false)
  })
})

describe('trackPhoneProgress', () => {
  it('reports every outcome once the last lead finishes', () => {
    const batch = (...statuses: LeadPhoneEnrichment['phoneEnrichmentStatus'][]) =>
      statuses.map((phoneEnrichmentStatus, id) => lead({ id, phoneEnrichmentStatus }))

    const first = trackPhoneProgress(emptyPhoneProgress(), batch('PENDING', 'PENDING', 'PENDING', 'FOUND'))
    const second = trackPhoneProgress(first.state, batch('FOUND', 'PENDING', 'NO_DATA', 'FOUND'))
    const third = trackPhoneProgress(second.state, batch('FOUND', 'FAILED', 'NO_DATA', 'FOUND'))

    expect([first.summary, second.summary]).toEqual([null, null])
    expect(third.summary).toEqual({ found: 1, noData: 1, failed: 1 })
    expect(third.state).toEqual(emptyPhoneProgress())
  })
})
