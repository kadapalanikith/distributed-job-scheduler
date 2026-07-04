import app from './app';

const PORT = process.env.PORT || 4000;

const server = app.listen(PORT, () => {
  console.log(`[Scheduler Backend] Service started running on port ${PORT}`);
});

// Process signal handlers for graceful shutdown of HTTP server
const gracefulShutdown = (signal: string) => {
  console.log(`[Scheduler Backend] Received ${signal}. Starting graceful shutdown...`);
  server.close(() => {
    console.log('[Scheduler Backend] HTTP server closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
