import Redis from 'ioredis';
import config from '../config/index.js';

let redisClient = null;

export function getRedis() {
  if (!redisClient) {
    // Default to localhost:6379 
    redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    
    redisClient.on('error', (err) => {
      console.warn('Redis Connection Error:', err.message);
    });
  }
  return redisClient;
}

export default { getRedis };
