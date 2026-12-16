import './env'
import express, { Request, Response } from 'express'
import { Connection, Client } from '@temporalio/client'
import { verifyEmailWorkflow } from './workflows'
import { generateMessageFromTemplate } from './utils/messageGenerator'
import { isAcceptableCountryCode } from './utils/countryCodes'
import {
  getBlankFieldUpdates,
  getNameKey,
  isSameEmail,
  mergeDuplicateLeads,
  normalizeLead,
} from './utils/leadImport'
import { startPhoneEnrichment } from './phoneEnrichment/start'
import { runTemporalWorker } from './worker'
import { prisma } from './db'
const app = express()
app.use(express.json())

app.use(function (req, res, next) {
  res.header('Access-Control-Allow-Origin', '*')
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept')
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.sendStatus(200)
    return
  }

  next()
})

app.post('/leads', async (req: Request, res: Response) => {
  const { name, lastName, email } = req.body

  if (!name || !lastName || !email) {
    return res.status(400).json({ error: 'firstName, lastName, and email are required' })
  }

  const lead = await prisma.lead.create({
    data: {
      firstName: String(name),
      lastName: String(lastName),
      email: String(email),
    },
  })
  res.json(lead)
})

app.get('/leads/:id', async (req: Request, res: Response) => {
  const { id } = req.params
  const lead = await prisma.lead.findUnique({
    where: {
      id: Number(id),
    },
  })
  res.json(lead)
})

app.get('/leads', async (req: Request, res: Response) => {
  const leads = await prisma.lead.findMany()

  res.json(leads)
})

app.patch('/leads/:id', async (req: Request, res: Response) => {
  const { id } = req.params
  const { name, email } = req.body
  const lead = await prisma.lead.update({
    where: {
      id: Number(id),
    },
    data: {
      firstName: String(name),
      email: String(email),
    },
  })
  res.json(lead)
})

app.delete('/leads/:id', async (req: Request, res: Response) => {
  const { id } = req.params
  await prisma.lead.delete({
    where: {
      id: Number(id),
    },
  })
  res.json()
})

app.delete('/leads', async (req: Request, res: Response) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ error: 'Request body is required and must be valid JSON' })
  }

  const { ids } = req.body

  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'ids must be a non-empty array' })
  }

  try {
    const result = await prisma.lead.deleteMany({
      where: {
        id: {
          in: ids.map((id) => Number(id)),
        },
      },
    })

    res.json({ deletedCount: result.count })
  } catch (error) {
    console.error('Error deleting leads:', error)
    res.status(500).json({ error: 'Failed to delete leads' })
  }
})

app.post('/leads/generate-messages', async (req: Request, res: Response) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ error: 'Request body is required and must be valid JSON' })
  }

  const { leadIds, template } = req.body

  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    return res.status(400).json({ error: 'leadIds must be a non-empty array' })
  }

  if (!template || typeof template !== 'string') {
    return res.status(400).json({ error: 'template must be a non-empty string' })
  }

  try {
    const leads = await prisma.lead.findMany({
      where: {
        id: {
          in: leadIds.map((id) => Number(id)),
        },
      },
    })

    if (leads.length === 0) {
      return res.status(404).json({ error: 'No leads found with the provided IDs' })
    }

    let generatedCount = 0
    const errors: Array<{ leadId: number; leadName: string; error: string }> = []

    for (const lead of leads) {
      try {
        const message = generateMessageFromTemplate(template, lead)

        await prisma.lead.update({
          where: { id: lead.id },
          data: { message },
        })

        generatedCount++
      } catch (error) {
        errors.push({
          leadId: lead.id,
          leadName: `${lead.firstName} ${lead.lastName}`.trim(),
          error: error instanceof Error ? error.message : 'Unknown error',
        })
      }
    }

    res.json({
      success: true,
      generatedCount,
      errors,
    })
  } catch (error) {
    console.error('Error generating messages:', error)
    res.status(500).json({ error: 'Failed to generate messages' })
  }
})

