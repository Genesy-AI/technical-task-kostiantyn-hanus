import { NativeConnection, Worker } from '@temporalio/worker'
import { PHONE_PROVIDERS } from './phoneEnrichment/config'
import { getMaxRequestsPerSecond } from './phoneEnrichment/providers'
import * as activities from './workflows/activities'

export async function runTemporalWorker() {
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
      PHONE_PROVIDERS.map(({ id, taskQueue }) =>
        Worker.create({
          connection,
          namespace: 'default',
          taskQueue,
          activities: { lookupPhone: activities.lookupPhone },
          maxTaskQueueActivitiesPerSecond: getMaxRequestsPerSecond(id),
        })
      )
    )

    await Promise.all([mainWorker, ...phoneWorkers].map((worker) => worker.run()))
  } finally {
    await connection.close()
  }
}
