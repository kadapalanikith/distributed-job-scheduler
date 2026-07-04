import { Response, NextFunction } from 'express';
import { z } from 'zod';
import parser from 'cron-parser';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middlewares/auth';
import { BadRequestError, NotFoundError } from '../utils/errors';

// Validation Schemas
export const ingestJobSchema = z.object({
  body: z.object({
    queueId: z.string().uuid('Invalid Queue ID'),
    payload: z.any().default({}),
    priority: z.number().int().default(0),
    delayMs: z.number().int().min(0).optional(),
    runAt: z.string().datetime().optional(),
    maxAttempts: z.number().int().min(1).default(3),
    cronExpression: z.string().optional(),
    name: z.string().optional(),
  }),
});

export const ingestBatchSchema = z.object({
  body: z.object({
    queueId: z.string().uuid('Invalid Queue ID'),
    batchId: z.string().uuid().optional(),
    jobs: z
      .array(
        z.object({
          payload: z.any().default({}),
          priority: z.number().int().default(0),
          delayMs: z.number().int().min(0).optional(),
          runAt: z.string().datetime().optional(),
          maxAttempts: z.number().int().min(1).default(3),
        })
      )
      .min(1, 'Batch must contain at least 1 job'),
  }),
});

export const listJobsSchema = z.object({
  query: z.object({
    queueId: z.string().uuid().optional(),
    status: z.enum(['QUEUED', 'CLAIMED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']).optional(),
    batchId: z.string().uuid().optional(),
    page: z.string().regex(/^\d+$/).transform(Number).default('1'),
    limit: z.string().regex(/^\d+$/).transform(Number).default('20'),
  }),
});

// Helper: check access
const verifyQueueAccess = async (userId: string, queueId: string) => {
  const queue = await prisma.queue.findFirst({
    where: {
      id: queueId,
      project: {
        organization: {
          members: {
            some: { userId },
          },
        },
      },
    },
  });
  if (!queue) {
    throw new NotFoundError('Queue not found or unauthorized');
  }
  return queue;
};

// Ingest Job
export const ingestJob = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { queueId, payload, priority, delayMs, runAt, maxAttempts, cronExpression, name } = req.body;

    await verifyQueueAccess(userId, queueId);

    // 1. Check if it is a recurring cron job
    if (cronExpression) {
      try {
        const interval = parser.parseExpression(cronExpression);
        const nextRunAt = interval.next().toDate();

        const scheduledJob = await prisma.scheduledJob.create({
          data: {
            queueId,
            name: name || `Cron-${new Date().getTime()}`,
            cronExpression,
            payload: payload || {},
            priority,
            nextRunAt,
          },
        });

        return res.status(201).json({
          message: 'Recurring scheduled job configured successfully',
          type: 'RECURRING',
          scheduledJob,
        });
      } catch (err: any) {
        throw new BadRequestError(`Invalid cron expression: ${err.message}`);
      }
    }

    // 2. Regular immediate, delayed, or scheduled job
    let runAtDate = new Date();
    if (runAt) {
      runAtDate = new Date(runAt);
    } else if (delayMs !== undefined) {
      runAtDate = new Date(Date.now() + delayMs);
    }

    const job = await prisma.job.create({
      data: {
        queueId,
        payload: payload || {},
        priority,
        runAt: runAtDate,
        maxAttempts,
        status: 'QUEUED',
      },
    });

    return res.status(201).json({
      message: 'Job enqueued successfully',
      type: delayMs || runAt ? 'DELAYED_OR_SCHEDULED' : 'IMMEDIATE',
      job,
    });
  } catch (error) {
    next(error);
  }
};

// Batch Job Ingestion
export const ingestBatch = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { queueId, batchId, jobs } = req.body;

    await verifyQueueAccess(userId, queueId);

    const targetBatchId = batchId || crypto.randomUUID();

    const createdJobs = await prisma.$transaction(
      jobs.map((j: any) => {
        let runAtDate = new Date();
        if (j.runAt) {
          runAtDate = new Date(j.runAt);
        } else if (j.delayMs !== undefined) {
          runAtDate = new Date(Date.now() + j.delayMs);
        }

        return prisma.job.create({
          data: {
            queueId,
            payload: j.payload || {},
            priority: j.priority || 0,
            runAt: runAtDate,
            maxAttempts: j.maxAttempts || 3,
            batchId: targetBatchId,
            status: 'QUEUED',
          },
        });
      })
    );

    return res.status(201).json({
      message: `Batch enqueued successfully with ${createdJobs.length} jobs`,
      batchId: targetBatchId,
      jobs: createdJobs,
    });
  } catch (error) {
    next(error);
  }
};

