import { Router } from 'express';
import {
  ingestJob,
  ingestBatch,
  listJobs,
  getJob,
  cancelJob,
  retryJob,
  listDlq,
  redriveDlq,
  getStats,
  listWorkers,
  deleteWorker,
  ingestJobSchema,
  ingestBatchSchema,
  listJobsSchema,
} from '../controllers/jobs.controller';
import { requireAuth } from '../middlewares/auth';
import { validate } from '../middlewares/validate';

const router = Router();

router.use(requireAuth);

// Worker Endpoints
router.get('/workers', listWorkers);
router.delete('/workers/:id', deleteWorker);

// Job Ingestion
router.post('/ingest', validate(ingestJobSchema), ingestJob);
router.post('/batch', validate(ingestBatchSchema), ingestBatch);

// Stats & Metadata
router.get('/stats', getStats);

// Job Explorer Listing & Actions
router.get('/', validate(listJobsSchema), listJobs);
router.get('/dlq', listDlq);
router.get('/:id', getJob);
router.post('/:id/cancel', cancelJob);
router.post('/:id/retry', retryJob);

// DLQ Re-driving
router.post('/dlq/:id/redrive', redriveDlq);

export default router;
