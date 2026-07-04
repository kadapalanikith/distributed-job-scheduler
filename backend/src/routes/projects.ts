import { Router } from 'express';
import {
  listProjects,
  createProject,
  getProject,
  updateProject,
  deleteProject,
  listQueues,
  createQueue,
  getQueue,
  updateQueue,
  deleteQueue,
  createProjectSchema,
  updateProjectSchema,
  createQueueSchema,
  updateQueueSchema,
} from '../controllers/projects.controller';
import { requireAuth } from '../middlewares/auth';
import { validate } from '../middlewares/validate';

const router = Router();

router.use(requireAuth);

// Project Endpoints
router.get('/', listProjects);
router.post('/', validate(createProjectSchema), createProject);
router.get('/:id', getProject);
router.put('/:id', validate(updateProjectSchema), updateProject);
router.delete('/:id', deleteProject);

// Queues relative to Project
router.get('/:projectId/queues', listQueues);
router.post('/:projectId/queues', validate(createQueueSchema), createQueue);

// Queues direct management
router.get('/queues/:id', getQueue);
router.put('/queues/:id', validate(updateQueueSchema), updateQueue);
router.delete('/queues/:id', deleteQueue);

export default router;