// List Jobs (Job Explorer)
export const listJobs = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { queueId, status, batchId, page, limit } = req.query as any;

    const skip = (page - 1) * limit;

    let whereClause: any = {
      queue: {
        project: {
          organization: {
            members: {
              some: { userId },
            },
          },
        },
      },
    };

    if (queueId) whereClause.queueId = queueId;
    if (status) whereClause.status = status;
    if (batchId) whereClause.batchId = batchId;

    const [total, items] = await prisma.$transaction([
      prisma.job.count({ where: whereClause }),
      prisma.job.findMany({
        where: whereClause,
        include: {
          queue: {
            select: {
              name: true,
              project: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return res.status(200).json({
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      items,
    });
  } catch (error) {
    next(error);
  }
};

// Get Job Details
export const getJob = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const job = await prisma.job.findFirst({
      where: {
        id,
        queue: {
          project: {
            organization: {
              members: {
                some: { userId },
              },
            },
          },
        },
      },
      include: {
        queue: {
          include: {
            retryPolicy: true,
          },
        },
        executions: {
          include: {
            logs: { orderBy: { timestamp: 'asc' } },
          },
          orderBy: { startedAt: 'desc' },
        },
      },
    });

    if (!job) {
      throw new NotFoundError('Job not found');
    }

    return res.status(200).json(job);
  } catch (error) {
    next(error);
  }
};

// Cancel Job
export const cancelJob = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const job = await prisma.job.findFirst({
      where: {
        id,
        queue: {
          project: {
            organization: {
              members: {
                some: { userId },
              },
            },
          },
        },
      },
    });

    if (!job) {
      throw new NotFoundError('Job not found');
    }

    if (job.status !== 'QUEUED' && job.status !== 'CLAIMED') {
      throw new BadRequestError(`Cannot cancel job in ${job.status} status`);
    }

    const cancelled = await prisma.job.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        lockedById: null,
        lockedAt: null,
        expiresAt: null,
      },
    });

    return res.status(200).json({
      message: 'Job cancelled successfully',
      job: cancelled,
    });
  } catch (error) {
    next(error);
  }
};

// Retry Job (Manual Retry)
export const retryJob = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const job = await prisma.job.findFirst({
      where: {
        id,
        queue: {
          project: {
            organization: {
              members: {
                some: { userId },
              },
            },
          },
        },
      },
    });

    if (!job) {
      throw new NotFoundError('Job not found');
    }

    if (job.status !== 'FAILED' && job.status !== 'CANCELLED') {
      throw new BadRequestError(`Can only retry failed or cancelled jobs, current status: ${job.status}`);
    }

    const retriedJob = await prisma.job.update({
      where: { id },
      data: {
        status: 'QUEUED',
        attemptCount: 0,
        runAt: new Date(),
        lockedById: null,
        lockedAt: null,
        expiresAt: null,
      },
    });

    return res.status(200).json({
      message: 'Job reset to QUEUED state for execution',
      job: retriedJob,
    });
  } catch (error) {
    next(error);
  }
};

// List DLQ (Dead Letter Queue) Entries
export const listDlq = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { queueId, page = 1, limit = 20 } = req.query as any;

    const skip = (Number(page) - 1) * Number(limit);

    let whereClause: any = {
      queue: {
        project: {
          organization: {
            members: {
              some: { userId },
            },
          },
        },
      },
    };

    if (queueId) {
      whereClause.queueId = queueId;
    }

    const [total, items] = await prisma.$transaction([
      prisma.deadLetterQueue.count({ where: whereClause }),
      prisma.deadLetterQueue.findMany({
        where: whereClause,
        include: {
          queue: {
            select: { name: true, project: { select: { name: true } } },
          },
        },
        orderBy: { failedAt: 'desc' },
        skip,
        take: Number(limit),
      }),
    ]);

    return res.status(200).json({
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
      items,
    });
  } catch (error) {
    next(error);
  }
};

