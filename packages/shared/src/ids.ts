import { z } from 'zod';

/**
 * An id in Cor925's Firebase project: a Firebase Auth uid (users), a Firestore document id
 * (challenges) or a team key like `t1`. Not UUIDs: those came from the old SparkyFitness server.
 */
export const idSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Not a valid id');
