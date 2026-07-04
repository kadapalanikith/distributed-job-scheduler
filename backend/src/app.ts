import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRouter from './routes/auth';
import projectsRouter from './routes/projects';
import jobsRouter from './routes/jobs';
import { errorHandler } from './utils/errors';

// Load environment variables
dotenv.config();

const app = express();

// Standard middlewares
app.use(cors());
app.use(express.json());

// Request logging middleware
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK', timestamp: new Date() });
});

// Mount Routes
app.use('/api/auth', authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/jobs', jobsRouter);

// Catch 404
app.use((req, res, next) => {
  res.status(404).json({ error: `Path ${req.originalUrl} not found` });
});

// Centralized error handler
app.use(errorHandler);

export default app;
