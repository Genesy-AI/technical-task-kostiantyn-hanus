import { NativeConnection, Worker } from '@temporalio/worker'
import { PHONE_PROVIDERS } from './phoneEnrichment/config'
import { getMaxRequestsPerSecond } from './phoneEnrichment/providers'
import * as activities from './workflows/activities'

export async function runTemporalWorker() {
  // Read first, so a bad limit is reported before any worker is created.
  const phoneQueues = PHONE_PROVIDERS.map(({ id, taskQueue }) => ({
    taskQueue,
    maxTaskQueueActivitiesPerSecond: getMaxRequestsPerSecond(id),
  }))

  const connection = await NativeConnection.connect({
    address: 'localhost:7233',
  })
  try {
    const mainWorker = await Worker.create({
      connection,
      namespace: 'default',
      taskQueue: 'myQueue',
      workflowsPath: require.resolve('./workflows'),
      activities,
    })

    // One activity-only worker per phone provider. Temporal enforces maxTaskQueueActivitiesPerSecond
    // on the server, so the limit holds however many backend instances are running.
    const phoneWorkers = await Promise.all(
      phoneQueues.map((queue) =>
        Worker.create({
          connection,
          namespace: 'default',
          ...queue,
          activities: { lookupPhone: activities.lookupPhone },
        })
      )
    )

    await Promise.all([mainWorker, ...phoneWorkers].map((worker) => worker.run()))
  } finally {
    // Closing fails while other workers still run; that must not hide the error that stopped one.
    await connection.close().catch((error) => console.error('Could not close Temporal connection:', error))
  }
}
