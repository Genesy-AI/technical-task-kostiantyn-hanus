import type { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb } from '../../test/testDb'

const db = vi.hoisted(() => ({ prisma: undefined as unknown as PrismaClient }))
vi.mock('../../db', () => db)

import { lookupPhone, savePhoneEnrichment } from './phoneEnrichment'

let cleanUp: () => Promise<void>
const person = { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@acme.com' }

beforeAll(async () => {
  const testDb = await createTestDb()
  db.prisma = testDb.prisma
  cleanUp = testDb.cleanUp
})
afterAll(() => cleanUp())
beforeEach(async () => {
  await db.prisma.lead.deleteMany()
})

describe('savePhoneEnrichment', () => {
  it('saves progress without touching the phone', async () => {
    const { id } = await db.prisma.lead.create({ data: person })
    const steps = [{ provider: 'orion' as const, outcome: 'RUNNING' as const }]

    await savePhoneEnrichment(id, { status: 'PENDING', steps })

    expect(await db.prisma.lead.findUnique({ where: { id } })).toMatchObject({
      phoneEnrichmentStatus: 'PENDING',
      phoneEnrichmentSteps: steps,
      phoneNumber: null,
    })
  })

  it.each([null, ''])('saves the phone when the current one is %j', async (phoneNumber) => {
    const { id } = await db.prisma.lead.create({ data: { ...person, phoneNumber } })
    await savePhoneEnrichment(id, { status: 'FOUND', steps: [], phone: '5551234567' })
    expect((await db.prisma.lead.findUnique({ where: { id } }))?.phoneNumber).toBe('5551234567')
  })

  it('never overwrites a phone that was set while the workflow ran', async () => {
    const { id } = await db.prisma.lead.create({ data: { ...person, phoneNumber: '111-111-1111' } })

    await savePhoneEnrichment(id, { status: 'FOUND', steps: [], phone: '5551234567' })

    expect(await db.prisma.lead.findUnique({ where: { id } })).toMatchObject({
      phoneNumber: '111-111-1111',
      phoneEnrichmentStatus: 'FOUND',
    })
  })

  it('names the provider as the source only when its phone was stored', async () => {
    const found = { status: 'FOUND' as const, steps: [{ provider: 'orion' as const, outcome: 'FOUND' as const }], phone: '5551234567' }
    const getSteps = async (id: number) =>
      (await db.prisma.lead.findUnique({ where: { id } }))?.phoneEnrichmentSteps
    const imported = await db.prisma.lead.create({ data: { ...person, phoneNumber: '111-111-1111' } })
    const blank = await db.prisma.lead.create({ data: person })

    await savePhoneEnrichment(imported.id, found)
    await savePhoneEnrichment(blank.id, found)
    await savePhoneEnrichment(blank.id, found) // Temporal may run the same activity twice.

    expect(await getSteps(imported.id)).toEqual([])
    expect(await getSteps(blank.id)).toEqual(found.steps)
  })

  it('ignores a lead that was deleted', async () => {
    await expect(
      savePhoneEnrichment(999, { status: 'FOUND', steps: [], phone: '5551234567' })
    ).resolves.toBeUndefined()
  })
})

describe('lookupPhone', () => {
  it('does not call the provider when the lead got a phone in the meantime', async () => {
    const { id } = await db.prisma.lead.create({ data: { ...person, phoneNumber: '111-111-1111' } })
    expect(await lookupPhone('astra', id)).toEqual({ outcome: 'ALREADY_HAS_PHONE' })
  })

  it('does not retry when the lead was deleted', async () => {
    await expect(lookupPhone('astra', 999)).rejects.toMatchObject({ nonRetryable: true })
  })
})
