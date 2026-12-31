import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  type AdminPermission,
  type AdminProfile,
  type AdminRole,
  type OrderStatus,
  type ProductStatus,
  type UserRecord,
} from './src/shared/types';
import {
  buildUpiUri,
  evaluateCouponForProduct,
  extractPublicSettings,
  getEffectivePriceInr,
  hasAdminPermission,
  isUpiPaymentConfigured,
  isValidUpiId,
  isValidUtr,
  normalizeCouponCode,
  slugify,
} from './src/shared/pricing';
import {
  appendAuditLog,
  bootstrapEnvMasterAdminIfConfigured,
  ensureDirectories,
  PAYMENT_PROOFS_DIR,
  PRIVATE_PDF_DIR,
  PUBLIC_MEDIA_DIR,
  readDb,
  resolveSafeChildPath,
  toPublicAdminProfile,
  toPublicProduct,
  toPublicUser,
  withTransaction,
} from './server/db';
import { createId, generateOpaqueToken, hashPassword, sha256Hex, verifyPassword } from './server/crypto';
import { isValidImageMagicBytes, isValidPdfMagicBytes } from './server/pdfGenerator';
import { rateLimiter } from './server/rateLimiter';
import { dispatchTransactionalEmail, isSmtpConfigured } from './server/mailAdapter';

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE_NAME = 'kb_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const IS_PROD = process.env.NODE_ENV === 'production';

interface AuthenticatedContext {
  user: UserRecord;
  adminProfile: AdminProfile | null;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      authCtx?: AuthenticatedContext | null;
    }
  }
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

const COOKIE_SAMESITE: 'lax' | 'none' =
  process.env.COOKIE_SAMESITE === 'none'
    ? 'none'
    : process.env.COOKIE_SAMESITE === 'lax'
      ? 'lax'
      : IS_PROD
        ? 'lax'
        : 'none';

function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: COOKIE_SAMESITE === 'none' ? true : IS_PROD,
    sameSite: COOKIE_SAMESITE,
    ...(COOKIE_SAMESITE === 'none' ? { partitioned: true } : {}),
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: COOKIE_SAMESITE === 'none' ? true : IS_PROD,
    sameSite: COOKIE_SAMESITE,
    ...(COOKIE_SAMESITE === 'none' ? { partitioned: true } : {}),
    path: '/',
  });
}

function verifyCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith !== 'KarnBrothers') {
      res.status(403).json({ error: 'Invalid request origin header.' });
      return;
    }
  }
  next();
}

function attachSession(req: Request, _res: Response, next: NextFunction): void {
  req.authCtx = null;
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : null;
  const rawToken = typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : bearerToken;

  if (!rawToken) {
    next();
    return;
  }

  const db = readDb();
  const tokenHash = sha256Hex(rawToken);
  const nowMs = Date.now();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session || Date.parse(session.expiresAt) <= nowMs) {
    next();
    return;
  }

  const user = db.users.find((u) => u.id === session.userId);
  if (!user || user.status !== 'ACTIVE') {
    next();
    return;
  }

  const adminProfile = db.adminProfiles.find((a) => a.userId === user.id) || null;
  if (adminProfile && !adminProfile.active) {
    // Deactivated admin loses admin privileges immediately (and cannot use admin APIs)
  }

  session.lastSeenAt = new Date().toISOString();
  req.authCtx = { user, adminProfile, sessionId: session.id };
  next();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.authCtx) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  next();
}

function requireAdmin(permission?: AdminPermission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authCtx) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    const { adminProfile } = req.authCtx;
    if (!adminProfile || !adminProfile.active) {
      res.status(403).json({ error: 'Admin access denied.' });
      return;
    }
    if (permission && !hasAdminPermission(adminProfile, permission)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
}

function checkRateLimit(
  req: Request,
  res: Response,
  scope: string,
  maxRequests: number,
  windowMs: number,
  extraKey = ''
): boolean {
  const key = `${scope}:${getClientIp(req)}:${extraKey}`;
  const status = rateLimiter.check(key, maxRequests, windowMs);
  if (!status.allowed) {
    res.setHeader('Retry-After', String(status.retryAfterSec));
    res.status(429).json({
      error: `Too many requests. Please wait ${status.retryAfterSec} seconds and try again.`,
    });
    return false;
  }
  return true;
}

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max PDF
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max image
});

function validateAndSaveImage(
  file: Express.Multer.File,
  targetDir: string,
  prefix: string
): { filename: string; ext: string } | { error: string } {
  const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
  const allowedMimes = new Set([
    'image/png',
    'image/x-png',
    'image/jpeg',
    'image/jpg',
    'image/pjpeg',
    'image/webp',
    'application/octet-stream',
    '',
  ]);
  const rawExt = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  // Infer extension from MIME if originalname lacks an extension
  let ext = rawExt;
  if (!ext && (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/pjpeg')) ext = '.jpg';
  if (!ext && (mime === 'image/png' || mime === 'image/x-png')) ext = '.png';
  if (!ext && mime === 'image/webp') ext = '.webp';

  if (!allowedExts.has(ext) || !allowedMimes.has(mime)) {
    return { error: 'Only PNG, JPG, JPEG, and WebP images are allowed.' };
  }
  if (!isValidImageMagicBytes(file.buffer, ext)) {
    return { error: 'Uploaded file does not match a valid PNG, JPG, or WebP image.' };
  }
  const filename = `${prefix}-${Date.now()}-${generateOpaqueToken(6).replace(/[^a-zA-Z0-9]/g, '')}${ext}`;
  const safePath = resolveSafeChildPath(targetDir, filename);
  if (!safePath) {
    return { error: 'Invalid upload file path.' };
  }
  fs.writeFileSync(safePath, file.buffer);
  return { filename, ext };
}

function validateAndSavePdf(
  file: Express.Multer.File
): { filename: string; sizeBytes: number; originalName: string } | { error: string } {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();
  if (ext !== '.pdf' || (mime !== 'application/pdf' && mime !== 'application/octet-stream')) {
    return { error: 'Only valid PDF (.pdf) files are allowed.' };
  }
  if (!isValidPdfMagicBytes(file.buffer)) {
    return { error: 'Uploaded file failed PDF header validation.' };
  }
  const filename = `ebook-${Date.now()}-${generateOpaqueToken(8).replace(/[^a-zA-Z0-9]/g, '')}.pdf`;
  const safePath = resolveSafeChildPath(PRIVATE_PDF_DIR, filename);
  if (!safePath) {
    return { error: 'Invalid PDF storage path.' };
  }
  fs.writeFileSync(safePath, file.buffer);
  const safeOriginal = path.basename(file.originalname || 'ebook.pdf').slice(0, 140);
  return { filename, sizeBytes: file.buffer.length, originalName: safeOriginal };
}

const signupSchema = z
  .object({
    email: z.string().trim().email('Please enter a valid email address.').max(254),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password.').max(128),
    displayName: z.string().trim().max(120).optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(254),
  password: z.string().min(1, 'Please enter your password.').max(128),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(254),
});

const resetSchema = z
  .object({
    token: z.string().trim().min(10).max(200),
    password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
    confirmPassword: z.string().min(1).max(128),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required.').max(120),
});

const claimMasterAdminSchema = z
  .object({
    email: z.string().trim().email().max(254),
    displayName: z.string().trim().min(2).max(120),
    password: z.string().min(8, 'Use at least 8 characters for the Master Admin password.').max(128),
    confirmPassword: z.string().min(1).max(128),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

const couponPreviewSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  couponCode: z.string().trim().min(1).max(40),
});

const createOrderSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  couponCode: z.string().trim().max(40).optional().nullable(),
});

const createProductSchema = z.object({
  title: z.string().trim().min(2).max(160),
  subtitle: z.string().trim().max(200).optional().default(''),
  classId: z.string().trim().min(1).max(128),
  subjectId: z.string().trim().max(128).optional().nullable(),
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().min(5).max(4000),
  highlights: z.array(z.string().trim().min(1).max(200)).max(12).optional().default([]),
  pageCount: z.number().int().positive().max(5000).optional().nullable(),
  language: z.string().trim().min(1).max(40).optional().default('English'),
  priceInr: z.number().min(0).max(100000),
  salePriceInr: z.number().min(0).max(100000).optional().nullable(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional().default('DRAFT'),
  coverImageUrl: z.string().trim().max(500).optional().default(''),
});

const updateProductSchema = createProductSchema.partial();

const classSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional().default(''),
  enabled: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(999).optional().default(10),
});

const subjectSchema = z.object({
  name: z.string().trim().min(2).max(80),
  classId: z.string().trim().min(1).max(128),
  enabled: z.boolean().optional().default(true),
});

const couponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  description: z.string().trim().max(240).optional().default(''),
  discountType: z.enum(['PERCENT', 'FIXED']),
  discountValue: z.number().positive().max(100000),
  scope: z.enum(['ALL', 'CLASSES', 'PRODUCTS']).default('ALL'),
  eligibleClassIds: z.array(z.string().trim().max(128)).max(50).optional().default([]),
  eligibleProductIds: z.array(z.string().trim().max(128)).max(200).optional().default([]),
  minCartAmountInr: z.number().min(0).max(100000).optional().nullable(),
  maxDiscountInr: z.number().min(0).max(100000).optional().nullable(),
  startAt: z.string().optional().nullable(),
  expiresAt: z.string().optional().nullable(),
  totalUsageLimit: z.number().int().min(1).max(1000000).optional().nullable(),
  perCustomerUsageLimit: z.number().int().min(1).max(1000).optional().nullable(),
  active: z.boolean().optional().default(true),
});

const inviteAdminSchema = z.object({
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
  role: z.enum(['MASTER_ADMIN', 'ORDER_ADMIN', 'PRODUCT_ADMIN', 'SUPPORT_ADMIN', 'CUSTOM_ADMIN']),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [AdminPermission, ...AdminPermission[]])).optional(),
});

const updateAdminSchema = z.object({
  role: z.enum(['MASTER_ADMIN', 'ORDER_ADMIN', 'PRODUCT_ADMIN', 'SUPPORT_ADMIN', 'CUSTOM_ADMIN']).optional(),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [AdminPermission, ...AdminPermission[]])).optional(),
  active: z.boolean().optional(),
  displayName: z.string().trim().min(2).max(120).optional(),
});

const upiSettingsSchema = z.object({
  upiId: z
    .string()
    .trim()
    .max(120)
    .refine((val) => val === '' || isValidUpiId(val), 'Please enter a valid UPI ID (e.g., name@bank).'),
  payeeName: z.string().trim().max(120),
  upiNotePrefix: z.string().trim().min(1).max(30).optional().default('KBORDER'),
  upiDeepLinkEnabled: z.boolean().optional().default(true),
});

