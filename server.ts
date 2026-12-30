import { startServer } from './server/index.ts';

startServer().catch((error) => {
  console.error('Failed to start SPOTLIGHT server:', error);
  process.exit(1);
});
