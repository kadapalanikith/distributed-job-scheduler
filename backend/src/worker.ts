import { WorkerStatus, Job, JobStatus, RetryStrategy, LogLevel } from '@prisma/client';
import parser from 'cron-parser';
import dotenv from 'dotenv';
import { prisma } from './prisma';

dotenv.config();

export class WorkerService {
  private workerId!: string;
  private workerName: string;
  private pollIntervalMs: number = 1000;
  private heartbeatIntervalMs: number = 5000;
  private cronCheckIntervalMs: number = 5000;
  private recoveryIntervalMs: number = 15000;

  private isRunning: boolean = false;
  private isDraining: boolean = false;
  private activeJobsCount: number = 0;
  private activeExecutions: Set<Promise<void>> = new Set();

  private pollTimer?: NodeJS.Timeout;
  private heartbeatTimer?: NodeJS.Timeout;
  private cronTimer?: NodeJS.Timeout;
  private recoveryTimer?: NodeJS.Timeout;

  constructor(name?: string) {
    this.workerName = name || `Worker-${process.pid}-${Math.random().toString(36).substring(2, 7)}`;
  }

  // Bootstraps the worker node
  public async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.isDraining = false;

    console.log(`[Worker] Starting worker "${this.workerName}"...`);

    // 1. Register worker in DB
    const worker = await prisma.worker.create({
      data: {
        name: this.workerName,
        status: 'ACTIVE',
      },
    });
    this.workerId = worker.id;
    console.log(`[Worker] Registered with database ID: ${this.workerId}`);

    // 2. Start heartbeats
    this.heartbeatTimer = setInterval(() => this.sendHeartbeat(), this.heartbeatIntervalMs);

    // 3. Start Polling Loop
    this.pollTimer = setInterval(() => this.pollAndExecute(), this.pollIntervalMs);

    // 4. Start Cron Job Scheduler loop
    this.cronTimer = setInterval(() => this.triggerCronJobs(), this.cronCheckIntervalMs);

    // 5. Start Orphaned Job Recovery loop
    this.recoveryTimer = setInterval(() => this.recoverOrphanedJobs(), this.recoveryIntervalMs);

