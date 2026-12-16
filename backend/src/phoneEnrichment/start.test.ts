import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from '../test/testDb'

const db = vi.hoisted(() => ({ prisma: undefined as unknown as PrismaClient }))
vi.mock('../db', () => db)

import { startPhoneEnrichment } from './start'

let cleanUp: () => Promise<void>
const startWorkflow = vi.fn()
const run = (ids: number[]) => startPhoneEnrichment({ workflow: { start: startWorkflow } } as never, ids)
const createLead = (data: object = {}) =>
  db.prisma.lead.create({ data: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@acme.com', ...data } })
const getLead = (id: number) => db.prisma.lead.findUnique({ where: { id } })

beforeAll(async () => {
  const testDb = await createTestDb()
  db.prisma = testDb.prisma
  cleanUp = testDb.cleanUp
})
afterAll(() => cleanUp())
beforeEach(async () => {
  startWorkflow.mockReset().mockResolvedValue({})
  await db.prisma.lead.deleteMany()
})

describe('startPhoneEnrichment', () => {
  it.each([null, 'NO_DATA', 'FAILED'])('starts one workflow for a lead with status %s', async (status) => {
    const { id } = await createLead({
      phoneEnrichmentStatus: status,
      phoneEnrichmentSteps: [{ provider: 'orion', outcome: 'ERROR' }],
    })

    expect(await run([id])).toEqual({ startedCount: 1, skippedCount: 0, errors: [] })

    expect(startWorkflow).toHaveBeenCalledTimes(1)
    expect(startWorkflow.mock.calls[0][1]).toMatchObject({
      workflowId: `enrich-phone-${id}`,
      // The previous run already saved its result, so it may only be closing: replace it, don't join it.
      workflowIdConflictPolicy: 'TERMINATE_EXISTING',
      args: [{ leadId: id }],
    })
    expect(await getLead(id)).toMatchObject({ phoneEnrichmentStatus: 'PENDING', phoneEnrichmentSteps: [] })
  })

  it('skips leads that already have a phone', async () => {
    const { id } = await createLead({ phoneNumber: '5551234567' })

    expect(await run([id])).toEqual({ startedCount: 0, skippedCount: 1, errors: [] })
    expect(startWorkflow).not.toHaveBeenCalled()
    expect((await getLead(id))?.phoneEnrichmentStatus).toBeNull()
  })

  it('lets only one of two simultaneous requests replace a run', async () => {
    const { id } = await createLead({ phoneEnrichmentStatus: 'NO_DATA' })

    await Promise.all([run([id]), run([id])])

    const policies = startWorkflow.mock.calls.map(([, options]) => options.workflowIdConflictPolicy)
    expect(policies.sort()).toEqual(['TERMINATE_EXISTING', 'USE_EXISTING'])
  })

  it('keeps the progress of a running lead but still calls start, so a stuck lead recovers', async () => {
    const steps = [{ provider: 'orion', outcome: 'RUNNING' }]
    const { id } = await createLead({ phoneEnrichmentStatus: 'PENDING', phoneEnrichmentSteps: steps })

    await run([id])

    expect(startWorkflow).toHaveBeenCalledTimes(1)
    expect(startWorkflow.mock.calls[0][1]).toMatchObject({ workflowIdConflictPolicy: 'USE_EXISTING' })
    expect((await getLead(id))?.phoneEnrichmentSteps).toEqual(steps)
  })

  it('marks a lead FAILED when its workflow cannot start', async () => {
    startWorkflow.mockRejectedValueOnce(new Error('temporal down'))
    const { id } = await createLead()

    expect(await run([id])).toEqual({
      startedCount: 0,
      skippedCount: 0,
      errors: [{ leadId: id, leadName: 'Ada Lovelace', error: 'temporal down' }],
    })
    expect((await getLead(id))?.phoneEnrichmentStatus).toBe('FAILED')
  })

  it('returns null when none of the leads exist', async () => {
    expect(await run([999])).toBeNull()
  })
})
