import { Piscina } from 'piscina';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import os from 'node:os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Initialize thread pool (worker configures itself heavily around CPU count)
export const workerPool = new Piscina({
  filename: resolve(__dirname, './tasks.js'),
  idleTimeout: 30000,
  minThreads: 2,
  maxThreads: Math.max(4, os.cpus().length - 1)
});

/**
 * Offload intensive tasks to prevent Event Loop blocking
 */
export async function executeCpuTask(taskName, payload) {
  return await workerPool.run(payload, { name: taskName });
}
