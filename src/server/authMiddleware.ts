import type { NextFunction, Request, Response } from 'express';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { verifyAdminSessionToken } from './adminAuth.ts';

function loadServiceAccount() {
  const raw = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  if (!raw) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.');
  }

  const projectId = parsed['project_id'];
  const clientEmail = parsed['client_email'];
  const privateKey = parsed['private_key'];
  if (
    projectId !== firebaseConfig.projectId ||
    typeof clientEmail !== 'string' ||
    typeof privateKey !== 'string'
  ) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must match the configured Firebase project.');
  }

  return {
    projectId,
    clientEmail,
    privateKey: privateKey.replace(/\\n/g, '\n'),
  };
}

const serviceAccount = loadServiceAccount();
const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
      ...(serviceAccount ? { credential: cert(serviceAccount) } : {}),
    });

export const adminAuth = getAuth(adminApp);
export const adminFirestore: Firestore | null = serviceAccount
  ? getFirestore(adminApp, firebaseConfig.firestoreDatabaseId)
  : null;

export type AuthenticatedUser =
  | DecodedIdToken
  | {
      uid: string;
      email: string;
      role: 'super_admin' | 'client_viewer';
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
      role: adminPayload.role,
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