app.post('/leads/bulk', async (req: Request, res: Response) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ error: 'Request body is required and must be valid JSON' })
  }

  const { leads } = req.body

  if (!Array.isArray(leads) || leads.length === 0) {
    return res.status(400).json({ error: 'leads must be a non-empty array' })
  }

  try {
    const validLeads = leads.filter((lead) => {
      return (
        lead.firstName &&
        lead.lastName &&
        lead.email &&
        typeof lead.firstName === 'string' &&
        lead.firstName.trim() &&
        typeof lead.lastName === 'string' &&
        lead.lastName.trim() &&
        typeof lead.email === 'string' &&
        lead.email.trim() &&
        isAcceptableCountryCode(lead.countryCode)
      )
    })

    if (validLeads.length === 0) {
      return res
        .status(400)
        .json({
          error:
            'No valid leads found. firstName, lastName, and email are required; countryCode, if provided, must be an ISO 3166-1 alpha-2 code.',
        })
    }

    const existingLeads = await prisma.lead.findMany({
      where: {
        OR: validLeads.map((lead) => ({
          AND: [{ firstName: lead.firstName.trim() }, { lastName: lead.lastName.trim() }],
        })),
      },
    })

    const existingLeadsByName = new Map<string, typeof existingLeads>()
    for (const lead of existingLeads) {
      const key = getNameKey(lead)
      existingLeadsByName.set(key, [...(existingLeadsByName.get(key) ?? []), lead])
    }

    const uniqueLeads = mergeDuplicateLeads(validLeads.map(normalizeLead))

    let importedCount = 0
    let updatedCount = 0
    let duplicatesSkipped = validLeads.length - uniqueLeads.length
    const errors: Array<{ lead: any; error: string }> = []

    for (const incoming of uniqueLeads) {
      try {
        const sameNameLeads = existingLeadsByName.get(getNameKey(incoming))

        if (!sameNameLeads) {
          await prisma.lead.create({ data: incoming })
          importedCount++
          continue
        }

        // A name alone is too weak to identify a person, so only fill blanks when the email matches too.
        const existing = sameNameLeads.find((candidate) => isSameEmail(candidate.email, incoming.email))
        const updates = existing ? getBlankFieldUpdates(existing, incoming) : {}

        if (!existing || Object.keys(updates).length === 0) {
          duplicatesSkipped++
          continue
        }

        await prisma.lead.update({ where: { id: existing.id }, data: updates })
        updatedCount++
      } catch (error) {
        errors.push({
          lead: incoming,
          error: error instanceof Error ? error.message : 'Unknown error',
        })
      }
    }

    res.json({
      success: true,
      importedCount,
      updatedCount,
      duplicatesSkipped,
      invalidLeads: leads.length - validLeads.length,
      errors,
    })
  } catch (error) {
    console.error('Error importing leads:', error)
    res.status(500).json({ error: 'Failed to import leads' })
  }
})

app.post('/leads/verify-emails', async (req: Request, res: Response) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ error: 'Request body is required and must be valid JSON' })
  }

  const { leadIds } = req.body as { leadIds?: number[] }

  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    return res.status(400).json({ error: 'leadIds must be a non-empty array' })
  }

  try {
    const leads = await prisma.lead.findMany({
      where: { id: { in: leadIds.map((id) => Number(id)) } },
    })

    if (leads.length === 0) {
      return res.status(404).json({ error: 'No leads found with the provided IDs' })
    }

    // Mark as pending before starting, so the UI shows progress right away.
    // Each workflow saves its own outcome (VERIFIED / INVALID / FAILED) when it finishes.
    await prisma.lead.updateMany({
      where: { id: { in: leads.map((lead) => lead.id) } },
      data: { emailVerificationStatus: 'PENDING' },
    })

    const connection = await Connection.connect({ address: 'localhost:7233' })
    const errors: Array<{ leadId: number; leadName: string; error: string }> = []
    try {
      const client = new Client({ connection, namespace: 'default' })

      const starts = await Promise.allSettled(
        leads.map((lead) =>
          client.workflow.start(verifyEmailWorkflow, {
            taskQueue: 'myQueue',
            // One verification per lead at a time: a repeated request joins the running workflow.
            workflowId: `verify-email-${lead.id}`,
            workflowIdConflictPolicy: 'USE_EXISTING',
            args: [{ leadId: lead.id, email: lead.email }],
          })
        )
      )

      for (const [index, start] of starts.entries()) {
        if (start.status === 'fulfilled') continue
        const lead = leads[index]
        errors.push({
          leadId: lead.id,
          leadName: `${lead.firstName} ${lead.lastName}`.trim(),
          error: start.reason instanceof Error ? start.reason.message : 'Unknown error',
        })
        await prisma.lead.update({ where: { id: lead.id }, data: { emailVerificationStatus: 'FAILED' } })
      }
    } finally {
      await connection.close()
    }

    res.status(202).json({ startedCount: leads.length - errors.length, errors })
  } catch (error) {
    console.error('Error verifying emails:', error)
    res.status(500).json({ error: 'Failed to verify emails' })
  }
})

app.post('/leads/enrich-phones', async (req: Request, res: Response) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ error: 'Request body is required and must be valid JSON' })
  }

  const { leadIds } = req.body as { leadIds?: number[] }

  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    return res.status(400).json({ error: 'leadIds must be a non-empty array' })
  }

  try {
    const connection = await Connection.connect({ address: 'localhost:7233' })
    try {
      const client = new Client({ connection, namespace: 'default' })
      const result = await startPhoneEnrichment(
        client,
        leadIds.map((id) => Number(id))
      )

      if (!result) return res.status(404).json({ error: 'No leads found with the provided IDs' })
      res.status(202).json(result)
    } finally {
      await connection.close()
    }
  } catch (error) {
    console.error('Error enriching phones:', error)
    res.status(500).json({ error: 'Failed to enrich phones' })
  }
})

app.listen(4000, () => {
  console.log('Express server is running on port 4000')
})

runTemporalWorker().catch((err) => {
  console.error(err)
  process.exit(1)
})