const websiteSettingsSchema = z.object({
  storeName: z.string().trim().min(2).max(120),
  publisherName: z.string().trim().min(2).max(160),
  tagline: z.string().trim().max(240),
  supportEmail: z.string().trim().email().max(254),
  supportPhone: z.string().trim().max(40).optional().default(''),
  supportHours: z.string().trim().max(120).optional().default(''),
  announcementBanner: z.string().trim().max(300).optional().default(''),
  requireEmailVerification: z.boolean().optional().default(false),
  allowCouponStacking: z.boolean().optional().default(false),
  termsContent: z.string().max(15000).optional().default(''),
  privacyContent: z.string().max(15000).optional().default(''),
  refundContent: z.string().max(15000).optional().default(''),
});

const paymentDecisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().trim().max(500).optional().default(''),
});

const orderSupportSchema = z.object({
  supportStatus: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED']),
  supportNote: z.string().trim().max(600).optional().default(''),
});

function createSessionInDb(db: ReturnType<typeof readDb>, userId: string, req: Request): string {
  const token = generateOpaqueToken(32);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  db.sessions.push({
    id: createId('ses'),
    tokenHash: sha256Hex(token),
    userId,
    createdAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    lastSeenAt: now.toISOString(),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
    ip: getClientIp(req),
  });
  // Prune expired sessions
  const nowMs = now.getTime();
  db.sessions = db.sessions.filter((s) => Date.parse(s.expiresAt) > nowMs);
  return token;
}

function sendFileSafe(res: Response, safePath: string): void {
  res.sendFile(safePath, (err) => {
    if (!err) return;
    if (!res.headersSent) {
      res.status(404).json({ error: 'File not found.' });
    }
  });
}

function wrapRouterAsync(app: express.Express): void {
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const orig = app[method].bind(app);
    (app as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      if (method === 'get' && args.length === 1) {
        return orig(args[0] as string);
      }
      const wrapped = args.map((arg) => {
        if (typeof arg !== 'function' || arg.length === 4) return arg;
        const fn = arg as express.RequestHandler;
        return function wrappedHandler(req: Request, res: Response, next: NextFunction) {
          try {
            const out = fn(req, res, next) as unknown;
            if (out && typeof (out as Promise<unknown>).catch === 'function') {
              (out as Promise<unknown>).catch(next);
            }
          } catch (err) {
            next(err);
          }
        };
      });
      return (orig as (...a: unknown[]) => unknown)(...wrapped);
    };
  }
}

