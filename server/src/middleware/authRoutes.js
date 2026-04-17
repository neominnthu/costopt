/**
 * NexusBroker — Auth API Routes
 * Handles user login and session identification.
 */
import bcrypt from 'bcryptjs';
import { getUserByEmail, getUserById } from '../core/database.js';

export default async function authRoutes(app) {

  app.post('/auth/login', async (request, reply) => {
    const { email, password } = request.body || {};

    if (!email || !password) {
      return reply.code(400).send({ error: 'Email and password are required' });
    }

    const user = getUserByEmail(email);
    if (!user) {
      return reply.code(401).send({ error: 'Invalid credentials' });
    }

    const valid = bcrypt.compareSync(password, user.password_hash);
    if (!valid) {
      return reply.code(401).send({ error: 'Invalid credentials' });
    }

    // Generate JWT token
    const token = app.jwt.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
      org: user.org_id
    });

    return { 
      token, 
      user: { id: user.id, email: user.email, role: user.role, orgId: user.org_id } 
    };
  });

  app.get('/auth/me', {
    onRequest: [app.authenticate]
  }, async (request) => {
    const user = getUserById(request.user.sub);
    return { user };
  });

}

/**
 * Auth Middleware helper for other route files
 */
export async function authenticate(request, reply) {
  try {
    await request.jwtVerify();
  } catch (err) {
    reply.send(err);
  }
}