    // Write initial heartbeat
    await this.sendHeartbeat();
    console.log('[Worker] Boot completed. Listening for jobs...');
  }

  // Sends active state status to database
  private async sendHeartbeat() {
    try {
      await prisma.worker.update({
        where: { id: this.workerId },
        data: {
          lastHeartbeat: new Date(),
          status: this.isDraining ? 'DRAINING' : 'ACTIVE',
        },
      });

      await prisma.workerHeartbeat.create({
        data: {
          workerId: this.workerId,
          status: this.isDraining ? 'DRAINING' : 'ACTIVE',
          details: {
            activeJobs: this.activeJobsCount,
            memoryUsage: process.memoryUsage(),
          },
        },
      });
    } catch (error) {
      console.error('[Worker] Failed to write heartbeat:', error);
    }
  }

  // Polling loop to fetch and lock jobs
  private async pollAndExecute() {
    if (this.isDraining || !this.isRunning) return;

    try {
      // Find and claim a job atomically using SELECT ... FOR UPDATE SKIP LOCKED
      // Check that the queue concurrency has not been exceeded.
      // We claim ONE job at a time. This method runs every 1 second, or can poll rapidly if jobs are available.
      const claimedJob = await this.claimNextJob();

      if (claimedJob) {
        console.log(`[Worker] Claimed Job ${claimedJob.id} from queue ${claimedJob.queueId}`);
        const executionPromise = this.executeJob(claimedJob);
        
        // Track active execution for graceful shutdown
        this.activeExecutions.add(executionPromise);
        this.activeJobsCount++;

        executionPromise.finally(() => {
          this.activeExecutions.delete(executionPromise);
          this.activeJobsCount--;
          // Trigger immediate poll check if we just completed a job to clear backlog faster
          if (!this.isDraining) {
            setImmediate(() => this.pollAndExecute());
          }
        });
      }
    } catch (error) {
      console.error('[Worker] Polling tick encountered error:', error);
    }
  }

  // Atomic claim using raw query
  private async claimNextJob(): Promise<Job | null> {
    // 1. We query Postgres database using raw update with SKIP LOCKED
    // 2. We inject queue-level maxConcurrency limits into the claim filters.
    // 3. We set the lease duration for 5 minutes (expiresAt)
    try {
      const results = await prisma.$queryRawUnsafe<Job[]>(`
        UPDATE "jobs"
        SET 
          "status" = 'CLAIMED',
          "lockedById" = $1::uuid,
          "lockedAt" = NOW(),
          "expiresAt" = NOW() + INTERVAL '5 minutes',
          "attemptCount" = "attemptCount" + 1,
          "updatedAt" = NOW()
        WHERE "id" = (
          SELECT j."id"
          FROM "jobs" j
          JOIN "queues" q ON j."queueId" = q."id"
          WHERE j."status" = 'QUEUED'
            AND j."runAt" <= NOW()
            AND q."status" = 'ACTIVE'
            AND (
              SELECT COUNT(*)
              FROM "jobs" active_jobs
              WHERE active_jobs."queueId" = q."id"
                AND active_jobs."status" IN ('CLAIMED', 'RUNNING')
            ) < q."maxConcurrency"
          ORDER BY j."priority" DESC, j."createdAt" ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        )
        RETURNING *;
      `, this.workerId);

      return results && results.length > 0 ? results[0] : null;
    } catch (error) {
      console.error('[Worker] Claim raw SQL execution failed:', error);
      return null;
    }
  }

  // Executing a job's task and processing transitions
  private async executeJob(job: Job) {
    const startedAt = new Date();
    
    // Create running execution record
    const execution = await prisma.jobExecution.create({
      data: {
        jobId: job.id,
        workerId: this.workerId,
        status: 'RUNNING',
        startedAt,
      },
    });

    // Update job state to RUNNING
    await prisma.job.update({
      where: { id: job.id },
      data: { status: 'RUNNING' },
    });

    const writeLog = async (level: LogLevel, message: string) => {
      try {
        await prisma.jobLog.create({
          data: {
            executionId: execution.id,
            logLevel: level,
            message,
          },
        });
        console.log(`[Job ${job.id}] [${level}] ${message}`);
      } catch (err) {
        console.error(`[Worker] Failed to write log for job ${job.id}:`, err);
      }
    };

    await writeLog('INFO', `Job execution started by worker ${this.workerName} (attempt ${job.attemptCount}/${job.maxAttempts})`);

    try {
      // Extract task simulation config from payload
      const payload = (job.payload || {}) as any;
      const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : 1000;
      const failChance = typeof payload.failChance === 'number' ? payload.failChance : 0;
      const customError = payload.errorMessage || 'Simulated execution error';

      await writeLog('INFO', `Executing task payload: ${JSON.stringify(payload)}. Sleeping for ${durationMs}ms...`);

      // Run simulation delay
      await new Promise<void>((resolve, reject) => {
        setTimeout(() => {
          if (Math.random() < failChance) {
            reject(new Error(customError));
          } else {
            resolve();
          }
        }, durationMs);
      });

      // Complete successfully
      const endedAt = new Date();
      const durationMsMs = endedAt.getTime() - startedAt.getTime();

      await prisma.$transaction([
        prisma.jobExecution.update({
          where: { id: execution.id },
          data: {
            status: 'COMPLETED',
            durationMs: durationMsMs,
            completedAt: endedAt,
          },
        }),
        prisma.job.update({
          where: { id: job.id },
          data: {
            status: 'COMPLETED',
            lockedById: null,
            lockedAt: null,
            expiresAt: null,
          },
        }),
      ]);

      await writeLog('INFO', `Job execution completed successfully in ${durationMsMs}ms`);

    } catch (err: any) {
      // Execute error recovery and retries
      const errorMsg = err.message || 'Unknown error occurred';
      const endedAt = new Date();
      const durationMsMs = endedAt.getTime() - startedAt.getTime();

      await writeLog('ERROR', `Job execution failed with error: ${errorMsg}`);

      await prisma.jobExecution.update({
        where: { id: execution.id },
        data: {
          status: 'FAILED',
          errorMessage: errorMsg,
          durationMs: durationMsMs,
          completedAt: endedAt,
        },
      });

      await this.handleJobFailure(job, errorMsg);
    }
  }

  // Handle failure, calculate backoff delay, and route to DLQ if permanent
  private async handleJobFailure(job: Job, errorMessage: string) {
    const queue = await prisma.queue.findUnique({
      where: { id: job.queueId },
      include: { retryPolicy: true },
    });

    if (job.attemptCount >= job.maxAttempts) {
      // Permanent failure -> route to Dead Letter Queue (DLQ)
      console.log(`[Worker] Job ${job.id} exceeded max attempts (${job.attemptCount}/${job.maxAttempts}). Routing to DLQ...`);

      await prisma.$transaction([
        prisma.deadLetterQueue.create({
          data: {
            queueId: job.queueId,
            originalJobId: job.id,
            payload: job.payload || {},
            metadata: {
              ...((job.metadata as any) || {}),
              originalJobId: job.id,
              attemptCount: job.attemptCount,
              failedWorkerId: this.workerId,
            },
            errorMessage,
          },
        }),
        prisma.job.update({
          where: { id: job.id },
          data: {
            status: 'FAILED',
            lockedById: null,
            lockedAt: null,
            expiresAt: null,
          },
        }),
      ]);

      console.log(`[Worker] Job ${job.id} registered in DLQ and marked as FAILED in jobs database.`);
      return;
    }

    // Calculating delay strategy
    let delayMs = 1000;
    let strategy: RetryStrategy = 'EXPONENTIAL';
    let baseDelay = 1000;
    let maxDelay = 60000;

    if (queue?.retryPolicy) {
      strategy = queue.retryPolicy.strategy;
      baseDelay = queue.retryPolicy.baseDelayMs;
      maxDelay = queue.retryPolicy.maxDelayMs;
    }

    const attempt = job.attemptCount; // current attempt number
    if (strategy === 'FIXED') {
      delayMs = baseDelay;
    } else if (strategy === 'LINEAR') {
      delayMs = baseDelay * attempt;
    } else {
      // EXPONENTIAL
      delayMs = baseDelay * Math.pow(2, attempt - 1);
    }

    // Cap delay
    delayMs = Math.min(delayMs, maxDelay);

    const runAt = new Date(Date.now() + delayMs);

    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: 'QUEUED',
        lockedById: null,
        lockedAt: null,
        expiresAt: null,
        runAt,
      },
    });

    console.log(`[Worker] Job ${job.id} scheduled for retry in ${delayMs}ms (at ${runAt.toISOString()})`);
  }

  // Scans for active Cron Scheduled Jobs and spawns them
  private async triggerCronJobs() {
    if (this.isDraining || !this.isRunning) return;

    try {
      // Fetch active scheduled jobs whose next run time is in the past
      const readyCronJobs = await prisma.scheduledJob.findMany({
        where: {
          active: true,
          nextRunAt: {
            lte: new Date(),
          },
        },
      });

      for (const cronJob of readyCronJobs) {
        // Enqueue job and update nextRunAt atomically inside a transaction to prevent duplicate claims
        await prisma.$transaction(async (tx) => {
          // Double-check row status inside the locked write block
          const freshCron = await tx.scheduledJob.findUnique({
            where: { id: cronJob.id },
          });

          if (!freshCron || !freshCron.active || !freshCron.nextRunAt || freshCron.nextRunAt > new Date()) {
            return; // Already processed by another worker
          }

          // Calculate new nextRunAt
          const interval = parser.parseExpression(freshCron.cronExpression);
          const nextRunAt = interval.next().toDate();

          // Update ScheduledJob template
          await tx.scheduledJob.update({
            where: { id: cronJob.id },
            data: {
              lastRunAt: freshCron.nextRunAt,
              nextRunAt,
              updatedAt: new Date(),
            },
          });

          // Insert queued Job instance
          await tx.job.create({
            data: {
              queueId: freshCron.queueId,
              payload: freshCron.payload || {},
              priority: freshCron.priority,
              status: 'QUEUED',
              runAt: freshCron.nextRunAt, // Spawning job target date matches cron trigger timestamp
            },
          });

          console.log(`[Worker] Spawning instance of Cron Job "${freshCron.name}" into Queue ${freshCron.queueId}`);
        });
      }
    } catch (error) {
      console.error('[Worker] Cron trigger scheduler tick failed:', error);
    }
  }

  // Scans for abandoned/orphaned jobs whose leases expired (e.g. worker crashed)
  private async recoverOrphanedJobs() {
    try {
      const expiredJobs = await prisma.job.findMany({
        where: {
          status: { in: ['CLAIMED', 'RUNNING'] },
          expiresAt: {
            lt: new Date(),
          },
        },
      });

      for (const job of expiredJobs) {
        console.log(`[Worker Recovery] Job ${job.id} has expired lock lease. Recovering to QUEUED...`);

        // Check retry limits, increment attempt, or reset
        // Since the worker crashed mid-run, we treat it as an attempt failure
        await prisma.$transaction(async (tx) => {
          const freshJob = await tx.job.findUnique({
            where: { id: job.id },
          });

          if (!freshJob || freshJob.status === 'QUEUED' || !freshJob.expiresAt || freshJob.expiresAt > new Date()) {
            return; // Already recovered or modified
          }

          const msg = `Job lease expired (Worker associated with ID ${freshJob.lockedById} failed to write heartbeats)`;

          // Insert failure execution record for historic audit
          await tx.jobExecution.create({
            data: {
              jobId: freshJob.id,
              workerId: freshJob.lockedById,
              status: 'FAILED',
              errorMessage: msg,
              completedAt: new Date(),
            },
          });

          if (freshJob.attemptCount >= freshJob.maxAttempts) {
            // Push to DLQ
            await tx.deadLetterQueue.create({
              data: {
                queueId: freshJob.queueId,
                originalJobId: freshJob.id,
                payload: freshJob.payload || {},
                metadata: {
                  originalJobId: freshJob.id,
                  attemptCount: freshJob.attemptCount,
                  recoveryReason: 'Lease expired',
                },
                errorMessage: msg,
              },
            });

            await tx.job.update({
              where: { id: freshJob.id },
              data: {
                status: 'FAILED',
                lockedById: null,
                lockedAt: null,
                expiresAt: null,
              },
            });
            console.log(`[Worker Recovery] Job ${freshJob.id} moved to DLQ due to max attempt lease expiry.`);
          } else {
            // Release lock and reschedule immediately
            await tx.job.update({
              where: { id: freshJob.id },
              data: {
                status: 'QUEUED',
                lockedById: null,
                lockedAt: null,
                expiresAt: null,
                runAt: new Date(), // run immediately
              },
            });
            console.log(`[Worker Recovery] Job ${freshJob.id} released and enqueued back to QUEUED.`);
          }
        });
      }
    } catch (error) {
      console.error('[Worker Recovery] Failed to run orphan job recovery cycle:', error);
    }
  }

  // Gracefully drains executing jobs and terminates
  public async shutdown() {
    if (!this.isRunning) return;
    console.log(`[Worker] Graceful shutdown triggered. Status draining...`);
    this.isDraining = true;
    this.isRunning = false;

    // Clear timers
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.cronTimer) clearInterval(this.cronTimer);
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);

    // Wait for active executions to drain
    if (this.activeExecutions.size > 0) {
      console.log(`[Worker] Waiting for ${this.activeExecutions.size} running jobs to complete...`);
      await Promise.all(Array.from(this.activeExecutions));
    }

    // Set worker as INACTIVE in DB
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    try {
      await prisma.worker.update({
        where: { id: this.workerId },
        data: {
          status: 'INACTIVE',
          lastHeartbeat: new Date(),
        },
      });
      console.log('[Worker] Set status to INACTIVE in database.');
    } catch (err) {
      console.error('[Worker] Failed to update final inactive status:', err);
    }

    console.log('[Worker] Shutdown complete.');
  }
}

// Running worker as standard CLI runner
if (require.main === module) {
  const worker = new WorkerService();
  worker.start().catch((err) => {
    console.error('[Worker CLI] Failed starting worker service:', err);
    process.exit(1);
  });

  const handleSignal = () => {
    worker.shutdown().then(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);
}
