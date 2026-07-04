import { Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middlewares/auth';
import { ForbiddenError, NotFoundError } from '../utils/errors';

// Schemas
export const createProjectSchema = z.object({
  body: z.object({
    name: z.string().min(1, 'Project name is required'),
    description: z.string().optional(),
    organizationId: z.string().uuid('Invalid Organization ID'),
  }),
});

export const updateProjectSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
  }),
});

export const createQueueSchema = z.object({
  params: z.object({
    projectId: z.string().uuid(),
  }),
  body: z.object({
    name: z.string().min(1, 'Queue name is required'),
    maxConcurrency: z.number().int().min(1).default(5),
    status: z.enum(['ACTIVE', 'PAUSED']).default('ACTIVE'),
    retryPolicy: z
      .object({
        strategy: z.enum(['FIXED', 'LINEAR', 'EXPONENTIAL']).default('EXPONENTIAL'),
        maxRetries: z.number().int().min(0).default(3),
        baseDelayMs: z.number().int().min(100).default(1000),
        maxDelayMs: z.number().int().min(100).default(60000),
      })
      .optional(),
  }),
});

export const updateQueueSchema = z.object({
  params: z.object({
    id: z.string().uuid(),
  }),
  body: z.object({
    maxConcurrency: z.number().int().min(1).optional(),
    status: z.enum(['ACTIVE', 'PAUSED']).optional(),
    retryPolicy: z
      .object({
        strategy: z.enum(['FIXED', 'LINEAR', 'EXPONENTIAL']),
        maxRetries: z.number().int().min(0),
        baseDelayMs: z.number().int().min(100),
        maxDelayMs: z.number().int().min(100),
      })
      .optional(),
  }),
});

// Helper for verifying organization membership
const verifyOrgMember = async (userId: string, orgId: string) => {
  const member = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: orgId,
        userId,
      },
    },
  });
  if (!member) {
    throw new ForbiddenError('You do not have access to this organization');
  }
};

// Projects CRUD
export const listProjects = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { organizationId } = req.query;

    let whereClause: any = {
      organization: {
        members: {
          some: { userId },
        },
      },
    };

    if (organizationId && typeof organizationId === 'string') {
      await verifyOrgMember(userId, organizationId);
      whereClause.organizationId = organizationId;
    }

    const projects = await prisma.project.findMany({
      where: whereClause,
      include: {
        _count: {
          select: { queues: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.status(200).json(projects);
  } catch (error) {
    next(error);
  }
};

export const createProject = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { name, description, organizationId } = req.body;

    await verifyOrgMember(userId, organizationId);

    const project = await prisma.project.create({
      data: {
        name,
        description,
        organizationId,
      },
    });

    return res.status(201).json(project);
  } catch (error) {
    next(error);
  }
};

export const getProject = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const project = await prisma.project.findFirst({
      where: {
        id,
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

    return res.status(200).json(project);
  } catch (error) {
    next(error);
  }
};

export const updateProject = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;
    const { name, description } = req.body;

    const project = await prisma.project.findFirst({
      where: {
        id,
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

    const updated = await prisma.project.update({
      where: { id },
      data: { name, description },
    });

    return res.status(200).json(updated);
  } catch (error) {
    next(error);
  }
};

export const deleteProject = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const project = await prisma.project.findFirst({
      where: {
        id,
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

    await prisma.project.delete({ where: { id } });

    return res.status(200).json({ message: 'Project deleted successfully' });
  } catch (error) {
    next(error);
  }
};

// Queues CRUD
export const listQueues = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.params;

    // Verify project access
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

    const queues = await prisma.queue.findMany({
      where: { projectId },
      include: {
        retryPolicy: true,
        _count: {
          select: {
            jobs: { where: { status: 'QUEUED' } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return res.status(200).json(queues);
  } catch (error) {
    next(error);
  }
};

export const createQueue = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { projectId } = req.params;
    const { name, maxConcurrency, status, retryPolicy } = req.body;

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

    const queue = await prisma.queue.create({
      data: {
        projectId,
        name,
        maxConcurrency,
        status,
        retryPolicy: retryPolicy
          ? {
              create: retryPolicy,
            }
          : undefined,
      },
      include: {
        retryPolicy: true,
      },
    });

    return res.status(201).json(queue);
  } catch (error) {
    next(error);
  }
};

export const getQueue = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const queue = await prisma.queue.findFirst({
      where: {
        id,
        project: {
          organization: {
            members: {
              some: { userId },
            },
          },
        },
      },
      include: {
        retryPolicy: true,
      },
    });

    if (!queue) {
      throw new NotFoundError('Queue not found');
    }

    return res.status(200).json(queue);
  } catch (error) {
    next(error);
  }
};

export const updateQueue = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;
    const { maxConcurrency, status, retryPolicy } = req.body;

    const queue = await prisma.queue.findFirst({
      where: {
        id,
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
      throw new NotFoundError('Queue not found');
    }

    // Update transaction
    const updated = await prisma.$transaction(async (tx) => {
      const q = await tx.queue.update({
        where: { id },
        data: {
          maxConcurrency,
          status,
        },
        include: { retryPolicy: true },
      });

      if (retryPolicy) {
        if (q.retryPolicy) {
          await tx.retryPolicy.update({
            where: { queueId: id },
            data: retryPolicy,
          });
        } else {
          await tx.retryPolicy.create({
            data: {
              queueId: id,
              ...retryPolicy,
            },
          });
        }
      }

      return tx.queue.findUnique({
        where: { id },
        include: { retryPolicy: true },
      });
    });

    return res.status(200).json(updated);
  } catch (error) {
    next(error);
  }
};

export const deleteQueue = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const queue = await prisma.queue.findFirst({
      where: {
        id,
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
      throw new NotFoundError('Queue not found');
    }

    await prisma.queue.delete({ where: { id } });

    return res.status(200).json({ message: 'Queue deleted successfully' });
  } catch (error) {
    next(error);
  }
};