async function startServer() {
  ensureDirectories();
  await bootstrapEnvMasterAdminIfConfigured();

  const app = express();
  wrapRouterAsync(app);
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false, // Required for AI Studio preview proxy
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // Allow proxied media/assets
      frameguard: false, // Required for AI Studio preview iframe
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', verifyCsrfHeader);
  app.use('/api', attachSession);

  // Safe public media route (covers & uploaded UPI QR images ONLY — NEVER private PDFs)
  app.get('/media/:filename', (req, res) => {
    const filename = String(req.params.filename || '');
    const safePath = resolveSafeChildPath(PUBLIC_MEDIA_DIR, filename);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).send('Not found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    const mimeByExt: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
    };
    if (mimeByExt[ext]) {
      res.setHeader('Content-Type', mimeByExt[ext]);
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    sendFileSafe(res, safePath);
  });

  // Public health & minimal site metadata (no protected catalog/products leaked!)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', mailProviderConfigured: isSmtpConfigured() });
  });

  app.get('/api/public/info', (_req, res) => {
    const db = readDb();
    const s = db.settings;
    res.json({
      storeName: s.storeName,
      publisherName: s.publisherName,
      tagline: s.tagline,
      supportEmail: s.supportEmail,
      supportPhone: s.supportPhone,
      supportHours: s.supportHours,
      announcementBanner: s.announcementBanner,
      requireEmailVerification: s.requireEmailVerification,
      termsContent: s.termsContent,
      privacyContent: s.privacyContent,
      refundContent: s.refundContent,
      masterAdminSetupRequired: !db.adminProfiles.some((a) => a.role === 'MASTER_ADMIN' && a.active),
      paymentConfigured: isUpiPaymentConfigured(s),
      smtpConfigured: isSmtpConfigured(),
    });
  });

  // ===================== AUTH ROUTES =====================
  app.get('/api/auth/me', (req, res) => {
    if (!req.authCtx) {
      res.json({ authenticated: false, user: null });
      return;
    }
    res.json({
      authenticated: true,
      user: toPublicUser(req.authCtx.user, req.authCtx.adminProfile),
    });
  });

  app.post('/api/auth/signup', async (req, res) => {
    if (!checkRateLimit(req, res, 'signup', 10, 60_000)) return;
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const displayName = parsed.data.displayName?.trim() || email.split('@')[0];

    try {
      const result = await withTransaction(async (db) => {
        const existing = db.users.find((u) => u.email === email);
        if (existing) {
          return { conflict: true as const };
        }
        const nowIso = new Date().toISOString();
        const passwordHash = await hashPassword(parsed.data.password);
        const user: UserRecord = {
          id: createId('usr'),
          email,
          displayName,
          passwordHash,
          emailVerified: !db.settings.requireEmailVerification,
          status: 'ACTIVE',
          isAdmin: false,
          createdAt: nowIso,
          updatedAt: nowIso,
          lastLoginAt: nowIso,
        };
        db.users.push(user);

        let verifyTokenPlain: string | null = null;
        if (db.settings.requireEmailVerification) {
          verifyTokenPlain = generateOpaqueToken(24);
          db.tokens.push({
            id: createId('tok'),
            tokenHash: sha256Hex(verifyTokenPlain),
            userId: user.id,
            purpose: 'EMAIL_VERIFY',
            expiresAt: new Date(Date.now() + VERIFY_TTL_MS).toISOString(),
            usedAt: null,
            createdAt: nowIso,
          });
        }

        const sessionToken = createSessionInDb(db, user.id, req);
        appendAuditLog(db, {
          action: 'CUSTOMER_SIGNUP',
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: 'CUSTOMER',
          targetType: 'USER',
          targetId: user.id,
          summary: 'New customer account registered.',
        });
        return { conflict: false as const, user, sessionToken, verifyTokenPlain };
      });

      if (result.conflict) {
        // Generic anti-enumeration message
        res.status(400).json({ error: 'Unable to complete registration with that email address. Please sign in or reset your password.' });
        return;
      }

      setSessionCookie(res, result.sessionToken);
      let emailNotice: string | null = null;
      if (result.verifyTokenPlain) {
        const mail = await dispatchTransactionalEmail({
          to: result.user.email,
          subject: 'Verify your KARN BROTHERS account',
          previewText: 'Verify your email address.',
        });
        emailNotice = mail.note;
      }

      res.status(201).json({
        user: toPublicUser(result.user, null),
        emailVerificationRequired: readDb().settings.requireEmailVerification,
        emailNotice,
        previewVerificationToken: !isSmtpConfigured() ? result.verifyTokenPlain : null,
      });
    } catch {
      res.status(500).json({ error: 'Could not create account. Please try again.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!checkRateLimit(req, res, 'login', 12, 60_000, emailRaw)) return;

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email or password.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const dbSnapshot = readDb();
    const userCandidate = dbSnapshot.users.find((u) => u.email === email);
    const valid = userCandidate ? await verifyPassword(parsed.data.password, userCandidate.passwordHash) : false;

    if (!userCandidate || !valid) {
      await withTransaction((db) => {
        appendAuditLog(db, {
          action: 'LOGIN_FAILED',
          actorUserId: userCandidate?.id || null,
          actorEmail: email,
          actorRole: 'UNKNOWN',
          targetType: 'AUTH',
          targetId: null,
          summary: 'Failed sign-in attempt.',
        });
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userCandidate.status !== 'ACTIVE') {
      res.status(403).json({ error: 'This account has been suspended. Please contact support.' });
      return;
    }

    const loginResult = await withTransaction((db) => {
      const user = db.users.find((u) => u.id === userCandidate.id);
      if (!user) return null;
      user.lastLoginAt = new Date().toISOString();
      const adminProfile = db.adminProfiles.find((a) => a.userId === user.id) || null;
      const sessionToken = createSessionInDb(db, user.id, req);
      appendAuditLog(db, {
        action: adminProfile ? 'ADMIN_LOGIN' : 'CUSTOMER_LOGIN',
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: adminProfile?.role || 'CUSTOMER',
        targetType: 'AUTH',
        targetId: user.id,
        summary: 'User signed in successfully.',
      });
      return { user, adminProfile, sessionToken };
    });

    if (!loginResult) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    setSessionCookie(res, loginResult.sessionToken);
    res.json({ user: toPublicUser(loginResult.user, loginResult.adminProfile) });
  });

  app.post('/api/auth/logout', async (req, res) => {
    if (req.authCtx) {
      const sessionId = req.authCtx.sessionId;
      await withTransaction((db) => {
        db.sessions = db.sessions.filter((s) => s.id !== sessionId);
      });
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    if (!checkRateLimit(req, res, 'forgot', 6, 60_000)) return;
    const parsed = forgotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const resData = await withTransaction((db) => {
      const user = db.users.find((u) => u.email === email);
      if (!user) return { found: false as const, tokenPlain: null };

      const tokenPlain = generateOpaqueToken(24);
      const nowIso = new Date().toISOString();
      db.tokens.push({
        id: createId('tok'),
        tokenHash: sha256Hex(tokenPlain),
        userId: user.id,
        purpose: 'PASSWORD_RESET',
        expiresAt: new Date(Date.now() + RESET_TTL_MS).toISOString(),
        usedAt: null,
        createdAt: nowIso,
      });
      appendAuditLog(db, {
        action: 'PASSWORD_RESET_REQUESTED',
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.isAdmin ? 'ADMIN' : 'CUSTOMER',
        targetType: 'AUTH',
        targetId: user.id,
        summary: 'Password reset token generated.',
      });
      return { found: true as const, tokenPlain };
    });

    const mail = await dispatchTransactionalEmail({
      to: email,
      subject: 'Reset your KARN BROTHERS password',
      previewText: 'Use the link to choose a new password.',
    });

    // Generic message prevents account enumeration
    res.json({
      message:
        'If an account exists for that email address, a password reset link has been prepared.',
      smtpConfigured: isSmtpConfigured(),
      providerNote: mail.note,
      previewResetToken: !isSmtpConfigured() && resData.found ? resData.tokenPlain : null,
    });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    if (!checkRateLimit(req, res, 'reset', 10, 60_000)) return;
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
      return;
    }

    const tokenHash = sha256Hex(parsed.data.token);
    const result = await withTransaction(async (db) => {
      const nowMs = Date.now();
      const rec = db.tokens.find(
        (t) =>
          t.tokenHash === tokenHash &&
          t.purpose === 'PASSWORD_RESET' &&
          !t.usedAt &&
          Date.parse(t.expiresAt) > nowMs
      );
      if (!rec) return { ok: false as const };

      const user = db.users.find((u) => u.id === rec.userId);
      if (!user) return { ok: false as const };

      user.passwordHash = await hashPassword(parsed.data.password);
      user.updatedAt = new Date().toISOString();
      rec.usedAt = new Date().toISOString();
      // Revoke existing sessions on password reset
      db.sessions = db.sessions.filter((s) => s.userId !== user.id);

      appendAuditLog(db, {
        action: 'PASSWORD_RESET_COMPLETED',
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.isAdmin ? 'ADMIN' : 'CUSTOMER',
        targetType: 'AUTH',
        targetId: user.id,
        summary: 'Password was reset and previous sessions revoked.',
      });
      return { ok: true as const };
    });

    if (!result.ok) {
      res.status(400).json({ error: 'This reset token is invalid or has expired.' });
      return;
    }
    res.json({ message: 'Your password has been updated. Please sign in with your new password.' });
  });

  app.post('/api/auth/verify-email', async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) {
      res.status(400).json({ error: 'Verification token is required.' });
      return;
    }
    const tokenHash = sha256Hex(token);
    const result = await withTransaction((db) => {
      const rec = db.tokens.find(
        (t) =>
          t.tokenHash === tokenHash &&
          t.purpose === 'EMAIL_VERIFY' &&
          !t.usedAt &&
          Date.parse(t.expiresAt) > Date.now()
      );
      if (!rec) return { ok: false as const };
      const user = db.users.find((u) => u.id === rec.userId);
      if (!user) return { ok: false as const };
      user.emailVerified = true;
      user.updatedAt = new Date().toISOString();
      rec.usedAt = new Date().toISOString();
      return { ok: true as const };
    });

    if (!result.ok) {
      res.status(400).json({ error: 'Invalid or expired verification link.' });
      return;
    }
    res.json({ message: 'Your email address has been verified.' });
  });

  app.post('/api/auth/request-verification', requireAuth, async (req, res) => {
    const userId = req.authCtx!.user.id;
    const tokenPlain = await withTransaction((db) => {
      const tok = generateOpaqueToken(24);
      db.tokens.push({
        id: createId('tok'),
        tokenHash: sha256Hex(tok),
        userId,
        purpose: 'EMAIL_VERIFY',
        expiresAt: new Date(Date.now() + VERIFY_TTL_MS).toISOString(),
        usedAt: null,
        createdAt: new Date().toISOString(),
      });
      return tok;
    });
    const mail = await dispatchTransactionalEmail({
      to: req.authCtx!.user.email,
      subject: 'Verify your KARN BROTHERS account',
      previewText: 'Email verification link.',
    });
    res.json({
      message: 'Verification token generated.',
      providerNote: mail.note,
      previewVerificationToken: !isSmtpConfigured() ? tokenPlain : null,
    });
  });

  app.patch('/api/profile', requireAuth, async (req, res) => {
    const parsed = profileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile data.' });
      return;
    }
    const updated = await withTransaction((db) => {
      const user = db.users.find((u) => u.id === req.authCtx!.user.id);
      if (!user) return null;
      user.displayName = parsed.data.displayName;
      user.updatedAt = new Date().toISOString();
      const adminProfile = db.adminProfiles.find((a) => a.userId === user.id) || null;
      return toPublicUser(user, adminProfile);
    });
    if (!updated) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user: updated });
  });

  // One-time secure first Master Admin bootstrap (locks permanently once a Master Admin exists)
  app.post('/api/admin/bootstrap-claim', async (req, res) => {
    if (!checkRateLimit(req, res, 'bootstrap', 6, 60_000)) return;
    const parsed = claimMasterAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup fields.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const outcome = await withTransaction(async (db) => {
      const alreadyExists = db.adminProfiles.some((a) => a.role === 'MASTER_ADMIN' && a.active);
      if (alreadyExists) {
        return { locked: true as const };
      }

      const nowIso = new Date().toISOString();
      const passwordHash = await hashPassword(parsed.data.password);
      let user = db.users.find((u) => u.email === email);
      if (!user) {
        user = {
          id: createId('usr'),
          email,
          displayName: parsed.data.displayName,
          passwordHash,
          emailVerified: true,
          status: 'ACTIVE',
          isAdmin: true,
          createdAt: nowIso,
          updatedAt: nowIso,
          lastLoginAt: nowIso,
        };
        db.users.push(user);
      } else {
        user.passwordHash = passwordHash;
        user.displayName = parsed.data.displayName;
        user.emailVerified = true;
        user.status = 'ACTIVE';
        user.isAdmin = true;
        user.updatedAt = nowIso;
        user.lastLoginAt = nowIso;
      }

      const profile: AdminProfile = {
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        role: 'MASTER_ADMIN',
        permissions: [...ALL_PERMISSIONS],
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.adminProfiles = db.adminProfiles.filter((a) => a.userId !== user!.id);
      db.adminProfiles.push(profile);

      const sessionToken = createSessionInDb(db, user.id, req);
      appendAuditLog(db, {
        action: 'MASTER_ADMIN_CLAIMED',
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'MASTER_ADMIN',
        targetType: 'ADMIN',
        targetId: user.id,
        summary: 'First Master Admin account claimed via one-time setup flow.',
      });
      return { locked: false as const, user, profile, sessionToken };
    });

    if (outcome.locked) {
      res.status(403).json({ error: 'Initial Master Admin setup is already locked.' });
      return;
    }

    setSessionCookie(res, outcome.sessionToken);
    res.status(201).json({ user: toPublicUser(outcome.user, outcome.profile) });
  });

  // ===================== PROTECTED CUSTOMER STORE ROUTES =====================
  app.get('/api/store/bootstrap', requireAuth, (req, res) => {
    const db = readDb();
    const userId = req.authCtx!.user.id;
    const classes = db.classes
      .filter((c) => c.enabled)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const subjects = db.subjects.filter((s) => s.enabled);
    const products = db.products.filter((p) => p.status === 'PUBLISHED').map(toPublicProduct);
    const ownedProductIds = db.entitlements
      .filter((e) => e.userId === userId && e.active)
      .map((e) => e.productId);

    res.json({
      settings: extractPublicSettings(db.settings),
      classes,
      subjects,
      products,
      ownedProductIds,
    });
  });

  app.get('/api/store/products/:productId', requireAuth, (req, res) => {
    const db = readDb();
    const product = db.products.find((p) => p.id === req.params.productId);
    const owns = db.entitlements.some(
      (e) => e.userId === req.authCtx!.user.id && e.productId === req.params.productId && e.active
    );
    if (!product || (product.status !== 'PUBLISHED' && !owns)) {
      res.status(404).json({ error: 'eBook not found.' });
      return;
    }
    const storeClass = db.classes.find((c) => c.id === product.classId) || null;
    const subject = product.subjectId ? db.subjects.find((s) => s.id === product.subjectId) || null : null;
    res.json({
      product: toPublicProduct(product),
      storeClass,
      subject,
      owned: owns,
    });
  });

  app.post('/api/store/coupons/preview', requireAuth, (req, res) => {
    if (!checkRateLimit(req, res, 'coupon', 20, 60_000, req.authCtx!.user.id)) return;
    const parsed = couponPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid coupon code.' });
      return;
    }

    const db = readDb();
    const product = db.products.find((p) => p.id === parsed.data.productId && p.status === 'PUBLISHED');
    if (!product) {
      res.status(404).json({ error: 'eBook not found.' });
      return;
    }
    const code = normalizeCouponCode(parsed.data.couponCode);
    const coupon = db.coupons.find((c) => normalizeCouponCode(c.code) === code);
    if (!coupon) {
      res.status(400).json({
        valid: false,
        error: 'Coupon code not found.',
        subtotalInr: getEffectivePriceInr(product),
        discountInr: 0,
        finalAmountInr: getEffectivePriceInr(product),
      });
      return;
    }

    const customerRedemptions = db.couponRedemptions.filter(
      (r) => r.couponId === coupon.id && r.userId === req.authCtx!.user.id
    ).length;

    const evalResult = evaluateCouponForProduct({
      coupon,
      product,
      customerRedemptionCount: customerRedemptions,
    });

    if (!evalResult.valid) {
      res.status(400).json({
        valid: false,
        error: evalResult.reason || 'Coupon is not eligible.',
        subtotalInr: evalResult.subtotalInr,
        discountInr: 0,
        finalAmountInr: evalResult.subtotalInr,
      });
      return;
    }

    res.json({
      valid: true,
      couponCode: coupon.code,
      description: coupon.description,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      subtotalInr: evalResult.subtotalInr,
      discountInr: evalResult.discountInr,
      finalAmountInr: evalResult.finalAmountInr,
    });
  });

  // Create server-calculated order (transactional coupon reservation!)
  app.post('/api/orders', requireAuth, async (req, res) => {
    if (!checkRateLimit(req, res, 'order-create', 15, 60_000, req.authCtx!.user.id)) return;
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order details.' });
      return;
    }

    const user = req.authCtx!.user;
    if (!isUpiPaymentConfigured(readDb().settings)) {
      res.status(400).json({
        error: 'Payment setup pending. Checkout is temporarily paused until UPI details and the QR code are configured.',
      });
      return;
    }
    if (readDb().settings.requireEmailVerification && !user.emailVerified) {
      res.status(403).json({ error: 'Please verify your email address before placing an order.' });
      return;
    }

    const result = await withTransaction((db) => {
      if (!isUpiPaymentConfigured(db.settings)) {
        return {
          error: 'Payment setup pending. Checkout is temporarily paused until UPI details and the QR code are configured.',
          status: 400 as const,
        };
      }
      const product = db.products.find((p) => p.id === parsed.data.productId && p.status === 'PUBLISHED');
      if (!product) {
        return { error: 'This eBook is no longer available for purchase.', status: 404 as const };
      }

      const alreadyOwned = db.entitlements.some(
        (e) => e.userId === user.id && e.productId === product.id && e.active
      );
      if (alreadyOwned) {
        return { error: 'You already own this eBook. Open My Library to download it.', status: 409 as const };
      }

      let subtotalInr = getEffectivePriceInr(product);
      let discountInr = 0;
      let finalAmountInr = subtotalInr;
      let appliedCouponId: string | null = null;
      let appliedCouponCode: string | null = null;

      if (parsed.data.couponCode && parsed.data.couponCode.trim().length > 0) {
        const normalized = normalizeCouponCode(parsed.data.couponCode);
        const coupon = db.coupons.find((c) => normalizeCouponCode(c.code) === normalized);
        if (!coupon) {
          return { error: 'Coupon code not found.', status: 400 as const };
        }
        const customerRedemptions = db.couponRedemptions.filter(
          (r) => r.couponId === coupon.id && r.userId === user.id
        ).length;
        const evalRes = evaluateCouponForProduct({
          coupon,
          product,
          customerRedemptionCount: customerRedemptions,
        });
        if (!evalRes.valid) {
          return { error: evalRes.reason || 'Coupon is not eligible.', status: 400 as const };
        }
        subtotalInr = evalRes.subtotalInr;
        discountInr = evalRes.discountInr;
        finalAmountInr = evalRes.finalAmountInr;
        appliedCouponId = coupon.id;
        appliedCouponCode = coupon.code;
        coupon.usedCount += 1;
        coupon.updatedAt = new Date().toISOString();
      }

      db.meta.orderSequence += 1;
      const year = new Date().getFullYear();
      const orderRef = `KB-${year}-${String(db.meta.orderSequence).padStart(4, '0')}`;
      const nowIso = new Date().toISOString();
      const order = {
        id: createId('ord'),
        orderRef,
        userId: user.id,
        userEmail: user.email,
        productId: product.id,
        productTitle: product.title,
        classId: product.classId,
        subtotalInr,
        discountInr,
        finalAmountInr,
        couponId: appliedCouponId,
        couponCode: appliedCouponCode,
        status: 'AWAITING_PAYMENT' as OrderStatus,
        paymentProvider: 'MANUAL_UPI' as const,
        latestUtr: null,
        latestSubmissionId: null,
        adminNote: null,
        supportStatus: 'OPEN' as const,
        supportNote: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        paidAt: null,
      };
      db.orders.unshift(order);

      if (appliedCouponId && appliedCouponCode) {
        db.couponRedemptions.push({
          id: createId('red'),
          couponId: appliedCouponId,
          couponCode: appliedCouponCode,
          userId: user.id,
          orderId: order.id,
          discountInr,
          createdAt: nowIso,
        });
      }

      appendAuditLog(db, {
        action: 'ORDER_CREATED',
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'CUSTOMER',
        targetType: 'ORDER',
        targetId: order.id,
        summary: `Order ${orderRef} created for ${product.title} (final INR ${finalAmountInr}).`,
      });

      return { status: 201 as const, order };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ order: result.order });
  });

  app.get('/api/orders', requireAuth, (req, res) => {
    const db = readDb();
    const orders = db.orders.filter((o) => o.userId === req.authCtx!.user.id);
    res.json({ orders });
  });

  app.get('/api/orders/:orderId', requireAuth, async (req, res) => {
    const db = readDb();
    const order = db.orders.find((o) => o.id === req.params.orderId);
    // Strict IDOR protection
    if (!order || order.userId !== req.authCtx!.user.id) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const submissions = db.paymentSubmissions
      .filter((p) => p.orderId === order.id && p.userId === req.authCtx!.user.id)
      .map((s) => ({
        ...s,
        proofImageUrl: s.proofImageUrl ? `/api/orders/${order.id}/proof/${s.id}` : null,
      }));
    const product = db.products.find((p) => p.id === order.productId);
    const hasEntitlement = db.entitlements.some(
      (e) => e.userId === req.authCtx!.user.id && e.productId === order.productId && e.active
    );

    const paymentConfigured = isUpiPaymentConfigured(db.settings);
    const upiUri =
      paymentConfigured && (order.status === 'AWAITING_PAYMENT' || order.status === 'REJECTED')
        ? buildUpiUri({
            upiId: db.settings.upiId,
            payeeName: db.settings.payeeName,
            amountInr: order.finalAmountInr,
            orderRef: order.orderRef,
            notePrefix: db.settings.upiNotePrefix,
          })
        : null;

    res.json({
      order,
      submissions,
      product: product ? toPublicProduct(product) : null,
      hasEntitlement,
      paymentConfig: {
        paymentConfigured,
        upiId: paymentConfigured ? db.settings.upiId : '',
        payeeName: paymentConfigured ? db.settings.payeeName : '',
        upiQrImageUrl: paymentConfigured ? db.settings.upiQrImageUrl : null,
        generatedQrDataUrl: null,
        upiUri: paymentConfigured && db.settings.upiDeepLinkEnabled ? upiUri : null,
        upiDeepLinkEnabled: db.settings.upiDeepLinkEnabled,
        supportEmail: db.settings.supportEmail,
        supportPhone: db.settings.supportPhone,
        supportHours: db.settings.supportHours,
      },
    });
  });

  // Customer submits manual UPI UTR + optional screenshot -> NEVER unlocks PDF automatically!
  app.post('/api/orders/:orderId/submit-utr', requireAuth, imageUpload.single('proofImage'), async (req, res) => {
    if (!checkRateLimit(req, res, 'utr', 12, 60_000, req.authCtx!.user.id)) return;
    if (!isUpiPaymentConfigured(readDb().settings)) {
      res.status(400).json({
        error: 'Payment setup pending. Payment submissions are not accepted until the official UPI QR code and payment details are configured.',
      });
      return;
    }
    const rawUtr = typeof req.body?.utr === 'string' ? req.body.utr.trim().replace(/\s+/g, '') : '';
    const payerNote = typeof req.body?.payerNote === 'string' ? req.body.payerNote.trim().slice(0, 300) : '';

    if (!isValidUtr(rawUtr)) {
      res.status(400).json({ error: 'Please enter a valid UTR / transaction reference (6–32 letters or digits).' });
      return;
    }

    let proofFilename: string | null = null;
    let proofOriginalName: string | null = null;
    if (req.file) {
      const saved = validateAndSaveImage(req.file, PAYMENT_PROOFS_DIR, 'proof');
      if ('error' in saved) {
        res.status(400).json({ error: saved.error });
        return;
      }
      proofFilename = saved.filename;
      proofOriginalName = path.basename(req.file.originalname || 'proof').slice(0, 140);
    }

    const user = req.authCtx!.user;
    const result = await withTransaction((db) => {
      if (!isUpiPaymentConfigured(db.settings)) {
        return {
          error: 'Payment setup pending. Payment submissions are not accepted until the official UPI QR code and payment details are configured.',
          status: 400 as const,
        };
      }
      const order = db.orders.find((o) => o.id === req.params.orderId);
      if (!order || order.userId !== user.id) {
        return { error: 'Order not found.', status: 404 as const };
      }
      if (order.status === 'PAID') {
        return { error: 'This order is already approved and paid.', status: 409 as const };
      }
      if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
        return { error: 'Payment details cannot be submitted for this order.', status: 400 as const };
      }

      const nowIso = new Date().toISOString();
      const submission = {
        id: createId('pay'),
        orderId: order.id,
        orderRef: order.orderRef,
        userId: user.id,
        userEmail: user.email,
        productId: order.productId,
        productTitle: order.productTitle,
        amountInr: order.finalAmountInr,
        utr: rawUtr.toUpperCase(),
        payerNote,
        proofImageUrl: proofFilename,
        proofOriginalName,
        status: 'PENDING_VERIFICATION' as const,
        decisionNote: null,
        reviewedByUserId: null,
        reviewedByEmail: null,
        reviewedAt: null,
        createdAt: nowIso,
      };
      db.paymentSubmissions.unshift(submission);
      order.status = 'PENDING_VERIFICATION';
      order.latestUtr = submission.utr;
      order.latestSubmissionId = submission.id;
      order.updatedAt = nowIso;

      appendAuditLog(db, {
        action: 'PAYMENT_UTR_SUBMITTED',
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'CUSTOMER',
        targetType: 'PAYMENT',
        targetId: submission.id,
        summary: `UTR ${submission.utr} submitted for ${order.orderRef}. Status set to PENDING_VERIFICATION.`,
      });

      return { status: 201 as const, order, submission };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ order: result.order, submission: result.submission });
  });

  app.get('/api/orders/:orderId/proof/:submissionId', requireAuth, (req, res) => {
    const db = readDb();
    const sub = db.paymentSubmissions.find(
      (s) => s.id === req.params.submissionId && s.orderId === req.params.orderId
    );
    if (!sub || sub.userId !== req.authCtx!.user.id || !sub.proofImageUrl) {
      res.status(404).send('Not found');
      return;
    }
    const safePath = resolveSafeChildPath(PAYMENT_PROOFS_DIR, sub.proofImageUrl);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).send('Not found');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    sendFileSafe(res, safePath);
  });

  // My Library (only approved active entitlements)
  app.get('/api/library', requireAuth, (req, res) => {
    const db = readDb();
    const userId = req.authCtx!.user.id;
    const entitlements = db.entitlements.filter((e) => e.userId === userId && e.active);
    const items = entitlements
      .map((ent) => {
        const product = db.products.find((p) => p.id === ent.productId);
        if (!product) return null;
        const downloads = db.downloadLogs.filter(
          (d) => d.userId === userId && d.entitlementId === ent.id
        );
        return {
          entitlement: ent,
          product: toPublicProduct(product),
          downloadCount: downloads.length,
          lastDownloadedAt: downloads[0]?.createdAt || null,
        };
      })
      .filter(Boolean);
    res.json({ items });
  });

  // Protected PDF streaming endpoint — checks auth, entitlement, and file integrity EVERY time!
  app.get('/api/library/:productId/download', requireAuth, async (req, res) => {
    if (!checkRateLimit(req, res, 'download', 20, 60_000, req.authCtx!.user.id)) return;
    const db = readDb();
    const userId = req.authCtx!.user.id;
    const ent = db.entitlements.find(
      (e) => e.userId === userId && e.productId === req.params.productId && e.active
    );
    if (!ent) {
      res.status(403).json({
        error: 'You do not have an approved purchase entitlement for this eBook.',
      });
      return;
    }
    const product = db.products.find((p) => p.id === req.params.productId);
    if (!product || !product.privatePdfKey) {
      res.status(404).json({ error: 'The eBook PDF file is not currently available.' });
      return;
    }
    const safePath = resolveSafeChildPath(PRIVATE_PDF_DIR, product.privatePdfKey);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'The eBook file could not be located on the server.' });
      return;
    }

    await withTransaction((txDb) => {
      txDb.downloadLogs.unshift({
        id: createId('dl'),
        userId,
        productId: product.id,
        entitlementId: ent.id,
        ip: getClientIp(req),
        createdAt: new Date().toISOString(),
      });
      if (txDb.downloadLogs.length > 10000) txDb.downloadLogs.length = 10000;
    });

    const downloadName = (product.pdfOriginalName || `${slugify(product.title)}.pdf`).replace(/[^a-zA-Z0-9._\-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    sendFileSafe(res, safePath);
  });

  // ===================== ADMIN ROUTES (RBAC enforced server-side!) =====================
  app.get('/api/admin/overview', requireAdmin('VIEW_OVERVIEW'), (_req, res) => {
    const db = readDb();
    const paidOrders = db.orders.filter((o) => o.status === 'PAID');
    const pendingPayments = db.paymentSubmissions.filter((p) => p.status === 'PENDING_VERIFICATION');
    const publishedProducts = db.products.filter((p) => p.status === 'PUBLISHED');
    const totalConfirmedRevenueInr = paidOrders.reduce((sum, o) => sum + o.finalAmountInr, 0);
    const pendingVolumeInr = db.orders
      .filter((o) => o.status === 'PENDING_VERIFICATION')
      .reduce((sum, o) => sum + o.finalAmountInr, 0);

    const couponUsage = db.coupons.map((c) => ({
      id: c.id,
      code: c.code,
      usedCount: c.usedCount,
      totalUsageLimit: c.totalUsageLimit,
      active: c.active,
      totalDiscountInr: db.couponRedemptions
        .filter((r) => r.couponId === c.id)
        .reduce((s, r) => s + r.discountInr, 0),
    }));

    res.json({
      metrics: {
        totalOrders: db.orders.length,
        paidOrdersCount: paidOrders.length,
        pendingVerificationCount: pendingPayments.length,
        publishedProductsCount: publishedProducts.length,
        totalCustomersCount: db.users.filter((u) => !u.isAdmin).length,
        confirmedRevenueInr: Math.round(totalConfirmedRevenueInr * 100) / 100,
        pendingAmountNotRevenueInr: Math.round(pendingVolumeInr * 100) / 100,
      },
      couponUsage,
      recentAuditLogs: db.auditLogs.slice(0, 12),
      recentOrders: db.orders.slice(0, 8),
      pendingSubmissions: pendingPayments.slice(0, 6),
    });
  });

  // Helper: list unreferenced files in public_media and private_pdfs (never touches payment_proofs)
  function findOrphanStorageFiles(db: ReturnType<typeof readDb>): {
    orphanMedia: string[];
    orphanPdfs: string[];
  } {
    const usedMedia = new Set<string>();
    const usedPdfs = new Set<string>();
    for (const p of db.products) {
      if (p.coverImageUrl && p.coverImageUrl.startsWith('/media/')) {
        usedMedia.add(path.basename(p.coverImageUrl));
      }
      if (p.privatePdfKey) {
        usedPdfs.add(path.basename(p.privatePdfKey));
      }
    }
    if (db.settings.upiQrImageUrl && db.settings.upiQrImageUrl.startsWith('/media/')) {
      usedMedia.add(path.basename(db.settings.upiQrImageUrl));
    }

    const orphanMedia = fs.existsSync(PUBLIC_MEDIA_DIR)
      ? fs.readdirSync(PUBLIC_MEDIA_DIR).filter((f) => !usedMedia.has(f))
      : [];
    const orphanPdfs = fs.existsSync(PRIVATE_PDF_DIR)
      ? fs.readdirSync(PRIVATE_PDF_DIR).filter((f) => !usedPdfs.has(f))
      : [];
    return { orphanMedia, orphanPdfs };
  }

  function removeFileIfUnreferenced(
    baseDir: string,
    filename: string | null,
    isStillReferenced: () => boolean
  ): void {
    if (!filename || isStillReferenced()) return;
    const safePath = resolveSafeChildPath(baseDir, filename);
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // Non-fatal cleanup error
      }
    }
  }

  // Admin Products
  app.get('/api/admin/products', requireAdmin('MANAGE_PRODUCTS'), (_req, res) => {
    const db = readDb();
    const { orphanMedia, orphanPdfs } = findOrphanStorageFiles(db);
    const products = db.products.map((p) => {
      const ordersCount = db.orders.filter((o) => o.productId === p.id).length;
      const entitlementsCount = db.entitlements.filter((e) => e.productId === p.id).length;
      return {
        ...toPublicProduct(p),
        ordersCount,
        entitlementsCount,
        canDelete: ordersCount === 0 && entitlementsCount === 0,
      };
    });
    res.json({
      products,
      classes: db.classes,
      subjects: db.subjects,
      orphanFilesCount: orphanMedia.length + orphanPdfs.length,
    });
  });

  app.post('/api/admin/products', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const parsed = createProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data.' });
      return;
    }
    const actor = req.authCtx!;
    const result = await withTransaction((db) => {
      const cls = db.classes.find((c) => c.id === parsed.data.classId);
      if (!cls) return { error: 'Selected class does not exist.', status: 400 as const };

      const nowIso = new Date().toISOString();
      const product = {
        id: createId('prd'),
        title: parsed.data.title,
        slug: slugify(parsed.data.title),
        subtitle: parsed.data.subtitle || '',
        classId: parsed.data.classId,
        subjectId: parsed.data.subjectId || null,
        category: parsed.data.category,
        description: parsed.data.description,
        highlights: parsed.data.highlights || [],
        pageCount: parsed.data.pageCount ?? null,
        language: parsed.data.language || 'English',
        priceInr: parsed.data.priceInr,
        salePriceInr: parsed.data.salePriceInr ?? null,
        status: parsed.data.status as ProductStatus,
        coverImageUrl: parsed.data.coverImageUrl || '',
        privatePdfKey: null,
        pdfOriginalName: null,
        pdfSizeBytes: null,
        isDemoSeed: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.products.unshift(product);
      appendAuditLog(db, {
        action: 'PRODUCT_CREATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Created eBook "${product.title}" (INR ${product.priceInr}, status: ${product.status}).`,
      });
      return { status: 201 as const, product: toPublicProduct(product) };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ product: result.product });
  });

  app.patch('/api/admin/products/:productId', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const parsed = updateProductSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product update.' });
      return;
    }
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const product = db.products.find((p) => p.id === req.params.productId);
      if (!product) return null;

      if (parsed.data.title !== undefined) {
        product.title = parsed.data.title;
        product.slug = slugify(parsed.data.title);
      }
      if (parsed.data.subtitle !== undefined) product.subtitle = parsed.data.subtitle;
      if (parsed.data.classId !== undefined) product.classId = parsed.data.classId;
      if (parsed.data.subjectId !== undefined) product.subjectId = parsed.data.subjectId;
      if (parsed.data.category !== undefined) product.category = parsed.data.category;
      if (parsed.data.description !== undefined) product.description = parsed.data.description;
      if (parsed.data.highlights !== undefined) product.highlights = parsed.data.highlights;
      if (parsed.data.pageCount !== undefined) product.pageCount = parsed.data.pageCount;
      if (parsed.data.language !== undefined) product.language = parsed.data.language;
      if (parsed.data.priceInr !== undefined) product.priceInr = parsed.data.priceInr;
      if (parsed.data.salePriceInr !== undefined) product.salePriceInr = parsed.data.salePriceInr;
      if (parsed.data.status !== undefined) product.status = parsed.data.status;
      if (parsed.data.coverImageUrl !== undefined && parsed.data.coverImageUrl) {
        product.coverImageUrl = parsed.data.coverImageUrl;
      }
      product.updatedAt = new Date().toISOString();

      appendAuditLog(db, {
        action: 'PRODUCT_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Updated eBook "${product.title}" (status: ${product.status}, price: INR ${product.priceInr}).`,
      });
      return toPublicProduct(product);
    });

    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.post('/api/admin/products/:productId/pdf', requireAdmin('MANAGE_PRODUCTS'), pdfUpload.single('pdf'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Please select a PDF file to upload.' });
      return;
    }
    const saved = validateAndSavePdf(req.file);
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }

    const actor = req.authCtx!;
    let previousPdfKey: string | null = null;
    const updated = await withTransaction((db) => {
      const product = db.products.find((p) => p.id === req.params.productId);
      if (!product) return null;
      previousPdfKey = product.privatePdfKey;
      product.privatePdfKey = saved.filename;
      product.pdfOriginalName = saved.originalName;
      product.pdfSizeBytes = saved.sizeBytes;
      product.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'PRODUCT_PDF_UPLOADED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Uploaded private PDF for "${product.title}" (${saved.originalName}).`,
      });
      return toPublicProduct(product);
    });

    if (!updated) {
      removeFileIfUnreferenced(PRIVATE_PDF_DIR, saved.filename, () => false);
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (previousPdfKey && previousPdfKey !== saved.filename) {
      const dbAfter = readDb();
      removeFileIfUnreferenced(
        PRIVATE_PDF_DIR,
        previousPdfKey,
        () => dbAfter.products.some((p) => p.privatePdfKey === previousPdfKey)
      );
    }
    res.json({ product: updated });
  });

  app.post('/api/admin/products/:productId/cover', requireAdmin('MANAGE_PRODUCTS'), imageUpload.single('cover'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Please select an image file.' });
      return;
    }
    const saved = validateAndSaveImage(req.file, PUBLIC_MEDIA_DIR, 'cover');
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    const actor = req.authCtx!;
    let previousCoverFile: string | null = null;
    const updated = await withTransaction((db) => {
      const product = db.products.find((p) => p.id === req.params.productId);
      if (!product) return null;
      if (product.coverImageUrl && product.coverImageUrl.startsWith('/media/')) {
        previousCoverFile = path.basename(product.coverImageUrl);
      }
      product.coverImageUrl = `/media/${saved.filename}`;
      product.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'PRODUCT_COVER_UPLOADED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Uploaded cover image for "${product.title}" (${saved.filename}).`,
      });
      return toPublicProduct(product);
    });
    if (!updated) {
      removeFileIfUnreferenced(PUBLIC_MEDIA_DIR, saved.filename, () => false);
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (previousCoverFile && previousCoverFile !== saved.filename) {
      const dbAfter = readDb();
      removeFileIfUnreferenced(
        PUBLIC_MEDIA_DIR,
        previousCoverFile,
        () =>
          dbAfter.products.some((p) => p.coverImageUrl === `/media/${previousCoverFile}`) ||
          dbAfter.settings.upiQrImageUrl === `/media/${previousCoverFile}`
      );
    }
    res.json({ product: updated, coverImageUrl: updated.coverImageUrl });
  });

  app.delete('/api/admin/products/:productId/cover', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const actor = req.authCtx!;
    let previousCoverFile: string | null = null;
    const updated = await withTransaction((db) => {
      const product = db.products.find((p) => p.id === req.params.productId);
      if (!product) return null;
      if (product.coverImageUrl && product.coverImageUrl.startsWith('/media/')) {
        previousCoverFile = path.basename(product.coverImageUrl);
      }
      product.coverImageUrl = '';
      product.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'PRODUCT_COVER_REMOVED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Removed cover image for "${product.title}".`,
      });
      return toPublicProduct(product);
    });
    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (previousCoverFile) {
      const dbAfter = readDb();
      removeFileIfUnreferenced(
        PUBLIC_MEDIA_DIR,
        previousCoverFile,
        () =>
          dbAfter.products.some((p) => p.coverImageUrl === `/media/${previousCoverFile}`) ||
          dbAfter.settings.upiQrImageUrl === `/media/${previousCoverFile}`
      );
    }
    res.json({ product: updated });
  });

  app.post('/api/admin/products/:productId/archive', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const product = db.products.find((p) => p.id === req.params.productId);
      if (!product) return null;
      product.status = 'ARCHIVED';
      product.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'PRODUCT_ARCHIVED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Archived eBook "${product.title}". Existing entitlements remain intact.`,
      });
      return toPublicProduct(product);
    });
    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.delete('/api/admin/products/:productId', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const actor = req.authCtx!;
    let removedCoverFile: string | null = null;
    let removedPdfKey: string | null = null;
    const outcome = await withTransaction((db) => {
      const idx = db.products.findIndex((p) => p.id === req.params.productId);
      if (idx === -1) return { status: 404 as const, error: 'Product not found.' };
      const product = db.products[idx];
      const hasOrders = db.orders.some((o) => o.productId === product.id);
      const hasEntitlements = db.entitlements.some((e) => e.productId === product.id);
      if (hasOrders || hasEntitlements) {
        return {
          status: 409 as const,
          error: 'This eBook is linked to existing orders or customer library entitlements. Archive it instead of deleting.',
        };
      }
      if (product.coverImageUrl && product.coverImageUrl.startsWith('/media/')) {
        removedCoverFile = path.basename(product.coverImageUrl);
      }
      removedPdfKey = product.privatePdfKey;
      db.products.splice(idx, 1);
      appendAuditLog(db, {
        action: 'PRODUCT_DELETED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'PRODUCT',
        targetId: product.id,
        summary: `Deleted unpurchased eBook "${product.title}".`,
      });
      return { status: 200 as const, deletedId: product.id };
    });

    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    const dbAfter = readDb();
    removeFileIfUnreferenced(
      PUBLIC_MEDIA_DIR,
      removedCoverFile,
      () =>
        dbAfter.products.some((p) => p.coverImageUrl === `/media/${removedCoverFile}`) ||
        dbAfter.settings.upiQrImageUrl === `/media/${removedCoverFile}`
    );
    removeFileIfUnreferenced(
      PRIVATE_PDF_DIR,
      removedPdfKey,
      () => dbAfter.products.some((p) => p.privatePdfKey === removedPdfKey)
    );
    res.json({ deletedId: outcome.deletedId });
  });

  app.post('/api/admin/maintenance/cleanup', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const actor = req.authCtx!;
    if (actor.adminProfile!.role !== 'MASTER_ADMIN') {
      res.status(403).json({ error: 'Only Master Admin can run storage cleanup.' });
      return;
    }
    const db = readDb();
    const { orphanMedia, orphanPdfs } = findOrphanStorageFiles(db);
    let removedMediaCount = 0;
    let removedPdfCount = 0;

    for (const file of orphanMedia) {
      const safePath = resolveSafeChildPath(PUBLIC_MEDIA_DIR, file);
      if (safePath && fs.existsSync(safePath)) {
        try {
          fs.unlinkSync(safePath);
          removedMediaCount += 1;
        } catch {
          // ignore
        }
      }
    }
    for (const file of orphanPdfs) {
      const safePath = resolveSafeChildPath(PRIVATE_PDF_DIR, file);
      if (safePath && fs.existsSync(safePath)) {
        try {
          fs.unlinkSync(safePath);
          removedPdfCount += 1;
        } catch {
          // ignore
        }
      }
    }

    await withTransaction((txDb) => {
      appendAuditLog(txDb, {
        action: 'STORAGE_CLEANUP_COMPLETED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'STORAGE',
        targetId: 'cleanup',
        summary: `Removed ${removedMediaCount} unused cover/media file(s) and ${removedPdfCount} unused PDF file(s).`,
      });
    });

    res.json({ removedMediaCount, removedPdfCount });
  });

  app.get('/api/admin/products/:productId/pdf', requireAdmin('MANAGE_PRODUCTS'), (req, res) => {
    const db = readDb();
    const product = db.products.find((p) => p.id === req.params.productId);
    if (!product || !product.privatePdfKey) {
      res.status(404).json({ error: 'PDF not uploaded.' });
      return;
    }
    const safePath = resolveSafeChildPath(PRIVATE_PDF_DIR, product.privatePdfKey);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'PDF file missing on disk.' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${product.pdfOriginalName || 'ebook.pdf'}"`);
    sendFileSafe(res, safePath);
  });

  // Classes & Subjects
  app.get('/api/admin/classes', requireAdmin('MANAGE_CLASSES'), (_req, res) => {
    const db = readDb();
    res.json({ classes: db.classes.sort((a, b) => a.sortOrder - b.sortOrder), subjects: db.subjects });
  });

  app.post('/api/admin/classes', requireAdmin('MANAGE_CLASSES'), async (req, res) => {
    const parsed = classSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid class data.' });
      return;
    }
    const actor = req.authCtx!;
    const created = await withTransaction((db) => {
      const nowIso = new Date().toISOString();
      const cls = {
        id: createId('cls'),
        name: parsed.data.name,
        slug: slugify(parsed.data.name),
        description: parsed.data.description,
        enabled: parsed.data.enabled,
        sortOrder: parsed.data.sortOrder,
        isDemoSeed: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.classes.push(cls);
      appendAuditLog(db, {
        action: 'CLASS_CREATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'CLASS',
        targetId: cls.id,
        summary: `Created class "${cls.name}".`,
      });
      return cls;
    });
    res.status(201).json({ storeClass: created });
  });

  app.patch('/api/admin/classes/:classId', requireAdmin('MANAGE_CLASSES'), async (req, res) => {
    const parsed = classSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid class update.' });
      return;
    }
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const cls = db.classes.find((c) => c.id === req.params.classId);
      if (!cls) return null;
      if (parsed.data.name !== undefined) {
        cls.name = parsed.data.name;
        cls.slug = slugify(parsed.data.name);
      }
      if (parsed.data.description !== undefined) cls.description = parsed.data.description;
      if (parsed.data.enabled !== undefined) cls.enabled = parsed.data.enabled;
      if (parsed.data.sortOrder !== undefined) cls.sortOrder = parsed.data.sortOrder;
      cls.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'CLASS_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'CLASS',
        targetId: cls.id,
        summary: `Updated class "${cls.name}" (enabled: ${cls.enabled}).`,
      });
      return cls;
    });
    if (!updated) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    res.json({ storeClass: updated });
  });

  app.post('/api/admin/subjects', requireAdmin('MANAGE_CLASSES'), async (req, res) => {
    const parsed = subjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid subject.' });
      return;
    }
    const actor = req.authCtx!;
    const created = await withTransaction((db) => {
      const nowIso = new Date().toISOString();
      const subject = {
        id: createId('subj'),
        name: parsed.data.name,
        slug: slugify(parsed.data.name),
        classId: parsed.data.classId,
        enabled: parsed.data.enabled,
        isDemoSeed: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.subjects.push(subject);
      appendAuditLog(db, {
        action: 'SUBJECT_CREATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'SUBJECT',
        targetId: subject.id,
        summary: `Created subject "${subject.name}".`,
      });
      return subject;
    });
    res.status(201).json({ subject: created });
  });

  app.patch('/api/admin/subjects/:subjectId', requireAdmin('MANAGE_CLASSES'), async (req, res) => {
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const subj = db.subjects.find((s) => s.id === req.params.subjectId);
      if (!subj) return null;
      if (typeof req.body?.name === 'string' && req.body.name.trim()) {
        subj.name = req.body.name.trim().slice(0, 80);
        subj.slug = slugify(subj.name);
      }
      if (typeof req.body?.enabled === 'boolean') subj.enabled = req.body.enabled;
      subj.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'SUBJECT_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'SUBJECT',
        targetId: subj.id,
        summary: `Updated subject "${subj.name}".`,
      });
      return subj;
    });
    if (!updated) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    res.json({ subject: updated });
  });

  // Coupons
  app.get('/api/admin/coupons', requireAdmin('MANAGE_COUPONS'), (_req, res) => {
    const db = readDb();
    res.json({
      coupons: db.coupons,
      classes: db.classes,
      products: db.products.map((p) => ({ id: p.id, title: p.title, classId: p.classId })),
      redemptions: db.couponRedemptions.slice(0, 100),
    });
  });

  app.post('/api/admin/coupons', requireAdmin('MANAGE_COUPONS'), async (req, res) => {
    const parsed = couponSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon fields.' });
      return;
    }
    if (parsed.data.discountType === 'PERCENT' && parsed.data.discountValue > 100) {
      res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
      return;
    }

    const code = normalizeCouponCode(parsed.data.code);
    const actor = req.authCtx!;
    const outcome = await withTransaction((db) => {
      if (db.coupons.some((c) => normalizeCouponCode(c.code) === code)) {
        return { error: 'A coupon with this code already exists.', status: 409 as const };
      }
      const nowIso = new Date().toISOString();
      const coupon = {
        id: createId('cpn'),
        code,
        description: parsed.data.description,
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue,
        scope: parsed.data.scope,
        eligibleClassIds: parsed.data.eligibleClassIds,
        eligibleProductIds: parsed.data.eligibleProductIds,
        minCartAmountInr: parsed.data.minCartAmountInr ?? null,
        maxDiscountInr: parsed.data.maxDiscountInr ?? null,
        startAt: parsed.data.startAt || null,
        expiresAt: parsed.data.expiresAt || null,
        totalUsageLimit: parsed.data.totalUsageLimit ?? null,
        perCustomerUsageLimit: parsed.data.perCustomerUsageLimit ?? null,
        usedCount: 0,
        active: parsed.data.active,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.coupons.unshift(coupon);
      appendAuditLog(db, {
        action: 'COUPON_CREATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'COUPON',
        targetId: coupon.id,
        summary: `Created coupon ${coupon.code} (${coupon.discountType} ${coupon.discountValue}).`,
      });
      return { status: 201 as const, coupon };
    });

    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.status(201).json({ coupon: outcome.coupon });
  });

  app.patch('/api/admin/coupons/:couponId', requireAdmin('MANAGE_COUPONS'), async (req, res) => {
    const parsed = couponSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon update.' });
      return;
    }
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const coupon = db.coupons.find((c) => c.id === req.params.couponId);
      if (!coupon) return null;
      if (parsed.data.code !== undefined) coupon.code = normalizeCouponCode(parsed.data.code);
      if (parsed.data.description !== undefined) coupon.description = parsed.data.description;
      if (parsed.data.discountType !== undefined) coupon.discountType = parsed.data.discountType;
      if (parsed.data.discountValue !== undefined) coupon.discountValue = parsed.data.discountValue;
      if (parsed.data.scope !== undefined) coupon.scope = parsed.data.scope;
      if (parsed.data.eligibleClassIds !== undefined) coupon.eligibleClassIds = parsed.data.eligibleClassIds;
      if (parsed.data.eligibleProductIds !== undefined) coupon.eligibleProductIds = parsed.data.eligibleProductIds;
      if (parsed.data.minCartAmountInr !== undefined) coupon.minCartAmountInr = parsed.data.minCartAmountInr;
      if (parsed.data.maxDiscountInr !== undefined) coupon.maxDiscountInr = parsed.data.maxDiscountInr;
      if (parsed.data.startAt !== undefined) coupon.startAt = parsed.data.startAt;
      if (parsed.data.expiresAt !== undefined) coupon.expiresAt = parsed.data.expiresAt;
      if (parsed.data.totalUsageLimit !== undefined) coupon.totalUsageLimit = parsed.data.totalUsageLimit;
      if (parsed.data.perCustomerUsageLimit !== undefined) coupon.perCustomerUsageLimit = parsed.data.perCustomerUsageLimit;
      if (parsed.data.active !== undefined) coupon.active = parsed.data.active;
      coupon.updatedAt = new Date().toISOString();

      appendAuditLog(db, {
        action: 'COUPON_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'COUPON',
        targetId: coupon.id,
        summary: `Updated coupon ${coupon.code} (active: ${coupon.active}).`,
      });
      return coupon;
    });
    if (!updated) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    res.json({ coupon: updated });
  });

  // Orders & Support
  app.get('/api/admin/orders', requireAdmin('VIEW_ORDERS'), (_req, res) => {
    const db = readDb();
    res.json({ orders: db.orders });
  });

  app.patch('/api/admin/orders/:orderId/support', requireAdmin('VIEW_ORDERS'), async (req, res) => {
    const parsed = orderSupportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid support status.' });
      return;
    }
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const order = db.orders.find((o) => o.id === req.params.orderId);
      if (!order) return null;
      order.supportStatus = parsed.data.supportStatus;
      order.supportNote = parsed.data.supportNote;
      order.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'ORDER_SUPPORT_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'ORDER',
        targetId: order.id,
        summary: `Support status for ${order.orderRef} updated to ${order.supportStatus}.`,
      });
      return order;
    });
    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order: updated });
  });

  // Payment Verification Queue
  app.get('/api/admin/payments', requireAdmin('VERIFY_PAYMENTS'), (_req, res) => {
    const db = readDb();
    const submissions = db.paymentSubmissions.map((s) => ({
      ...s,
      proofImageUrl: s.proofImageUrl ? `/api/admin/payment-proofs/${s.id}` : null,
    }));
    res.json({ submissions });
  });

  app.get('/api/admin/payment-proofs/:submissionId', requireAdmin('VIEW_ORDERS'), (req, res) => {
    const db = readDb();
    const sub = db.paymentSubmissions.find((s) => s.id === req.params.submissionId);
    if (!sub || !sub.proofImageUrl) {
      res.status(404).send('Not found');
      return;
    }
    const safePath = resolveSafeChildPath(PAYMENT_PROOFS_DIR, sub.proofImageUrl);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).send('Not found');
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    sendFileSafe(res, safePath);
  });

  // Transactional payment approval / rejection
  app.post('/api/admin/payments/:submissionId/decision', requireAdmin('VERIFY_PAYMENTS'), async (req, res) => {
    const parsed = paymentDecisionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid verification decision.' });
      return;
    }
    const actor = req.authCtx!;
    const result = await withTransaction((db) => {
      const sub = db.paymentSubmissions.find((s) => s.id === req.params.submissionId);
      if (!sub) return { error: 'Payment submission not found.', status: 404 as const };
      if (sub.status !== 'PENDING_VERIFICATION') {
        return { error: 'This payment submission has already been reviewed.', status: 409 as const };
      }
      const order = db.orders.find((o) => o.id === sub.orderId);
      if (!order) return { error: 'Associated order not found.', status: 404 as const };

      const nowIso = new Date().toISOString();
      sub.reviewedByUserId = actor.user.id;
      sub.reviewedByEmail = actor.user.email;
      sub.reviewedAt = nowIso;
      sub.decisionNote = parsed.data.reason || null;

      if (parsed.data.decision === 'APPROVE') {
        sub.status = 'APPROVED';
        order.status = 'PAID';
        order.paidAt = nowIso;
        order.adminNote = parsed.data.reason || 'Verified externally against UPI/bank settlement.';
        order.updatedAt = nowIso;

        // Idempotent entitlement creation
        const existingEnt = db.entitlements.find(
          (e) => e.userId === order.userId && e.productId === order.productId
        );
        if (existingEnt) {
          existingEnt.active = true;
          existingEnt.orderId = order.id;
          existingEnt.orderRef = order.orderRef;
          existingEnt.revokedReason = null;
          existingEnt.updatedAt = nowIso;
        } else {
          db.entitlements.push({
            id: createId('ent'),
            userId: order.userId,
            productId: order.productId,
            orderId: order.id,
            orderRef: order.orderRef,
            active: true,
            source: 'PURCHASE',
            grantedByUserId: actor.user.id,
            revokedReason: null,
            grantedAt: nowIso,
            updatedAt: nowIso,
          });
        }

        appendAuditLog(db, {
          action: 'PAYMENT_APPROVED',
          actorUserId: actor.user.id,
          actorEmail: actor.user.email,
          actorRole: actor.adminProfile!.role,
          targetType: 'ORDER',
          targetId: order.id,
          summary: `Approved UTR ${sub.utr} for ${order.orderRef} (INR ${order.finalAmountInr}). Entitlement granted.`,
        });
      } else {
        sub.status = 'REJECTED';
        order.status = 'REJECTED';
        order.adminNote =
          parsed.data.reason ||
          'Payment could not be matched in bank/UPI records. Contact support before retrying.';
        order.updatedAt = nowIso;

        appendAuditLog(db, {
          action: 'PAYMENT_REJECTED',
          actorUserId: actor.user.id,
          actorEmail: actor.user.email,
          actorRole: actor.adminProfile!.role,
          targetType: 'ORDER',
          targetId: order.id,
          summary: `Rejected UTR ${sub.utr} for ${order.orderRef}. Reason: ${order.adminNote}`,
        });
      }

      return { status: 200 as const, submission: sub, order };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ submission: result.submission, order: result.order });
  });

  // Customers & Entitlement management
  app.get('/api/admin/customers', requireAdmin('MANAGE_CUSTOMERS'), (_req, res) => {
    const db = readDb();
    const customers = db.users
      .filter((u) => !u.isAdmin)
      .map((u) => ({
        ...toPublicUser(u, null),
        ordersCount: db.orders.filter((o) => o.userId === u.id).length,
        entitlements: db.entitlements
          .filter((e) => e.userId === u.id)
          .map((e) => ({
            ...e,
            productTitle: db.products.find((p) => p.id === e.productId)?.title || e.productId,
          })),
      }));
    res.json({ customers, products: db.products.map((p) => ({ id: p.id, title: p.title })) });
  });

  app.patch('/api/admin/customers/:userId/status', requireAdmin('MANAGE_CUSTOMERS'), async (req, res) => {
    const nextStatus = req.body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const user = db.users.find((u) => u.id === req.params.userId && !u.isAdmin);
      if (!user) return null;
      user.status = nextStatus;
      user.updatedAt = new Date().toISOString();
      if (nextStatus === 'SUSPENDED') {
        db.sessions = db.sessions.filter((s) => s.userId !== user.id);
      }
      appendAuditLog(db, {
        action: nextStatus === 'SUSPENDED' ? 'CUSTOMER_SUSPENDED' : 'CUSTOMER_REACTIVATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'USER',
        targetId: user.id,
        summary: `Customer ${user.email} status set to ${nextStatus}.`,
      });
      return toPublicUser(user, null);
    });
    if (!updated) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    res.json({ customer: updated });
  });

  app.post('/api/admin/entitlements/manual', requireAdmin('MANAGE_CUSTOMERS'), async (req, res) => {
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const productId = typeof req.body?.productId === 'string' ? req.body.productId : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : 'Manual grant';
    const actor = req.authCtx!;

    if (actor.adminProfile!.role !== 'MASTER_ADMIN' && !hasAdminPermission(actor.adminProfile, 'VERIFY_PAYMENTS')) {
      res.status(403).json({ error: 'Only Master Admin or authorized payment admin can grant manual access.' });
      return;
    }

    const result = await withTransaction((db) => {
      const user = db.users.find((u) => u.id === userId);
      const product = db.products.find((p) => p.id === productId);
      if (!user || !product) return null;
      const nowIso = new Date().toISOString();
      let ent = db.entitlements.find((e) => e.userId === userId && e.productId === productId);
      if (ent) {
        ent.active = true;
        ent.revokedReason = null;
        ent.updatedAt = nowIso;
      } else {
        ent = {
          id: createId('ent'),
          userId,
          productId,
          orderId: 'MANUAL',
          orderRef: 'MANUAL-GRANT',
          active: true,
          source: 'MANUAL_GRANT',
          grantedByUserId: actor.user.id,
          revokedReason: null,
          grantedAt: nowIso,
          updatedAt: nowIso,
        };
        db.entitlements.push(ent);
      }
      appendAuditLog(db, {
        action: 'MANUAL_ACCESS_GRANTED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'ENTITLEMENT',
        targetId: ent.id,
        summary: `Granted manual access to "${product.title}" for ${user.email}. Reason: ${reason}`,
      });
      return ent;
    });
    if (!result) {
      res.status(404).json({ error: 'Customer or product not found.' });
      return;
    }
    res.status(201).json({ entitlement: result });
  });

  app.post('/api/admin/entitlements/:entitlementId/revoke', requireAdmin('MANAGE_CUSTOMERS'), async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : 'Revoked by admin';
    const actor = req.authCtx!;
    const updated = await withTransaction((db) => {
      const ent = db.entitlements.find((e) => e.id === req.params.entitlementId);
      if (!ent) return null;
      ent.active = false;
      ent.revokedReason = reason;
      ent.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'ACCESS_REVOKED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'ENTITLEMENT',
        targetId: ent.id,
        summary: `Revoked eBook access (${ent.orderRef}). Reason: ${reason}`,
      });
      return ent;
    });
    if (!updated) {
      res.status(404).json({ error: 'Entitlement not found.' });
      return;
    }
    res.json({ entitlement: updated });
  });

  // Multi-Admin Management (Master Admin ONLY!)
  app.get('/api/admin/admins', requireAdmin('MANAGE_ADMINS'), (_req, res) => {
    const db = readDb();
    res.json({
      admins: db.adminProfiles.map((a) => ({
        ...toPublicAdminProfile(a),
        activeSessionsCount: db.sessions.filter((s) => s.userId === a.userId).length,
      })),
      allPermissions: ALL_PERMISSIONS,
      defaultRolePermissions: DEFAULT_ROLE_PERMISSIONS,
    });
  });

  app.post('/api/admin/admins', requireAdmin('MANAGE_ADMINS'), async (req, res) => {
    const actor = req.authCtx!;
    if (actor.adminProfile!.role !== 'MASTER_ADMIN') {
      res.status(403).json({ error: 'Only Master Admin can create or invite admin accounts.' });
      return;
    }
    const parsed = inviteAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin details.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const role = parsed.data.role as AdminRole;
    const permissions =
      role === 'MASTER_ADMIN'
        ? [...ALL_PERMISSIONS]
        : parsed.data.permissions && parsed.data.permissions.length > 0
          ? parsed.data.permissions
          : [...DEFAULT_ROLE_PERMISSIONS[role]];

    const outcome = await withTransaction(async (db) => {
      if (db.adminProfiles.some((a) => a.email === email)) {
        return { error: 'An admin account already exists for that email.', status: 409 as const };
      }
      const nowIso = new Date().toISOString();
      const passwordHash = await hashPassword(parsed.data.password);
      let user = db.users.find((u) => u.email === email);
      if (!user) {
        user = {
          id: createId('usr'),
          email,
          displayName: parsed.data.displayName,
          passwordHash,
          emailVerified: true,
          status: 'ACTIVE',
          isAdmin: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        db.users.push(user);
      } else {
        user.passwordHash = passwordHash;
        user.isAdmin = true;
        user.status = 'ACTIVE';
        user.emailVerified = true;
        user.updatedAt = nowIso;
      }

      const profile: AdminProfile = {
        userId: user.id,
        email: user.email,
        displayName: parsed.data.displayName,
        role,
        permissions,
        active: true,
        invitedByUserId: actor.user.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.adminProfiles.push(profile);

      appendAuditLog(db, {
        action: 'ADMIN_INVITED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'ADMIN',
        targetId: user.id,
        summary: `Invited ${email} as ${role} with ${permissions.length} permission(s).`,
      });
      return { status: 201 as const, admin: toPublicAdminProfile(profile) };
    });

    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.status(201).json({ admin: outcome.admin });
  });

  app.patch('/api/admin/admins/:userId', requireAdmin('MANAGE_ADMINS'), async (req, res) => {
    const actor = req.authCtx!;
    if (actor.adminProfile!.role !== 'MASTER_ADMIN') {
      res.status(403).json({ error: 'Only Master Admin can modify admin roles or permissions.' });
      return;
    }
    const parsed = updateAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid admin update payload.' });
      return;
    }
    const result = await withTransaction((db) => {
      const target = db.adminProfiles.find((a) => a.userId === req.params.userId);
      if (!target) return { error: 'Admin account not found.', status: 404 as const };

      if (target.userId === actor.user.id && parsed.data.active === false) {
        return { error: 'You cannot deactivate your own Master Admin account.', status: 400 as const };
      }

      if (parsed.data.displayName !== undefined) target.displayName = parsed.data.displayName;
      if (parsed.data.role !== undefined) {
        target.role = parsed.data.role;
        if (parsed.data.role === 'MASTER_ADMIN') {
          target.permissions = [...ALL_PERMISSIONS];
        }
      }
      if (parsed.data.permissions !== undefined && target.role !== 'MASTER_ADMIN') {
        target.permissions = [...new Set(parsed.data.permissions)];
      }
      if (parsed.data.active !== undefined) {
        target.active = parsed.data.active;
        if (!parsed.data.active) {
          // Revoke all sessions immediately!
          db.sessions = db.sessions.filter((s) => s.userId !== target.userId);
        }
      }
      target.updatedAt = new Date().toISOString();

      appendAuditLog(db, {
        action: 'ADMIN_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'ADMIN',
        targetId: target.userId,
        summary: `Updated admin ${target.email} (role: ${target.role}, active: ${target.active}).`,
      });
      return { status: 200 as const, admin: toPublicAdminProfile(target) };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ admin: result.admin });
  });

  app.post('/api/admin/admins/:userId/revoke-sessions', requireAdmin('MANAGE_ADMINS'), async (req, res) => {
    const actor = req.authCtx!;
    if (actor.adminProfile!.role !== 'MASTER_ADMIN') {
      res.status(403).json({ error: 'Only Master Admin can revoke admin sessions.' });
      return;
    }
    const revokedCount = await withTransaction((db) => {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter((s) => s.userId !== req.params.userId);
      const count = before - db.sessions.length;
      appendAuditLog(db, {
        action: 'ADMIN_SESSIONS_REVOKED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'ADMIN',
        targetId: String(req.params.userId),
        summary: `Revoked ${count} active session(s) for admin ${req.params.userId}.`,
      });
      return count;
    });
    res.json({ revokedCount });
  });

  // Settings (Website + Permission-Gated UPI Settings)
  app.get('/api/admin/settings', requireAdmin('VIEW_OVERVIEW'), (req, res) => {
    const db = readDb();
    const canSeeUpi = hasAdminPermission(req.authCtx!.adminProfile, 'MANAGE_UPI_SETTINGS');
    const canSeeSite = hasAdminPermission(req.authCtx!.adminProfile, 'MANAGE_WEBSITE_SETTINGS');
    res.json({
      settings: db.settings,
      paymentConfigured: isUpiPaymentConfigured(db.settings),
      canManageUpi: canSeeUpi,
      canManageWebsite: canSeeSite,
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.put('/api/admin/settings/upi', requireAdmin('MANAGE_UPI_SETTINGS'), async (req, res) => {
    const parsed = upiSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid UPI settings.' });
      return;
    }
    const actor = req.authCtx!;
    const settings = await withTransaction((db) => {
      db.settings.upiId = parsed.data.upiId;
      db.settings.payeeName = parsed.data.payeeName;
      db.settings.upiNotePrefix = parsed.data.upiNotePrefix;
      db.settings.upiDeepLinkEnabled = parsed.data.upiDeepLinkEnabled;
      db.settings.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'UPI_SETTINGS_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'SETTINGS',
        targetId: 'upi',
        summary: `Updated UPI settings (UPI ID: ${db.settings.upiId || 'empty'}, Payee: ${db.settings.payeeName || 'empty'}, Ready: ${isUpiPaymentConfigured(db.settings)}).`,
      });
      return db.settings;
    });
    res.json({ settings, paymentConfigured: isUpiPaymentConfigured(settings) });
  });

  app.post('/api/admin/settings/upi/qr', requireAdmin('MANAGE_UPI_SETTINGS'), imageUpload.single('qr'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Please select a QR image file.' });
      return;
    }
    const saved = validateAndSaveImage(req.file, PUBLIC_MEDIA_DIR, 'upi-qr');
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    const actor = req.authCtx!;
    let previousQrFile: string | null = null;
    const settings = await withTransaction((db) => {
      if (db.settings.upiQrImageUrl && db.settings.upiQrImageUrl.startsWith('/media/')) {
        previousQrFile = path.basename(db.settings.upiQrImageUrl);
      }
      db.settings.upiQrImageUrl = `/media/${saved.filename}`;
      db.settings.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'UPI_QR_UPLOADED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'SETTINGS',
        targetId: 'upi-qr',
        summary: 'Uploaded or replaced UPI QR code image.',
      });
      return db.settings;
    });
    if (previousQrFile && previousQrFile !== saved.filename) {
      const oldPath = resolveSafeChildPath(PUBLIC_MEDIA_DIR, previousQrFile);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // Non-fatal cleanup error
        }
      }
    }
    res.json({ settings, paymentConfigured: isUpiPaymentConfigured(settings) });
  });

  app.delete('/api/admin/settings/upi/qr', requireAdmin('MANAGE_UPI_SETTINGS'), async (req, res) => {
    const actor = req.authCtx!;
    let previousQrFile: string | null = null;
    const settings = await withTransaction((db) => {
      if (db.settings.upiQrImageUrl && db.settings.upiQrImageUrl.startsWith('/media/')) {
        previousQrFile = path.basename(db.settings.upiQrImageUrl);
      }
      db.settings.upiQrImageUrl = null;
      db.settings.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'UPI_QR_REMOVED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'SETTINGS',
        targetId: 'upi-qr',
        summary: 'Removed UPI QR code image. Payment submissions paused until reconfigured.',
      });
      return db.settings;
    });
    if (previousQrFile) {
      const oldPath = resolveSafeChildPath(PUBLIC_MEDIA_DIR, previousQrFile);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // Non-fatal cleanup error
        }
      }
    }
    res.json({ settings, paymentConfigured: isUpiPaymentConfigured(settings) });
  });

  app.put('/api/admin/settings/website', requireAdmin('MANAGE_WEBSITE_SETTINGS'), async (req, res) => {
    const parsed = websiteSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid website settings.' });
      return;
    }
    const actor = req.authCtx!;
    const settings = await withTransaction((db) => {
      Object.assign(db.settings, parsed.data);
      db.settings.updatedAt = new Date().toISOString();
      appendAuditLog(db, {
        action: 'WEBSITE_SETTINGS_UPDATED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'SETTINGS',
        targetId: 'website',
        summary: 'Updated website branding, support contact, or policy settings.',
      });
      return db.settings;
    });
    res.json({ settings });
  });

  app.post('/api/admin/seed/clear-demo', requireAdmin('MANAGE_PRODUCTS'), async (req, res) => {
    const actor = req.authCtx!;
    if (actor.adminProfile!.role !== 'MASTER_ADMIN') {
      res.status(403).json({ error: 'Only Master Admin can remove initial seed items.' });
      return;
    }
    const removedCount = await withTransaction((db) => {
      const demoIds = db.products.filter((p) => p.isDemoSeed).map((p) => p.id);
      for (const p of db.products.filter((x) => x.isDemoSeed)) {
        // Archive if orders exist; otherwise remove from catalog
        const hasOrders = db.orders.some((o) => o.productId === p.id);
        if (hasOrders) {
          p.status = 'ARCHIVED';
          p.isDemoSeed = false;
        }
      }
      db.products = db.products.filter(
        (p) => !p.isDemoSeed || db.orders.some((o) => o.productId === p.id)
      );
      appendAuditLog(db, {
        action: 'DEMO_SEED_CLEANED',
        actorUserId: actor.user.id,
        actorEmail: actor.user.email,
        actorRole: actor.adminProfile!.role,
        targetType: 'STORE',
        targetId: 'seed',
        summary: `Cleared unpurchased seed eBooks (${demoIds.length} inspected).`,
      });
      return demoIds.length;
    });
    res.json({ removedCount });
  });

  // Audit Logs
  app.get('/api/admin/audit-logs', requireAdmin('VIEW_AUDIT_LOGS'), (_req, res) => {
    const db = readDb();
    res.json({ logs: db.auditLogs.slice(0, 300) });
  });

  // Catch unknown API routes cleanly
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global Express error handler — ensures JSON responses & prevents crashes/HTML error leaks
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded file exceeds the allowed size limit.' });
        return;
      }
      res.status(400).json({ error: err.message || 'Invalid file upload.' });
      return;
    }

    const maybeErr = err as { type?: string; status?: number; statusCode?: number; message?: string };
    if (err instanceof SyntaxError && maybeErr?.status === 400 && 'body' in (err as object)) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    if (maybeErr?.type === 'entity.too.large' || maybeErr?.status === 413) {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }

    console.error('[Server Error]', req.method, req.originalUrl, err);
    if (req.originalUrl.startsWith('/api')) {
      res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
      return;
    }
    res.status(500).send('Internal server error');
  });

  // Mount Vite middleware in development, static dist in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use((req, _res, next) => {
      if (!req.path.startsWith('/api/') && !req.path.startsWith('/media/')) {
        const match = req.url.match(/\/((?:assets|src\/assets)\/[^?#]+)(.*)/);
        if (match) {
          req.url = `/${match[1]}${match[2] || ''}`;
        }
      }
      next();
    });
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) {
        res.status(404).json({ error: 'Not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`KARN BROTHERS server running on http://localhost:${PORT}`);
  });
  server.on('error', (err) => {
    console.error('[Server Listen Error]', err);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
