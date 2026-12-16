import { execSync } from 'child_process'
import path from 'path'
import { TestWorkflowEnvironment } from '@temporalio/testing'
import { Worker } from '@temporalio/worker'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { verifyEmailWorkflow } from './workflows'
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
