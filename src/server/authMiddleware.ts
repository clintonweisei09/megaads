import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { verifyAdminSessionToken } from './adminAuth.ts';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);

export type AuthenticatedUser =
  | DecodedIdToken
  | {
      uid: string;
      email: string;
      role: 'super_admin';
      username: string;
    };

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  if (token.startsWith('sa1.')) {
    const adminPayload = verifyAdminSessionToken(token);
    if (!adminPayload) {
      res.status(401).json({ error: 'Invalid or expired Super Admin session.' });
      return;
    }
    req.user = {
      uid: adminPayload.sub,
      email: `${adminPayload.username.toLowerCase()}@local.admin`,
      role: 'super_admin',
      username: adminPayload.username,
    };
    next();
    return;
  }

  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
}
