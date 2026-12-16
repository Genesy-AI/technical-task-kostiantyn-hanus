import { execSync } from 'child_process'
import path from 'path'
import { TestWorkflowEnvironment } from '@temporalio/testing'
import { ApplicationFailure } from '@temporalio/common'
import { Worker } from '@temporalio/worker'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PHONE_PROVIDERS, PhoneLookupResult, PhoneProviderId } from '../phoneEnrichment/config'
import { enrichPhoneWorkflow, verifyEmailWorkflow } from './workflows'
import type { EmailVerificationStatus } from './types'

// Uses the locally installed `temporal` CLI when available, so tests run offline.
const temporalCliPath = (() => {
  try {
    return execSync('command -v temporal', { encoding: 'utf8' }).trim() || undefined
  } catch {
    return undefined
  }
})()

let env: TestWorkflowEnvironment

beforeAll(async () => {
  env = await TestWorkflowEnvironment.createLocal(
    temporalCliPath ? { server: { executable: { type: 'existing-path', path: temporalCliPath } } } : undefined
  )
}, 120_000)

afterAll(async () => {
  await env?.teardown()
})

const runWorkflow = async (verifyEmail: (email: string) => Promise<boolean>) => {
  const saved: Array<[number, EmailVerificationStatus]> = []
  let verifyCalls = 0
  const taskQueue = `test-${Math.random().toString(36).slice(2)}`

  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowsPath: path.join(__dirname, 'index.ts'),
    activities: {
      verifyEmail: async (email: string) => {
        verifyCalls += 1
        return verifyEmail(email)
      },
      saveEmailVerificationStatus: async (leadId: number, status: EmailVerificationStatus) => {
        saved.push([leadId, status])
      },
    },
  })

  const status = await worker.runUntil(
    env.client.workflow.execute(verifyEmailWorkflow, {
      taskQueue,
      workflowId: `verify-email-test-${taskQueue}`,
      args: [{ leadId: 7, email: 'someone@example.com' }],
    })
  )

  return { status, saved, verifyCalls }
}

describe('verifyEmailWorkflow', () => {
  it('saves VERIFIED when the email is valid', async () => {
    const { status, saved } = await runWorkflow(async () => true)

    expect(status).toBe('VERIFIED')
    expect(saved).toEqual([[7, 'VERIFIED']])
  })

  it('saves INVALID when the email is not valid', async () => {
    const { status, saved } = await runWorkflow(async () => false)

    expect(status).toBe('INVALID')
    expect(saved).toEqual([[7, 'INVALID']])
  })

  it('stops retrying after 3 attempts and saves FAILED instead of hanging', async () => {
    const { status, saved, verifyCalls } = await runWorkflow(async () => {
      throw new Error('provider unavailable')
    })

    expect(verifyCalls).toBe(3)
    expect(status).toBe('FAILED')
    expect(saved).toEqual([[7, 'FAILED']])
  }, 30_000)
})

describe('enrichPhoneWorkflow', () => {
  const notFound = async (): Promise<PhoneLookupResult> => ({ outcome: 'NOT_FOUND' })
  const found = async (): Promise<PhoneLookupResult> => ({ outcome: 'FOUND', phone: '5551234567' })
  const unavailable = async (): Promise<PhoneLookupResult> => {
    throw new Error('responded with 500')
  }

  // Runs real workers on the real provider queues; only the provider answers are faked.
  const enrich = async (
    providers: Record<PhoneProviderId, () => Promise<PhoneLookupResult>>,
    startTwice = false
  ) => {
    const calls: PhoneProviderId[] = []
    const saves: any[] = []
    const taskQueue = `test-${Math.random().toString(36).slice(2)}`
    const connection = env.nativeConnection

    const mainWorker = await Worker.create({
      connection,
      taskQueue,
      workflowsPath: path.join(__dirname, 'index.ts'),
      activities: {
        savePhoneEnrichment: async (_leadId: number, result: unknown) => {
          saves.push(result)
        },
      },
    })
    const providerWorkers = await Promise.all(
      PHONE_PROVIDERS.map(({ id, taskQueue }) =>
        Worker.create({
          connection,
          taskQueue,
          activities: {
            lookupPhone: async (requested: PhoneProviderId) => {
              // Proves that each provider is called through its own queue.
              expect(requested).toBe(id)
              calls.push(id)
              return providers[id]()
            },
          },
        })
      )
    )

    const start = () =>
      env.client.workflow.start(enrichPhoneWorkflow, {
        taskQueue,
        workflowId: `enrich-phone-${taskQueue}`,
        workflowIdConflictPolicy: 'USE_EXISTING',
        args: [{ leadId: 7 }],
      })

    let runIds: string[] = []
    let status: string | undefined
    const runAll = providerWorkers.reduce<() => Promise<unknown>>(
      (next, worker) => () => worker.runUntil(next),
      () =>
        mainWorker.runUntil(async () => {
          const handles = [await start(), ...(startTwice ? [await start()] : [])]
          runIds = handles.map((handle) => handle.firstExecutionRunId)
          status = await handles[0].result()
        })
    )
    await runAll()

    return { status, calls, saves, last: saves[saves.length - 1], runIds }
  }

  it('stops at the first provider that has a phone', async () => {
    const { status, calls, saves } = await enrich({ orion: found, astra: found, nimbus: found })

    expect(status).toBe('FOUND')
    expect(calls).toEqual(['orion'])
    expect(saves).toEqual([
      { status: 'PENDING', steps: [{ provider: 'orion', outcome: 'RUNNING' }] },
      { status: 'FOUND', steps: [{ provider: 'orion', outcome: 'FOUND' }], phone: '5551234567' },
    ])
  }, 30_000)

  it('reports NO_DATA when every provider answered or was skipped without a phone', async () => {
    const { status, calls, last } = await enrich({
      orion: async () => ({ outcome: 'SKIPPED', reason: 'no company website' }),
      astra: notFound,
      nimbus: notFound,
    })

    expect(status).toBe('NO_DATA')
    expect(calls).toEqual(['orion', 'astra', 'nimbus'])
    expect(last).toEqual({
      status: 'NO_DATA',
      steps: [
        { provider: 'orion', outcome: 'SKIPPED', reason: 'no company website' },
        { provider: 'astra', outcome: 'NOT_FOUND' },
        { provider: 'nimbus', outcome: 'NOT_FOUND' },
      ],
    })
  }, 30_000)

  it('tries a failing provider 3 times, then moves on to the next one', async () => {
    const { status, calls, last } = await enrich({ orion: unavailable, astra: found, nimbus: found })

    expect(status).toBe('FOUND')
    expect(calls).toEqual(['orion', 'orion', 'orion', 'astra'])
    expect(last.steps[0]).toEqual({ provider: 'orion', outcome: 'ERROR', reason: 'responded with 500' })
  }, 30_000)

  it('reports FAILED, not NO_DATA, when a provider could not answer', async () => {
    const { status, calls } = await enrich({
      orion: async () => {
        throw ApplicationFailure.nonRetryable('responded with 401')
      },
      astra: notFound,
      nimbus: notFound,
    })

    expect(status).toBe('FAILED')
    expect(calls).toEqual(['orion', 'astra', 'nimbus'])
  }, 30_000)

  it('joins the running workflow when started twice for the same lead', async () => {
    const { calls, runIds } = await enrich({ orion: found, astra: found, nimbus: found }, true)

    expect(runIds[0]).toBe(runIds[1])
    expect(calls).toEqual(['orion'])
  }, 30_000)
})