// Re-drive DLQ Entry (Restore to original Queue)
export const redriveDlq = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const dlqEntry = await prisma.deadLetterQueue.findFirst({
      where: {
        id,
        queue: {
          project: {
            organization: {
              members: {
                some: { userId },
              },
            },
          },
        },
      },
    });

    if (!dlqEntry) {
      throw new NotFoundError('DLQ entry not found');
    }

    // Restore to jobs table
    const restoredJob = await prisma.$transaction(async (tx) => {
      // Re-create the job
      const job = await tx.job.create({
        data: {
          queueId: dlqEntry.queueId,
          payload: dlqEntry.payload || {},
          metadata: dlqEntry.metadata || {},
          status: 'QUEUED',
          runAt: new Date(),
          maxAttempts: 3,
        },
      });

      // Remove from DLQ
      await tx.deadLetterQueue.delete({
        where: { id },
      });

      return job;
    });

    return res.status(200).json({
      message: 'Job re-driven successfully from Dead Letter Queue',
      job: restoredJob,
    });
  } catch (error) {
    next(error);
  }
};

// Get Dashboard Statistics
export const getStats = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.query;

    if (!projectId || typeof projectId !== 'string') {
      throw new BadRequestError('projectId query parameter is required');
    }

    // Verify access to project
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        organization: {
          members: {
            some: { userId },
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundError('Project not found');
    }

    // 1. Get queue-level summary
    const queues = await prisma.queue.findMany({
      where: { projectId },
      select: {
        id: true,
        name: true,
        status: true,
      },
    });

    const queueIds = queues.map((q) => q.id);

    // 2. Count jobs by status in these queues
    const jobStatusCounts = await prisma.job.groupBy({
      by: ['status'],
      where: {
        queueId: { in: queueIds },
      },
      _count: true,
    });

    // 3. Count dead lettered jobs
    const dlqCount = await prisma.deadLetterQueue.count({
      where: {
        queueId: { in: queueIds },
      },
    });

    // 4. Count active workers
    // Workers heartbeat within past 30 seconds are considered active
    const activeWorkersCount = await prisma.worker.count({
      where: {
        status: 'ACTIVE',
        lastHeartbeat: {
          gte: new Date(Date.now() - 30 * 1000),
        },
      },
    });

    // 5. Total executions count (success vs failed) in past 24h
    const past24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const executionStats = await prisma.jobExecution.groupBy({
      by: ['status'],
      where: {
        job: { queueId: { in: queueIds } },
        startedAt: { gte: past24h },
      },
      _count: true,
    });

    // Build format
    const statsMap: Record<string, number> = {
      QUEUED: 0,
      CLAIMED: 0,
      RUNNING: 0,
      COMPLETED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };

    jobStatusCounts.forEach((group) => {
      statsMap[group.status] = group._count;
    });

    const executionStatsMap: Record<string, number> = {
      COMPLETED: 0,
      FAILED: 0,
      RUNNING: 0,
    };

    executionStats.forEach((group) => {
      executionStatsMap[group.status] = group._count;
    });

    return res.status(200).json({
      queuesCount: queues.length,
      activeWorkers: activeWorkersCount,
      dlqCount,
      jobStates: statsMap,
      past24hExecutions: executionStatsMap,
    });
  } catch (error) {
    next(error);
  }
};

// List all workers
export const listWorkers = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const workers = await prisma.worker.findMany({
      orderBy: { lastHeartbeat: 'desc' },
      include: {
        _count: {
          select: {
            jobs: { where: { status: { in: ['CLAIMED', 'RUNNING'] } } },
          },
        },
      },
    });
    return res.status(200).json(workers);
  } catch (error) {
    next(error);
  }
};

// Delete/Unregister Worker
export const deleteWorker = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { id } = req.params;
    await prisma.worker.delete({ where: { id } });
    return res.status(200).json({ message: 'Worker unregistered successfully' });
  } catch (error) {
    next(error);
  }
};
