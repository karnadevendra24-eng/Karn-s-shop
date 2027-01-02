import 'dotenv/config';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import helmet from 'helmet';
import multer from 'multer';
import path from 'path';
import QRCode from 'qrcode';
import {
  buildUpiUri,
  detectCartOverlaps,
  evaluateCouponForCart,
  extractPublicSettings,
  getBundlePricingSummary,
  getEffectivePriceInr,
  getProductEntitledIds,
  hasAdminPermission,
  isUpiPaymentConfigured,
  isValidUpiId,
  isValidUtr,
  normalizeCouponCode,
  normalizeProductType,
  roundCurrency,
  slugify,
} from '../src/shared/pricing.js';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  type AdminPermission,
  type AdminProfile,
  type AdminRole,
  type BundleType,
  type CouponRecord,
  type DatabaseSchema,
  type EntitlementRecord,
  type IncludedProductSummary,
  type OrderItemSnapshot,
  type OrderRecord,
  type PaymentSubmissionRecord,
  type ProductRecord,
  type ProductStatus,
  type PublicAdminProfile,
  type PublicProduct,
  type PublicUser,
  type StoreClass,
  type StoreSubject,
  type UserRecord,
} from '../src/shared/types.js';
import { generateToken, hashPassword, hashToken, makeId, sanitizeFilename, verifyPassword } from './crypto.js';
import {
  bootstrapEnvMasterAdmin,
  BUNDLED_PUBLIC_MEDIA_DIR,
  ensureDirectories,
  getLockedMasterAdminEmail,
  listOrphanFiles,
  PAYMENT_PROOFS_DIR,
  PRIVATE_PDFS_DIR,
  PUBLIC_MEDIA_DIR,
  readDb,
  withTransaction,
} from './db.js';
import { isSmtpConfigured, sendMailIfConfigured } from './mailAdapter.js';
import { createRateLimiter } from './rateLimiter.js';

const SESSION_COOKIE = 'kb_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const SAFE_MEDIA_FILE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,120}$/;

function paramStr(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val[0] || '';
  return val || '';
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') return true;
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function toPublicAdmin(profile: AdminProfile): PublicAdminProfile {
  return {
    userId: profile.userId,
    email: profile.email,
    displayName: profile.displayName,
    role: profile.role,
    permissions: profile.permissions,
    active: profile.active,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

function getActiveAdminProfile(db: DatabaseSchema, userId: string): AdminProfile | null {
  const lockedEmail = getLockedMasterAdminEmail();
  const user = db.users.find((u) => u.id === userId && u.status === 'ACTIVE');
  if (!user || user.email.trim().toLowerCase() !== lockedEmail) return null;
  return (
    db.adminProfiles.find(
      (a) =>
        a.userId === userId &&
        a.active &&
        a.role === 'MASTER_ADMIN' &&
        a.email.trim().toLowerCase() === lockedEmail
    ) || null
  );
}

function toPublicUser(db: DatabaseSchema, user: UserRecord): PublicUser {
  const adminProfile = getActiveAdminProfile(db, user.id);
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
    status: user.status,
    isAdmin: Boolean(adminProfile),
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    adminProfile: adminProfile ? toPublicAdmin(adminProfile) : null,
  };
}

function toPublicProduct(product: ProductRecord, db?: DatabaseSchema): PublicProduct {
  const productType = normalizeProductType(product);
  const includedIds =
    productType === 'BUNDLE' && Array.isArray(product.includedProductIds)
      ? Array.from(new Set(product.includedProductIds))
      : [];

  let includedProducts: IncludedProductSummary[] | undefined;
  let combinedIndividualPriceInr: number | undefined;
  let savingsInr: number | undefined;
  let discountPercent: number | undefined;

  if (productType === 'BUNDLE' && db) {
    const resolved = includedIds
      .map((id) => db.products.find((p) => p.id === id))
      .filter((p): p is ProductRecord => Boolean(p));
    includedProducts = resolved.map((p) => ({
      id: p.id,
      title: p.title,
      classId: p.classId,
      subjectId: p.subjectId,
      category: p.category,
      priceInr: p.priceInr,
      effectivePriceInr: getEffectivePriceInr(p),
      coverImageUrl: p.coverImageUrl || '',
      hasPdfFile: Boolean(p.privatePdfKey),
      status: p.status,
    }));
    const pricing = getBundlePricingSummary(getEffectivePriceInr(product), resolved);
    combinedIndividualPriceInr = pricing.combinedPriceInr;
    savingsInr = pricing.savingsInr;
    discountPercent = pricing.discountPercent;
  }

  return {
    id: product.id,
    productType,
    bundleType: productType === 'BUNDLE' ? product.bundleType || 'COMBO' : null,
    includedProductIds: includedIds,
    includedProducts,
    combinedIndividualPriceInr,
    savingsInr,
    discountPercent,
    title: product.title,
    slug: product.slug,
    subtitle: product.subtitle,
    classId: product.classId,
    subjectId: product.subjectId,
    category: product.category,
    description: product.description,
    highlights: Array.isArray(product.highlights) ? product.highlights : [],
    pageCount: product.pageCount,
    language: product.language,
    priceInr: product.priceInr,
    salePriceInr: product.salePriceInr,
    effectivePriceInr: getEffectivePriceInr(product),
    status: product.status,
    coverImageUrl: product.coverImageUrl || '',
    hasPdfFile: Boolean(product.privatePdfKey),
    pdfOriginalName: product.pdfOriginalName,
    pdfSizeBytes: product.pdfSizeBytes,
    isDemoSeed: product.isDemoSeed,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function getOwnedProductIdSet(db: DatabaseSchema, userId: string): Set<string> {
  return new Set(
    db.entitlements
      .filter((e) => e.userId === userId && e.active)
      .map((e) => e.productId)
  );
}

function buildOrderEntitledIds(db: DatabaseSchema, order: OrderRecord): string[] {
  if (Array.isArray(order.entitledProductIds) && order.entitledProductIds.length > 0) {
    return Array.from(new Set(order.entitledProductIds));
  }
  const ids: string[] = [];
  if (Array.isArray(order.items) && order.items.length > 0) {
    for (const item of order.items) {
      if (Array.isArray(item.includedProductIds) && item.includedProductIds.length > 0) {
        ids.push(...item.includedProductIds);
      } else {
        ids.push(item.productId);
      }
    }
  } else {
    const prod = db.products.find((p) => p.id === order.productId);
    if (prod) {
      ids.push(...getProductEntitledIds(prod));
    } else if (order.productId) {
      ids.push(order.productId);
    }
  }
  return Array.from(new Set(ids.filter(Boolean)));
}

function isValidBundleType(raw: unknown): raw is BundleType {
  return (
    raw === 'DUO' ||
    raw === 'TRIO' ||
    raw === 'COMBO' ||
    raw === 'COMPLETE_SET' ||
    raw === 'CUSTOM'
  );
}

function sanitizeExistingCoverUrl(raw: unknown): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.startsWith('/media/') && SAFE_MEDIA_FILE_RE.test(path.basename(value))) {
    return value;
  }
  if (value.startsWith('/src/assets/images/')) {
    return value;
  }
  return '';
}

function buildCartPayload(db: DatabaseSchema, userId: string) {
  if (!db.carts) db.carts = {};
  const rawItems = Array.isArray(db.carts[userId]) ? db.carts[userId] : [];
  const ownedSet = getOwnedProductIdSet(db, userId);
  const titleById = new Map(db.products.map((p) => [p.id, p.title]));

  const validRecords: Array<{ product: ProductRecord; addedAt: string }> = [];
  for (const entry of rawItems) {
    const prod = db.products.find((p) => p.id === entry.productId && p.status === 'PUBLISHED');
    if (prod && !validRecords.some((v) => v.product.id === prod.id)) {
      validRecords.push({ product: prod, addedAt: entry.addedAt });
    }
  }

  const overlaps = detectCartOverlaps(
    validRecords.map((v) => v.product),
    titleById
  );

  const items = validRecords.map(({ product, addedAt }) => {
    const pub = toPublicProduct(product, db);
    const entitledIds = getProductEntitledIds(product);
    const ownedIncludedIds = entitledIds.filter((id) => ownedSet.has(id));
    const alreadyOwned = entitledIds.length > 0 && ownedIncludedIds.length === entitledIds.length;
    const partiallyOwned = ownedIncludedIds.length > 0 && !alreadyOwned;
    const className = db.classes.find((c) => c.id === product.classId)?.name || 'Academic';
    return {
      productId: product.id,
      quantity: 1 as const,
      addedAt,
      product: pub,
      className,
      alreadyOwned,
      partiallyOwned,
      ownedIncludedIds,
      ownedIncludedTitles: ownedIncludedIds.map((id) => titleById.get(id) || id),
    };
  });

  const subtotalInr = roundCurrency(
    items.reduce((sum, item) => sum + item.product.effectivePriceInr, 0)
  );
  const combinedValueInr = roundCurrency(
    items.reduce(
      (sum, item) =>
        sum +
        (item.product.productType === 'BUNDLE' &&
        typeof item.product.combinedIndividualPriceInr === 'number'
          ? item.product.combinedIndividualPriceInr
          : item.product.effectivePriceInr),
      0
    )
  );
  const bundleSavingsInr = roundCurrency(Math.max(0, combinedValueInr - subtotalInr));
  const totalUniqueBookCount = new Set(
    validRecords.flatMap((v) => getProductEntitledIds(v.product))
  ).size;
  const hasOwnedItems = items.some((i) => i.alreadyOwned);
  const canCheckout = items.length > 0 && overlaps.length === 0 && !hasOwnedItems;

  return {
    items,
    overlaps,
    subtotalInr,
    combinedValueInr,
    bundleSavingsInr,
    totalUniqueBookCount,
    hasOwnedItems,
    canCheckout,
  };
}

function addAudit(
  db: DatabaseSchema,
  actor: UserRecord | null,
  action: string,
  targetType: string,
  targetId: string | null,
  summary: string,
  metadata?: Record<string, string | number | boolean | null>
): void {
  const admin = actor ? getActiveAdminProfile(db, actor.id) : null;
  db.auditLogs.unshift({
    id: makeId('aud'),
    action,
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || 'system',
    actorRole: admin?.role || (actor ? 'CUSTOMER' : 'SYSTEM'),
    targetType,
    targetId,
    summary,
    metadata,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 500) {
    db.auditLogs.length = 500;
  }
}

function resolveSessionUser(db: DatabaseSchema, req: Request): UserRecord | null {
  const rawToken = req.cookies?.[SESSION_COOKIE];
  if (typeof rawToken !== 'string' || !rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const nowMs = Date.now();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > nowMs);
  if (!session) return null;
  const user = db.users.find((u) => u.id === session.userId && u.status === 'ACTIVE');
  return user || null;
}

function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  const hdr = req.headers['x-requested-with'];
  if (hdr !== 'KarnBrothers') {
    res.status(403).json({ error: 'Invalid request origin header.' });
    return;
  }
  next();
}

function requireUser(req: Request, res: Response): { db: DatabaseSchema; user: UserRecord } | null {
  const db = readDb();
  const user = resolveSessionUser(db, req);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return null;
  }
  return { db, user };
}

function requireAdmin(
  req: Request,
  res: Response,
  permission?: AdminPermission
): { db: DatabaseSchema; user: UserRecord; admin: AdminProfile } | null {
  const ctx = requireUser(req, res);
  if (!ctx) return null;
  const admin = getActiveAdminProfile(ctx.db, ctx.user.id);
  if (!admin) {
    res.status(403).json({ error: 'Active administrator access is required.' });
    return null;
  }
  if (permission && !hasAdminPermission(admin, permission)) {
    res.status(403).json({ error: `Permission denied: ${permission} is required.` });
    return null;
  }
  return { ...ctx, admin };
}

function safeUnlink(dir: string, filename: string | null | undefined): void {
  if (!filename) return;
  const base = path.basename(filename);
  if (!SAFE_MEDIA_FILE_RE.test(base)) return;
  const full = path.join(dir, base);
  if (fs.existsSync(full)) {
    try {
      fs.unlinkSync(full);
    } catch {
      // Ignore cleanup errors
    }
  }
}

const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/x-png',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/webp',
  '',
]);

function inferImageExt(file: Express.Multer.File): string | null {
  const lowerName = (file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();
  if (!IMAGE_MIME_TYPES.has(mime) && !/\.(png|jpe?g|webp)$/.test(lowerName)) return null;
  if (mime.includes('png') || lowerName.endsWith('.png')) return '.png';
  if (mime.includes('webp') || lowerName.endsWith('.webp')) return '.webp';
  return '.jpg';
}

function isPdfFile(file: Express.Multer.File): boolean {
  const mime = (file.mimetype || '').toLowerCase();
  const lowerName = (file.originalname || '').toLowerCase();
  return mime === 'application/pdf' || mime === 'application/x-pdf' || lowerName.endsWith('.pdf');
}

function createDiskUpload(dir: string, prefix: string, maxBytes: number, extFn: (file: Express.Multer.File) => string | null) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureDirectories();
      cb(null, dir);
    },
    filename: (_req, file, cb) => {
      const ext = extFn(file) || '.bin';
      cb(null, `${prefix}-${Date.now()}-${makeId('f').slice(2, 10)}${ext}`);
    },
  });
  return multer({
    storage,
    limits: { fileSize: maxBytes },
  });
}

const imageUpload = createDiskUpload(PUBLIC_MEDIA_DIR, 'cover', 10 * 1024 * 1024, inferImageExt);
const qrUpload = createDiskUpload(PUBLIC_MEDIA_DIR, 'upi-qr', 10 * 1024 * 1024, inferImageExt);
const pdfUpload = createDiskUpload(PRIVATE_PDFS_DIR, 'ebook', 50 * 1024 * 1024, () => '.pdf');
const proofUpload = createDiskUpload(PAYMENT_PROOFS_DIR, 'proof', 5 * 1024 * 1024, inferImageExt);

function getMimeForExt(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.pdf') return 'application/pdf';
  return 'application/octet-stream';
}

function buildPublicSiteInfo(db: DatabaseSchema) {
  const publicSettings = extractPublicSettings(db.settings);
  const lockedEmail = getLockedMasterAdminEmail();
  const hasLockedMasterAdmin = db.adminProfiles.some(
    (a) => a.role === 'MASTER_ADMIN' && a.active && a.email.trim().toLowerCase() === lockedEmail
  );
  const envPasswordConfigured = Boolean((process.env.MASTER_ADMIN_PASSWORD || '').length >= 8);
  return {
    ...publicSettings,
    masterAdminSetupRequired: !hasLockedMasterAdmin && !envPasswordConfigured,
    paymentConfigured: isUpiPaymentConfigured(db.settings),
    smtpConfigured: isSmtpConfigured(),
  };
}

function handleUploadError(err: unknown, res: Response): boolean {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed size.' });
      return true;
    }
    res.status(400).json({ error: err.message });
    return true;
  }
  return false;
}

export function createApiApp(): express.Express {
  ensureDirectories();
  const bootstrapPromise = bootstrapEnvMasterAdmin().catch((err) => {
    console.error('Failed to enforce Master Admin lock on startup:', err);
  });

  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const allowedOrigins = new Set<string>(
    [
      process.env.APP_URL,
      ...(process.env.CORS_ORIGINS || '').split(','),
    ]
      .map((s) => (s || '').trim().replace(/\/+$/, ''))
      .filter((s) => /^https?:\/\//i.test(s))
  );

  app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
    await bootstrapPromise;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    const isAllowedOrigin = origin && allowedOrigins.has(origin);
    if (isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
    }
    if (req.method === 'OPTIONS') {
      res.status(isAllowedOrigin ? 204 : 403).end();
      return;
    }
    next();
  });

  const authLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 30, keyPrefix: 'auth' });
  app.use('/api', requireCsrfHeader);

  // Public media route (book covers & UPI QR image; falls back to bundled public/media on Vercel)
  app.get('/media/:filename', (req: Request, res: Response) => {
    const filename = path.basename(paramStr(req.params.filename));
    if (!SAFE_MEDIA_FILE_RE.test(filename)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }
    const primaryPath = path.join(PUBLIC_MEDIA_DIR, filename);
    const bundledPath = path.join(BUNDLED_PUBLIC_MEDIA_DIR, filename);
    const fullPath = fs.existsSync(primaryPath)
      ? primaryPath
      : fs.existsSync(bundledPath)
        ? bundledPath
        : null;
    if (!fullPath) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', getMimeForExt(filename));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(fullPath);
  });

  // Payment proof image (owner or authorized admin only)
  app.get('/api/payments/:submissionId/proof', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const subId = paramStr(req.params.submissionId);
    const sub = ctx.db.paymentSubmissions.find((s) => s.id === subId);
    if (!sub || !sub.proofImageUrl) {
      res.status(404).json({ error: 'Payment proof not found.' });
      return;
    }
    const admin = getActiveAdminProfile(ctx.db, ctx.user.id);
    const isAdminAllowed = admin && (hasAdminPermission(admin, 'VERIFY_PAYMENTS') || hasAdminPermission(admin, 'VIEW_ORDERS'));
    if (sub.userId !== ctx.user.id && !isAdminAllowed) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const subWithKey = sub as PaymentSubmissionRecord & { proofFileKey?: string };
    const filename = path.basename(subWithKey.proofFileKey || sub.proofImageUrl);
    if (!SAFE_MEDIA_FILE_RE.test(filename)) {
      res.status(404).json({ error: 'Invalid proof file.' });
      return;
    }
    const fullPath = path.join(PAYMENT_PROOFS_DIR, filename);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Proof file missing from storage.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', getMimeForExt(filename));
    res.sendFile(fullPath);
  });

  // --- PUBLIC INFO ---
  app.get('/api/public/info', (_req: Request, res: Response) => {
    const db = readDb();
    res.json(buildPublicSiteInfo(db));
  });

  // --- AUTH ---
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const db = readDb();
    const user = resolveSessionUser(db, req);
    res.json({
      authenticated: Boolean(user),
      user: user ? toPublicUser(db, user) : null,
    });
  });

  app.post('/api/auth/signup', authLimiter, async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const displayName = String(req.body?.displayName || '').trim() || email.split('@')[0] || 'Student';
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    try {
      const result = await withTransaction(async (db) => {
        if (db.users.some((u) => u.email === email)) {
          return { error: 'An account with this email already exists.', status: 409 as const };
        }
        const now = new Date().toISOString();
        const user: UserRecord = {
          id: makeId('usr'),
          email,
          displayName: displayName.slice(0, 120),
          passwordHash: await hashPassword(password),
          emailVerified: !db.settings.requireEmailVerification,
          status: 'ACTIVE',
          isAdmin: false,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        };
        db.users.push(user);

        const rawToken = generateToken(32);
        db.sessions.push({
          id: makeId('ses'),
          tokenHash: hashToken(rawToken),
          userId: user.id,
          createdAt: now,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
          lastSeenAt: now,
          userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
          ip: getClientIp(req),
        });
        addAudit(db, user, 'USER_SIGNED_UP', 'USER', user.id, `New customer account created (${email}).`);

        return {
          status: 201 as const,
          rawToken,
          user: toPublicUser(db, user),
          verificationRequired: db.settings.requireEmailVerification,
        };
      });

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.rawToken);
      res.status(201).json({
        user: result.user,
        verificationRequired: result.verificationRequired,
        message: 'Account created successfully.',
      });
    } catch {
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const requireAdminLogin = Boolean(req.body?.requireAdmin);
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    if (requireAdminLogin && email !== getLockedMasterAdminEmail()) {
      res.status(403).json({ error: 'This Admin Console is locked exclusively to the owner account.' });
      return;
    }

    try {
      const result = await withTransaction(async (db) => {
        const user = db.users.find((u) => u.email.trim().toLowerCase() === email);
        if (!user) return { status: 401 as const, error: 'Invalid email or password.' };
        if (user.status !== 'ACTIVE') {
          return { status: 403 as const, error: 'This account has been suspended. Contact support.' };
        }
        const ok = await verifyPassword(password, user.passwordHash);
        if (!ok) return { status: 401 as const, error: 'Invalid email or password.' };

        const adminProfile = getActiveAdminProfile(db, user.id);
        if (requireAdminLogin && !adminProfile) {
          return {
            status: 403 as const,
            error: 'This account does not have Master Admin access.',
          };
        }

        const now = new Date().toISOString();
        user.lastLoginAt = now;
        user.updatedAt = now;
        const rawToken = generateToken(32);
        db.sessions.push({
          id: makeId('ses'),
          tokenHash: hashToken(rawToken),
          userId: user.id,
          createdAt: now,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
          lastSeenAt: now,
          userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
          ip: getClientIp(req),
        });
        if (adminProfile) {
          addAudit(db, user, 'ADMIN_LOGIN', 'ADMIN', user.id, `Master Admin signed in (${email}).`);
        }
        return { status: 200 as const, rawToken, user: toPublicUser(db, user) };
      });

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.rawToken);
      res.json({ user: result.user });
    } catch {
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const rawToken = req.cookies?.[SESSION_COOKIE];
    if (typeof rawToken === 'string' && rawToken) {
      const tokenHash = hashToken(rawToken);
      await withTransaction((db) => {
        db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
      });
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/request-verification', authLimiter, async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const delivery = await sendMailIfConfigured({
      to: ctx.user.email,
      subject: 'Verify your KARN BROTHERS account',
      text: 'Your verification code request was received.',
    });
    res.json({
      ok: true,
      delivered: delivery.delivered,
      message: delivery.delivered
        ? 'Verification email sent.'
        : delivery.reason || 'SMTP is not configured on this server.',
    });
  });

  app.post('/api/auth/verify-email', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const updated = await withTransaction((db) => {
      const u = db.users.find((x) => x.id === ctx.user.id);
      if (!u) return null;
      u.emailVerified = true;
      u.updatedAt = new Date().toISOString();
      return toPublicUser(db, u);
    });
    res.json({ ok: true, user: updated, message: 'Email verified.' });
  });

  app.post('/api/auth/forgot-password', authLimiter, async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const delivery = await sendMailIfConfigured({
      to: email,
      subject: 'Reset your KARN BROTHERS password',
      text: 'A password reset was requested for your account.',
    });
    res.json({
      ok: true,
      smtpConfigured: isSmtpConfigured(),
      message: delivery.delivered
        ? 'If an account exists for that email, a reset link has been sent.'
        : 'SMTP email is not configured on this server yet. Please contact the store owner to reset your password.',
    });
  });

  app.post('/api/auth/reset-password', authLimiter, (_req: Request, res: Response) => {
    res.status(400).json({ error: 'Password reset tokens require SMTP email delivery to be configured.' });
  });

  app.patch('/api/profile', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const displayName = String(req.body?.displayName || '').trim().slice(0, 120);
    if (!displayName) {
      res.status(400).json({ error: 'Display name cannot be empty.' });
      return;
    }
    const updated = await withTransaction((db) => {
      const u = db.users.find((x) => x.id === ctx.user.id);
      if (!u) return null;
      u.displayName = displayName;
      u.updatedAt = new Date().toISOString();
      return toPublicUser(db, u);
    });
    res.json({ user: updated });
  });

  app.put('/api/profile', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const displayName = String(req.body?.displayName || '').trim().slice(0, 120);
    if (!displayName) {
      res.status(400).json({ error: 'Display name cannot be empty.' });
      return;
    }
    const updated = await withTransaction((db) => {
      const u = db.users.find((x) => x.id === ctx.user.id);
      if (!u) return null;
      u.displayName = displayName;
      u.updatedAt = new Date().toISOString();
      return toPublicUser(db, u);
    });
    res.json({ user: updated });
  });

  // --- ONE-TIME MASTER ADMIN CLAIM (LOCKED TO SINGLE OWNER EMAIL) ---
  app.post('/api/admin/bootstrap-claim', authLimiter, async (req: Request, res: Response) => {
    const lockedEmail = getLockedMasterAdminEmail();
    if ((process.env.MASTER_ADMIN_PASSWORD || '').length >= 8) {
      res.status(403).json({
        error: 'Master Admin account is locked via server environment configuration.',
      });
      return;
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const displayName = String(req.body?.displayName || '').trim() || 'Master Admin';
    const password = String(req.body?.password || '');
    const confirmPassword =
      req.body?.confirmPassword === undefined ? password : String(req.body.confirmPassword);

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (email !== lockedEmail) {
      res.status(403).json({
        error: 'This Admin Console is locked exclusively to the owner email address.',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'Passwords do not match.' });
      return;
    }

    const result = await withTransaction(async (db) => {
      if (
        db.adminProfiles.some(
          (a) => a.role === 'MASTER_ADMIN' && a.active && a.email.trim().toLowerCase() === lockedEmail
        )
      ) {
        return { status: 409 as const, error: 'A Master Admin account is already configured.' };
      }
      const now = new Date().toISOString();
      let user = db.users.find((u) => u.email.trim().toLowerCase() === lockedEmail);
      if (!user) {
        user = {
          id: makeId('usr'),
          email: lockedEmail,
          displayName: displayName.slice(0, 120),
          passwordHash: await hashPassword(password),
          emailVerified: true,
          status: 'ACTIVE',
          isAdmin: true,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
        };
        db.users.push(user);
      } else {
        user.email = lockedEmail;
        user.displayName = displayName.slice(0, 120);
        user.passwordHash = await hashPassword(password);
        user.isAdmin = true;
        user.status = 'ACTIVE';
        user.emailVerified = true;
        user.updatedAt = now;
        user.lastLoginAt = now;
      }

      // Single Master Admin lock: remove any other admin profiles & sessions.
      for (const u of db.users) {
        if (u.id !== user.id) u.isAdmin = false;
      }
      db.adminProfiles = [
        {
          userId: user.id,
          email: lockedEmail,
          displayName: user.displayName,
          role: 'MASTER_ADMIN',
          permissions: [...DEFAULT_ROLE_PERMISSIONS.MASTER_ADMIN],
          active: true,
          createdAt: now,
          updatedAt: now,
        },
      ];

      const rawToken = generateToken(32);
      db.sessions = [
        {
          id: makeId('ses'),
          tokenHash: hashToken(rawToken),
          userId: user.id,
          createdAt: now,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
          lastSeenAt: now,
          userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
          ip: getClientIp(req),
        },
      ];
      addAudit(db, user, 'MASTER_ADMIN_CLAIMED', 'ADMIN', user.id, `Claimed locked Master Admin account (${lockedEmail}).`);
      return { status: 201 as const, rawToken, user: toPublicUser(db, user) };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    setSessionCookie(req, res, result.rawToken);
    res.status(201).json({ user: result.user });
  });

  // --- STOREFRONT ---
  app.get('/api/store/bootstrap', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const ownedSet = getOwnedProductIdSet(ctx.db, ctx.user.id);
    const ownedProductIds = Array.from(ownedSet);
    const products = ctx.db.products
      .filter((p) => p.status === 'PUBLISHED')
      .map((p) => toPublicProduct(p, ctx.db));
    const cartCount = buildCartPayload(ctx.db, ctx.user.id).items.length;
    res.json({
      settings: extractPublicSettings(ctx.db.settings),
      classes: ctx.db.classes.filter((c) => c.enabled).sort((a, b) => a.sortOrder - b.sortOrder),
      subjects: ctx.db.subjects.filter((s) => s.enabled),
      products,
      ownedProductIds,
      cartCount,
    });
  });

  app.get('/api/store/products/:productId', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const prod = ctx.db.products.find((p) => p.id === productId && p.status === 'PUBLISHED');
    if (!prod) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const storeClass = ctx.db.classes.find((c) => c.id === prod.classId) || null;
    const subject = prod.subjectId ? ctx.db.subjects.find((s) => s.id === prod.subjectId) || null : null;
    const ownedSet = getOwnedProductIdSet(ctx.db, ctx.user.id);
    const entitledIds = getProductEntitledIds(prod);
    const ownedIncludedIds = entitledIds.filter((id) => ownedSet.has(id));
    const owned = entitledIds.length > 0 && ownedIncludedIds.length === entitledIds.length;

    const relatedBundles =
      normalizeProductType(prod) === 'EBOOK'
        ? ctx.db.products
            .filter(
              (p) =>
                p.status === 'PUBLISHED' &&
                normalizeProductType(p) === 'BUNDLE' &&
                Array.isArray(p.includedProductIds) &&
                p.includedProductIds.includes(prod.id)
            )
            .map((b) => toPublicProduct(b, ctx.db))
        : [];

    res.json({
      product: toPublicProduct(prod, ctx.db),
      storeClass,
      subject,
      owned,
      ownedIncludedIds,
      relatedBundles,
    });
  });

  // --- SHOPPING CART ---
  app.get('/api/cart', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    res.json(buildCartPayload(ctx.db, ctx.user.id));
  });

  app.post('/api/cart/items', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const productId = String(req.body?.productId || '').trim();
    if (!productId) {
      res.status(400).json({ error: 'Product ID is required.' });
      return;
    }

    const result = await withTransaction((db) => {
      if (!db.carts) db.carts = {};
      const prod = db.products.find((p) => p.id === productId && p.status === 'PUBLISHED');
      if (!prod) {
        return { status: 404 as const, error: 'This eBook or bundle is not available.' };
      }

      const ownedSet = getOwnedProductIdSet(db, ctx.user.id);
      const entitledIds = getProductEntitledIds(prod);
      if (entitledIds.length > 0 && entitledIds.every((id) => ownedSet.has(id))) {
        return {
          status: 409 as const,
          error:
            normalizeProductType(prod) === 'BUNDLE'
              ? 'You already own every eBook included in this bundle in My Library.'
              : 'You already own this eBook in My Library.',
        };
      }

      const existing = Array.isArray(db.carts[ctx.user.id]) ? db.carts[ctx.user.id] : [];
      if (existing.some((i) => i.productId === productId)) {
        const cart = buildCartPayload(db, ctx.user.id);
        return {
          status: 200 as const,
          alreadyInCart: true,
          message: 'This item is already in your cart (quantity is limited to 1 for digital editions).',
          cart,
        };
      }

      db.carts[ctx.user.id] = [
        ...existing,
        { productId, quantity: 1, addedAt: new Date().toISOString() },
      ];
      const cart = buildCartPayload(db, ctx.user.id);
      const hasNewOverlap = cart.overlaps.some(
        (o) => o.sourceProductId === productId || o.conflictingProductId === productId
      );
      return {
        status: 201 as const,
        alreadyInCart: false,
        hasOverlap: hasNewOverlap,
        message: hasNewOverlap
          ? `Added "${prod.title}" to cart. Overlap detected — please review your cart before checkout.`
          : `Added "${prod.title}" to your cart.`,
        cart,
      };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(result.status).json({
      alreadyInCart: result.alreadyInCart,
      hasOverlap: Boolean('hasOverlap' in result && result.hasOverlap),
      message: result.message,
      cart: result.cart,
    });
  });

  app.delete('/api/cart/items/:productId', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const cart = await withTransaction((db) => {
      if (!db.carts) db.carts = {};
      const existing = Array.isArray(db.carts[ctx.user.id]) ? db.carts[ctx.user.id] : [];
      db.carts[ctx.user.id] = existing.filter((i) => i.productId !== productId);
      return buildCartPayload(db, ctx.user.id);
    });
    res.json({ cart });
  });

  app.post('/api/cart/resolve-overlap', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const removeIds = Array.isArray(req.body?.removeProductIds)
      ? req.body.removeProductIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
      : [];
    if (removeIds.length === 0) {
      res.status(400).json({ error: 'Specify at least one overlapping item to remove.' });
      return;
    }
    const removeSet = new Set(removeIds);
    const cart = await withTransaction((db) => {
      if (!db.carts) db.carts = {};
      const existing = Array.isArray(db.carts[ctx.user.id]) ? db.carts[ctx.user.id] : [];
      db.carts[ctx.user.id] = existing.filter((i) => !removeSet.has(i.productId));
      return buildCartPayload(db, ctx.user.id);
    });
    res.json({ cart });
  });

  app.delete('/api/cart', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const cart = await withTransaction((db) => {
      if (!db.carts) db.carts = {};
      db.carts[ctx.user.id] = [];
      return buildCartPayload(db, ctx.user.id);
    });
    res.json({ cart });
  });

  app.post('/api/store/coupons/preview', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const code = normalizeCouponCode(String(req.body?.couponCode || ''));
    const rawIds: string[] = Array.isArray(req.body?.productIds)
      ? Array.from(new Set(req.body.productIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)))
      : req.body?.productId
        ? [String(req.body.productId).trim()]
        : [];
    if (rawIds.length === 0) {
      res.status(400).json({ error: 'Please select at least one eBook or bundle.' });
      return;
    }
    const products = rawIds
      .map((id) => ctx.db.products.find((p) => p.id === id && p.status === 'PUBLISHED'))
      .filter((p): p is ProductRecord => Boolean(p));
    if (products.length !== rawIds.length) {
      res.status(404).json({ error: 'One or more selected items are unavailable.' });
      return;
    }
    const coupon = ctx.db.coupons.find((c) => c.code === code);
    if (!coupon) {
      res.status(404).json({ error: 'Coupon code not found.' });
      return;
    }
    const usedByUser = ctx.db.couponRedemptions.filter(
      (r) => r.couponId === coupon.id && r.userId === ctx.user.id
    ).length;
    const evaluation = evaluateCouponForCart({
      coupon,
      items: products,
      customerRedemptionCount: usedByUser,
    });
    if (!evaluation.valid) {
      res.status(400).json({ error: evaluation.reason || 'Coupon is not valid for this order.' });
      return;
    }
    res.json({
      valid: true,
      couponCode: coupon.code,
      description: coupon.description,
      subtotalInr: evaluation.subtotalInr,
      discountInr: evaluation.discountInr,
      finalAmountInr: evaluation.finalAmountInr,
    });
  });

  // --- CUSTOMER ORDERS & LIBRARY ---
  app.get('/api/orders', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const orders = ctx.db.orders
      .filter((o) => o.userId === ctx.user.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    res.json({ orders });
  });

  app.post('/api/orders', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const fromCart = Boolean(req.body?.fromCart);
    const rawIds: string[] = Array.isArray(req.body?.productIds)
      ? Array.from(new Set(req.body.productIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)))
      : req.body?.productId
        ? [String(req.body.productId).trim()]
        : [];
    const rawCoupon = req.body?.couponCode ? normalizeCouponCode(String(req.body.couponCode)) : '';

    const result = await withTransaction((db) => {
      if (!isUpiPaymentConfigured(db.settings)) {
        return {
          status: 503 as const,
          error: 'Payment setup pending. Please check back once UPI details are configured.',
        };
      }

      const targetIds = fromCart
        ? Array.from(new Set((db.carts?.[ctx.user.id] || []).map((i) => i.productId)))
        : rawIds;

      if (targetIds.length === 0) {
        return { status: 400 as const, error: 'Your cart is empty. Add an eBook or bundle before checkout.' };
      }

      const selectedProducts = targetIds
        .map((id) => db.products.find((p) => p.id === id && p.status === 'PUBLISHED'))
        .filter((p): p is ProductRecord => Boolean(p));

      if (selectedProducts.length !== targetIds.length) {
        return { status: 404 as const, error: 'One or more selected eBooks or bundles are no longer available.' };
      }

      const titleById = new Map(db.products.map((p) => [p.id, p.title]));
      const overlaps = detectCartOverlaps(selectedProducts, titleById);
      if (overlaps.length > 0) {
        return {
          status: 409 as const,
          error: overlaps[0].message,
          overlaps,
        };
      }

      const ownedSet = getOwnedProductIdSet(db, ctx.user.id);
      const fullyOwned = selectedProducts.find((p) => {
        const ids = getProductEntitledIds(p);
        return ids.length > 0 && ids.every((id) => ownedSet.has(id));
      });
      if (fullyOwned) {
        return {
          status: 409 as const,
          error: `"${fullyOwned.title}" is already unlocked in your My Library.`,
        };
      }

      const orderItems: OrderItemSnapshot[] = selectedProducts.map((p) => {
        const pType = normalizeProductType(p);
        const includedIds = getProductEntitledIds(p);
        const includedProducts =
          pType === 'BUNDLE'
            ? includedIds
                .map((id) => db.products.find((x) => x.id === id))
                .filter((x): x is ProductRecord => Boolean(x))
            : [];
        return {
          productId: p.id,
          title: p.title,
          productType: pType,
          bundleType: pType === 'BUNDLE' ? p.bundleType || 'COMBO' : null,
          classId: p.classId,
          unitPriceInr: getEffectivePriceInr(p),
          originalCombinedPriceInr:
            pType === 'BUNDLE'
              ? getBundlePricingSummary(getEffectivePriceInr(p), includedProducts).combinedPriceInr
              : undefined,
          quantity: 1,
          includedProductIds: includedIds,
          includedTitles:
            pType === 'BUNDLE' ? includedIds.map((id) => titleById.get(id) || id) : undefined,
        };
      });

      const entitledProductIds = Array.from(
        new Set(orderItems.flatMap((i) => i.includedProductIds))
      );

      const subtotalInr = roundCurrency(
        orderItems.reduce((sum, item) => sum + item.unitPriceInr, 0)
      );
      let discountInr = 0;
      let couponId: string | null = null;
      let couponCode: string | null = null;

      if (rawCoupon) {
        const coupon = db.coupons.find((c) => c.code === rawCoupon);
        if (!coupon) return { status: 400 as const, error: 'Coupon code not found.' };
        const usedByUser = db.couponRedemptions.filter(
          (r) => r.couponId === coupon.id && r.userId === ctx.user.id
        ).length;
        const ev = evaluateCouponForCart({
          coupon,
          items: selectedProducts,
          customerRedemptionCount: usedByUser,
        });
        if (!ev.valid) return { status: 400 as const, error: ev.reason || 'Invalid coupon code.' };
        discountInr = ev.discountInr;
        couponId = coupon.id;
        couponCode = coupon.code;
        coupon.usedCount += 1;
        coupon.updatedAt = new Date().toISOString();
      }

      const now = new Date().toISOString();
      db.meta.orderSequence = (db.meta.orderSequence || 1000) + 1;
      const orderRef = `KB-${new Date().getFullYear()}-${db.meta.orderSequence}`;
      const primaryProduct = selectedProducts[0];
      const orderTitle =
        selectedProducts.length === 1
          ? primaryProduct.title
          : `${primaryProduct.title} + ${selectedProducts.length - 1} more item${selectedProducts.length - 1 === 1 ? '' : 's'}`;

      const order: OrderRecord = {
        id: makeId('ord'),
        orderRef,
        userId: ctx.user.id,
        userEmail: ctx.user.email,
        productId: primaryProduct.id,
        productTitle: orderTitle,
        classId: primaryProduct.classId,
        items: orderItems,
        entitledProductIds,
        subtotalInr,
        discountInr,
        finalAmountInr: roundCurrency(Math.max(0, subtotalInr - discountInr)),
        couponId,
        couponCode,
        status: 'AWAITING_PAYMENT',
        paymentProvider: 'MANUAL_UPI',
        latestUtr: null,
        latestSubmissionId: null,
        adminNote: null,
        supportStatus: 'OPEN',
        supportNote: null,
        createdAt: now,
        updatedAt: now,
        paidAt: null,
      };
      db.orders.unshift(order);

      if (couponId && couponCode) {
        db.couponRedemptions.push({
          id: makeId('crd'),
          couponId,
          couponCode,
          userId: ctx.user.id,
          orderId: order.id,
          discountInr,
          createdAt: now,
        });
      }

      if (fromCart && db.carts) {
        db.carts[ctx.user.id] = [];
      }

      addAudit(
        db,
        ctx.user,
        'ORDER_CREATED',
        'ORDER',
        order.id,
        `Created order ${orderRef} (${orderItems.length} item(s), ${entitledProductIds.length} eBook(s)) for ₹${order.finalAmountInr}.`
      );
      return { status: 201 as const, order };
    });

    if ('error' in result) {
      res.status(result.status).json({
        error: result.error,
        ...('overlaps' in result && result.overlaps ? { overlaps: result.overlaps } : {}),
      });
      return;
    }
    res.status(201).json({ order: result.order });
  });

  app.get('/api/orders/:orderId', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const orderId = paramStr(req.params.orderId);
    const order = ctx.db.orders.find((o) => o.id === orderId && o.userId === ctx.user.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const submissions = ctx.db.paymentSubmissions
      .filter((s) => s.orderId === order.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const productRec = ctx.db.products.find((p) => p.id === order.productId) || null;
    const entitledIds = buildOrderEntitledIds(ctx.db, order);
    const ownedSet = getOwnedProductIdSet(ctx.db, ctx.user.id);
    const hasEntitlement =
      entitledIds.length > 0 && entitledIds.every((id) => ownedSet.has(id));
    const paymentConfigured = isUpiPaymentConfigured(ctx.db.settings);
    const upiUri = paymentConfigured
      ? buildUpiUri({
          upiId: ctx.db.settings.upiId,
          payeeName: ctx.db.settings.payeeName,
          amountInr: order.finalAmountInr,
          orderRef: order.orderRef,
          notePrefix: ctx.db.settings.upiNotePrefix,
        })
      : null;

    let generatedQrDataUrl: string | null = null;
    if (paymentConfigured && upiUri) {
      try {
        generatedQrDataUrl = await QRCode.toDataURL(upiUri, { margin: 1, width: 280 });
      } catch {
        generatedQrDataUrl = null;
      }
    }

    res.json({
      order,
      submissions,
      product: productRec ? toPublicProduct(productRec, ctx.db) : null,
      hasEntitlement,
      paymentConfig: {
        paymentConfigured,
        upiId: paymentConfigured ? ctx.db.settings.upiId : '',
        payeeName: paymentConfigured ? ctx.db.settings.payeeName : '',
        upiQrImageUrl: paymentConfigured ? ctx.db.settings.upiQrImageUrl : null,
        generatedQrDataUrl,
        upiUri,
        upiDeepLinkEnabled: ctx.db.settings.upiDeepLinkEnabled,
        supportEmail: ctx.db.settings.supportEmail,
        supportPhone: ctx.db.settings.supportPhone,
        supportHours: ctx.db.settings.supportHours,
      },
    });
  });

  app.post('/api/orders/:orderId/submit-utr', (req: Request, res: Response) => {
    proofUpload.single('proofImage')(req, res, async (uploadErr) => {
      if (handleUploadError(uploadErr, res)) return;
      const ctx = requireUser(req, res);
      if (!ctx) {
        if (req.file) safeUnlink(PAYMENT_PROOFS_DIR, req.file.filename);
        return;
      }
      const orderId = paramStr(req.params.orderId);
      const utr = String(req.body?.utr || '').trim().replace(/\s+/g, '');
      const payerNote = String(req.body?.payerNote || '').trim().slice(0, 300);

      if (!isValidUtr(utr)) {
        if (req.file) safeUnlink(PAYMENT_PROOFS_DIR, req.file.filename);
        res.status(400).json({ error: 'Please enter a valid UTR / transaction reference (6–32 letters or digits).' });
        return;
      }
      if (req.file && !inferImageExt(req.file)) {
        safeUnlink(PAYMENT_PROOFS_DIR, req.file.filename);
        res.status(400).json({ error: 'Only PNG, JPG, JPEG, or WebP screenshots are accepted.' });
        return;
      }

      const result = await withTransaction((db) => {
        if (!isUpiPaymentConfigured(db.settings)) {
          return { status: 503 as const, error: 'Payment setup pending.' };
        }
        const order = db.orders.find((o) => o.id === orderId && o.userId === ctx.user.id);
        if (!order) return { status: 404 as const, error: 'Order not found.' };
        if (order.status === 'PAID') return { status: 409 as const, error: 'Order is already verified and paid.' };

        const now = new Date().toISOString();
        const sub: PaymentSubmissionRecord = {
          id: makeId('pay'),
          orderId: order.id,
          orderRef: order.orderRef,
          userId: ctx.user.id,
          userEmail: ctx.user.email,
          productId: order.productId,
          productTitle: order.productTitle,
          amountInr: order.finalAmountInr,
          utr,
          payerNote,
          proofImageUrl: null,
          proofOriginalName: req.file ? sanitizeFilename(req.file.originalname) : null,
          status: 'PENDING_VERIFICATION',
          decisionNote: null,
          reviewedByUserId: null,
          reviewedByEmail: null,
          reviewedAt: null,
          createdAt: now,
        };
        if (req.file) {
          sub.proofImageUrl = `/api/payments/${sub.id}/proof`;
          (sub as PaymentSubmissionRecord & { proofFileKey?: string }).proofFileKey = req.file.filename;
        }
        db.paymentSubmissions.unshift(sub);
        order.status = 'PENDING_VERIFICATION';
        order.latestUtr = utr;
        order.latestSubmissionId = sub.id;
        order.updatedAt = now;
        addAudit(db, ctx.user, 'UTR_SUBMITTED', 'PAYMENT', sub.id, `Customer submitted UTR ${utr} for ${order.orderRef}.`);
        return { status: 201 as const, order, submission: sub };
      });

      if ('error' in result) {
        if (req.file) safeUnlink(PAYMENT_PROOFS_DIR, req.file.filename);
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json({ order: result.order, submission: result.submission });
    });
  });

  app.get('/api/library', (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const seenProductIds = new Set<string>();
    const items = ctx.db.entitlements
      .filter((e) => e.userId === ctx.user.id && e.active)
      .map((entitlement) => {
        if (seenProductIds.has(entitlement.productId)) return null;
        const product = ctx.db.products.find((p) => p.id === entitlement.productId);
        if (!product || normalizeProductType(product) === 'BUNDLE') return null;
        seenProductIds.add(product.id);
        const logs = ctx.db.downloadLogs.filter((l) => l.entitlementId === entitlement.id);
        return {
          entitlement,
          product: toPublicProduct(product, ctx.db),
          downloadCount: logs.length,
          lastDownloadedAt: logs[0]?.createdAt || null,
        };
      })
      .filter(Boolean);
    res.json({ items });
  });

  app.get('/api/library/:productId/download', async (req: Request, res: Response) => {
    const ctx = requireUser(req, res);
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const ent = ctx.db.entitlements.find(
      (e) => e.userId === ctx.user.id && e.productId === productId && e.active
    );
    if (!ent) {
      res.status(403).json({ error: 'You do not have an active approved entitlement for this eBook.' });
      return;
    }
    const product = ctx.db.products.find((p) => p.id === productId);
    if (!product || !product.privatePdfKey) {
      res.status(404).json({ error: 'The PDF file has not been uploaded for this eBook yet. Please ask the admin to upload it.' });
      return;
    }
    const safeKey = path.basename(product.privatePdfKey);
    const fullPath = path.join(PRIVATE_PDFS_DIR, safeKey);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'The PDF file is missing from server storage. Please contact support.' });
      return;
    }

    await withTransaction((db) => {
      db.downloadLogs.unshift({
        id: makeId('dl'),
        userId: ctx.user.id,
        productId: product.id,
        entitlementId: ent.id,
        ip: getClientIp(req),
        createdAt: new Date().toISOString(),
      });
    });

    const downloadName = sanitizeFilename(product.pdfOriginalName || `${product.slug}.pdf`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.sendFile(fullPath);
  });

  // --- ADMIN OVERVIEW ---
  app.get('/api/admin/overview', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VIEW_OVERVIEW');
    if (!ctx) return;
    const { db } = ctx;
    const paidOrders = db.orders.filter((o) => o.status === 'PAID');
    const pendingSubmissions = db.paymentSubmissions
      .filter((s) => s.status === 'PENDING_VERIFICATION')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const couponUsage = db.coupons.map((c) => {
      const redemptions = db.couponRedemptions.filter((r) => r.couponId === c.id);
      return {
        id: c.id,
        code: c.code,
        usedCount: c.usedCount,
        totalUsageLimit: c.totalUsageLimit,
        active: c.active,
        totalDiscountInr: redemptions.reduce((sum, r) => sum + r.discountInr, 0),
      };
    });

    const bundleProducts = db.products.filter((p) => normalizeProductType(p) === 'BUNDLE');
    const bundleOrders = db.orders.filter((o) => {
      if (Array.isArray(o.items) && o.items.some((i) => i.productType === 'BUNDLE')) return true;
      const p = db.products.find((x) => x.id === o.productId);
      return p ? normalizeProductType(p) === 'BUNDLE' : false;
    });

    res.json({
      metrics: {
        totalOrders: db.orders.length,
        paidOrdersCount: paidOrders.length,
        pendingVerificationCount: pendingSubmissions.length,
        publishedProductsCount: db.products.filter(
          (p) => p.status === 'PUBLISHED' && normalizeProductType(p) === 'EBOOK'
        ).length,
        publishedBundlesCount: bundleProducts.filter((p) => p.status === 'PUBLISHED').length,
        bundleOrdersCount: bundleOrders.length,
        bundleRevenueInr: bundleOrders
          .filter((o) => o.status === 'PAID')
          .reduce((sum, o) => sum + o.finalAmountInr, 0),
        totalCustomersCount: db.users.filter((u) => !getActiveAdminProfile(db, u.id)).length,
        confirmedRevenueInr: paidOrders.reduce((sum, o) => sum + o.finalAmountInr, 0),
        pendingAmountNotRevenueInr: pendingSubmissions.reduce((sum, s) => sum + s.amountInr, 0),
      },
      couponUsage,
      recentAuditLogs: db.auditLogs.slice(0, 12),
      recentOrders: db.orders.slice(0, 10),
      pendingSubmissions: pendingSubmissions.slice(0, 10),
    });
  });

  // --- ADMIN PRODUCTS ---
  app.get('/api/admin/products', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const { db } = ctx;
    const products = db.products
      .filter((p) => normalizeProductType(p) === 'EBOOK')
      .map((p) => {
        const ordersCount = db.orders.filter(
          (o) =>
            o.productId === p.id ||
            (Array.isArray(o.items) && o.items.some((i) => i.productId === p.id)) ||
            (Array.isArray(o.entitledProductIds) && o.entitledProductIds.includes(p.id))
        ).length;
        const entitlementsCount = db.entitlements.filter((e) => e.productId === p.id).length;
        const usedInBundles = db.products.filter(
          (b) =>
            normalizeProductType(b) === 'BUNDLE' &&
            Array.isArray(b.includedProductIds) &&
            b.includedProductIds.includes(p.id)
        );
        return {
          ...toPublicProduct(p, db),
          ordersCount,
          entitlementsCount,
          bundleCount: usedInBundles.length,
          usedInBundleTitles: usedInBundles.map((b) => b.title),
          canDelete: ordersCount === 0 && entitlementsCount === 0 && usedInBundles.length === 0,
        };
      });
    const { orphanMedia, orphanPdfs } = listOrphanFiles(db);
    res.json({
      products,
      classes: db.classes.sort((a, b) => a.sortOrder - b.sortOrder),
      subjects: db.subjects,
      orphanFilesCount: orphanMedia.length + orphanPdfs.length,
    });
  });

  app.post('/api/admin/products', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const title = String(req.body?.title || '').trim();
    if (!title) {
      res.status(400).json({ error: 'eBook title is required.' });
      return;
    }
    const statusRaw = String(req.body?.status || 'DRAFT');
    const status: ProductStatus =
      statusRaw === 'PUBLISHED' || statusRaw === 'ARCHIVED' ? statusRaw : 'DRAFT';

    const created = await withTransaction((db) => {
      const now = new Date().toISOString();
      const prod: ProductRecord = {
        id: makeId('prd'),
        productType: 'EBOOK',
        bundleType: null,
        includedProductIds: [],
        title: title.slice(0, 180),
        slug: slugify(title) || makeId('book'),
        subtitle: String(req.body?.subtitle || '').trim().slice(0, 240),
        classId: String(req.body?.classId || db.classes[0]?.id || 'class-9'),
        subjectId: req.body?.subjectId || null,
        category: String(req.body?.category || 'Notes').trim().slice(0, 80),
        description: String(req.body?.description || '').trim().slice(0, 4000),
        highlights: Array.isArray(req.body?.highlights) ? req.body.highlights : [],
        pageCount: req.body?.pageCount ? Number(req.body.pageCount) : null,
        language: String(req.body?.language || 'English').trim().slice(0, 40),
        priceInr: Math.max(0, Number(req.body?.priceInr || 0)),
        salePriceInr:
          req.body?.salePriceInr === null || req.body?.salePriceInr === '' || req.body?.salePriceInr === undefined
            ? null
            : Math.max(0, Number(req.body.salePriceInr)),
        status,
        coverImageUrl: '',
        privatePdfKey: null,
        pdfOriginalName: null,
        pdfSizeBytes: null,
        isDemoSeed: false,
        createdAt: now,
        updatedAt: now,
      };
      db.products.unshift(prod);
      addAudit(db, ctx.user, 'PRODUCT_CREATED', 'PRODUCT', prod.id, `Created eBook "${prod.title}".`);
      return toPublicProduct(prod, db);
    });

    res.status(201).json({ product: created });
  });

  app.patch('/api/admin/products/:productId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const updated = await withTransaction((db) => {
      const prod = db.products.find((p) => p.id === productId);
      if (!prod) return null;
      if (req.body?.title !== undefined) prod.title = String(req.body.title).trim().slice(0, 180);
      if (req.body?.subtitle !== undefined) prod.subtitle = String(req.body.subtitle).trim().slice(0, 240);
      if (req.body?.classId !== undefined) prod.classId = String(req.body.classId);
      if (req.body?.subjectId !== undefined) prod.subjectId = req.body.subjectId || null;
      if (req.body?.category !== undefined) prod.category = String(req.body.category).trim().slice(0, 80);
      if (req.body?.description !== undefined) prod.description = String(req.body.description).trim().slice(0, 4000);
      if (Array.isArray(req.body?.highlights)) prod.highlights = req.body.highlights;
      if (req.body?.pageCount !== undefined) prod.pageCount = req.body.pageCount ? Number(req.body.pageCount) : null;
      if (req.body?.language !== undefined) prod.language = String(req.body.language).trim().slice(0, 40);
      if (req.body?.priceInr !== undefined) prod.priceInr = Math.max(0, Number(req.body.priceInr));
      if (req.body?.salePriceInr !== undefined) {
        prod.salePriceInr =
          req.body.salePriceInr === null || req.body.salePriceInr === ''
            ? null
            : Math.max(0, Number(req.body.salePriceInr));
      }
      if (req.body?.status === 'DRAFT' || req.body?.status === 'PUBLISHED' || req.body?.status === 'ARCHIVED') {
        prod.status = req.body.status;
      }
      prod.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'PRODUCT_UPDATED', 'PRODUCT', prod.id, `Updated eBook "${prod.title}" (${prod.status}).`);
      return toPublicProduct(prod, db);
    });
    if (!updated) {
      res.status(404).json({ error: 'eBook not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.post('/api/admin/products/:productId/cover', (req: Request, res: Response) => {
    imageUpload.single('cover')(req, res, async (uploadErr) => {
      if (handleUploadError(uploadErr, res)) return;
      const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
      if (!ctx) {
        if (req.file) safeUnlink(PUBLIC_MEDIA_DIR, req.file.filename);
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select a PNG, JPG, JPEG, or WebP cover image.' });
        return;
      }
      if (!inferImageExt(req.file)) {
        safeUnlink(PUBLIC_MEDIA_DIR, req.file.filename);
        res.status(400).json({ error: 'Invalid cover image format. Use PNG, JPG, JPEG, or WebP.' });
        return;
      }
      const productId = paramStr(req.params.productId);
      const updated = await withTransaction((db) => {
        const prod = db.products.find((p) => p.id === productId);
        if (!prod) return null;
        const oldUrl = prod.coverImageUrl;
        prod.coverImageUrl = `/media/${req.file!.filename}`;
        prod.updatedAt = new Date().toISOString();
        if (oldUrl && oldUrl.startsWith('/media/') && !db.products.some((other) => other.id !== prod.id && other.coverImageUrl === oldUrl)) {
          safeUnlink(PUBLIC_MEDIA_DIR, path.basename(oldUrl));
        }
        addAudit(db, ctx.user, 'PRODUCT_COVER_UPLOADED', 'PRODUCT', prod.id, `Uploaded cover for "${prod.title}".`);
        return toPublicProduct(prod, db);
      });
      if (!updated) {
        safeUnlink(PUBLIC_MEDIA_DIR, req.file.filename);
        res.status(404).json({ error: 'eBook not found.' });
        return;
      }
      res.json({ product: updated, coverImageUrl: updated.coverImageUrl });
    });
  });

  app.delete('/api/admin/products/:productId/cover', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const updated = await withTransaction((db) => {
      const prod = db.products.find((p) => p.id === productId);
      if (!prod) return null;
      const oldUrl = prod.coverImageUrl;
      prod.coverImageUrl = '';
      prod.updatedAt = new Date().toISOString();
      if (oldUrl && oldUrl.startsWith('/media/') && !db.products.some((other) => other.id !== prod.id && other.coverImageUrl === oldUrl)) {
        safeUnlink(PUBLIC_MEDIA_DIR, path.basename(oldUrl));
      }
      addAudit(db, ctx.user, 'PRODUCT_COVER_REMOVED', 'PRODUCT', prod.id, `Removed cover for "${prod.title}".`);
      return toPublicProduct(prod, db);
    });
    if (!updated) {
      res.status(404).json({ error: 'eBook not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.post('/api/admin/products/:productId/pdf', (req: Request, res: Response) => {
    pdfUpload.single('pdf')(req, res, async (uploadErr) => {
      if (handleUploadError(uploadErr, res)) return;
      const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
      if (!ctx) {
        if (req.file) safeUnlink(PRIVATE_PDFS_DIR, req.file.filename);
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select a PDF file.' });
        return;
      }
      if (!isPdfFile(req.file)) {
        safeUnlink(PRIVATE_PDFS_DIR, req.file.filename);
        res.status(400).json({ error: 'Only PDF files are accepted.' });
        return;
      }
      const productId = paramStr(req.params.productId);
      const updated = await withTransaction((db) => {
        const prod = db.products.find((p) => p.id === productId);
        if (!prod) return null;
        const oldPdf = prod.privatePdfKey;
        prod.privatePdfKey = req.file!.filename;
        prod.pdfOriginalName = sanitizeFilename(req.file!.originalname);
        prod.pdfSizeBytes = req.file!.size;
        prod.updatedAt = new Date().toISOString();
        if (oldPdf) {
          safeUnlink(PRIVATE_PDFS_DIR, oldPdf);
        }
        addAudit(db, ctx.user, 'PRODUCT_PDF_UPLOADED', 'PRODUCT', prod.id, `Uploaded PDF for "${prod.title}".`);
        return toPublicProduct(prod, db);
      });
      if (!updated) {
        safeUnlink(PRIVATE_PDFS_DIR, req.file.filename);
        res.status(404).json({ error: 'eBook not found.' });
        return;
      }
      res.json({ product: updated });
    });
  });

  app.post('/api/admin/products/:productId/archive', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const updated = await withTransaction((db) => {
      const prod = db.products.find((p) => p.id === productId);
      if (!prod) return null;
      prod.status = 'ARCHIVED';
      prod.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'PRODUCT_ARCHIVED', 'PRODUCT', prod.id, `Archived eBook "${prod.title}".`);
      return toPublicProduct(prod, db);
    });
    if (!updated) {
      res.status(404).json({ error: 'eBook not found.' });
      return;
    }
    res.json({ product: updated });
  });

  app.delete('/api/admin/products/:productId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const productId = paramStr(req.params.productId);
    const result = await withTransaction((db) => {
      const prod = db.products.find((p) => p.id === productId);
      if (!prod) return { status: 404 as const, error: 'Product not found.' };
      const hasOrders = db.orders.some(
        (o) =>
          o.productId === prod.id ||
          (Array.isArray(o.items) && o.items.some((i) => i.productId === prod.id)) ||
          (Array.isArray(o.entitledProductIds) && o.entitledProductIds.includes(prod.id))
      );
      const hasEnts = db.entitlements.some((e) => e.productId === prod.id);
      const isBundle = normalizeProductType(prod) === 'BUNDLE';
      const usedInBundle = !isBundle
        ? db.products.find(
            (b) =>
              normalizeProductType(b) === 'BUNDLE' &&
              Array.isArray(b.includedProductIds) &&
              b.includedProductIds.includes(prod.id)
          )
        : undefined;
      if (usedInBundle) {
        return {
          status: 409 as const,
          error: `This eBook is included in bundle "${usedInBundle.title}". Remove it from the bundle or archive it instead.`,
        };
      }
      if (hasOrders || hasEnts) {
        return {
          status: 409 as const,
          error: 'Cannot delete a product that has orders or customer entitlements. Archive it instead.',
        };
      }
      db.products = db.products.filter((p) => p.id !== prod.id);
      const coverStillUsed =
        prod.coverImageUrl?.startsWith('/media/') &&
        db.products.some((other) => other.coverImageUrl === prod.coverImageUrl);
      if (prod.coverImageUrl?.startsWith('/media/') && !coverStillUsed) {
        safeUnlink(PUBLIC_MEDIA_DIR, path.basename(prod.coverImageUrl));
      }
      if (!isBundle && prod.privatePdfKey) {
        safeUnlink(PRIVATE_PDFS_DIR, prod.privatePdfKey);
      }
      addAudit(
        db,
        ctx.user,
        isBundle ? 'BUNDLE_DELETED' : 'PRODUCT_DELETED',
        isBundle ? 'BUNDLE' : 'PRODUCT',
        prod.id,
        `Deleted ${isBundle ? 'bundle' : 'eBook'} "${prod.title}".`
      );
      return { status: 200 as const, deletedId: prod.id };
    });
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ deletedId: result.deletedId });
  });

  // --- ADMIN COMBOS & BUNDLES ---
  app.get('/api/admin/bundles', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const { db } = ctx;
    const ebooks = db.products
      .filter((p) => normalizeProductType(p) === 'EBOOK' && p.status !== 'ARCHIVED')
      .map((p) => toPublicProduct(p, db));

    const bundles = db.products
      .filter((p) => normalizeProductType(p) === 'BUNDLE')
      .map((b) => {
        const matchingOrders = db.orders.filter(
          (o) =>
            o.productId === b.id ||
            (Array.isArray(o.items) && o.items.some((i) => i.productId === b.id))
        );
        const paidOrders = matchingOrders.filter((o) => o.status === 'PAID');
        const revenueInr = roundCurrency(
          paidOrders.reduce((sum, o) => {
            if (Array.isArray(o.items)) {
              const item = o.items.find((i) => i.productId === b.id);
              return sum + (item ? item.unitPriceInr : 0);
            }
            return sum + o.finalAmountInr;
          }, 0)
        );
        const pendingOrdersCount = matchingOrders.filter(
          (o) => o.status === 'PENDING_VERIFICATION'
        ).length;
        return {
          ...toPublicProduct(b, db),
          ordersCount: matchingOrders.length,
          paidOrdersCount: paidOrders.length,
          pendingOrdersCount,
          revenueInr,
          canDelete: matchingOrders.length === 0,
        };
      });

    const summary = {
      totalBundles: bundles.length,
      publishedBundles: bundles.filter((b) => b.status === 'PUBLISHED').length,
      totalBundleOrders: bundles.reduce((s, b) => s + b.ordersCount, 0),
      totalBundleRevenueInr: roundCurrency(bundles.reduce((s, b) => s + b.revenueInr, 0)),
    };

    res.json({
      bundles,
      ebooks,
      classes: db.classes.sort((a, b) => a.sortOrder - b.sortOrder),
      summary,
    });
  });

  app.post('/api/admin/bundles', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;

    const title = String(req.body?.title || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Bundle name is required.' });
      return;
    }
    const bundleType: BundleType = isValidBundleType(req.body?.bundleType)
      ? req.body.bundleType
      : 'COMBO';
    const rawIncluded: string[] = Array.isArray(req.body?.includedProductIds)
      ? Array.from(new Set(req.body.includedProductIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)))
      : [];
    const priceInr = Number(req.body?.priceInr);
    if (!Number.isFinite(priceInr) || priceInr < 0) {
      res.status(400).json({ error: 'Please enter a valid bundle selling price.' });
      return;
    }
    const statusRaw = String(req.body?.status || 'DRAFT');
    const status: ProductStatus =
      statusRaw === 'PUBLISHED' || statusRaw === 'ARCHIVED' ? statusRaw : 'DRAFT';

    const result = await withTransaction((db) => {
      const includedBooks = rawIncluded
        .map((id) => db.products.find((p) => p.id === id && normalizeProductType(p) === 'EBOOK'))
        .filter((p): p is ProductRecord => Boolean(p));

      if (includedBooks.length !== rawIncluded.length || includedBooks.length < 2) {
        return {
          status: 400 as const,
          error: 'Select at least 2 valid individual eBooks to include in a bundle.',
        };
      }
      if (bundleType === 'DUO' && includedBooks.length !== 2) {
        return { status: 400 as const, error: 'A Duo Pack must include exactly 2 individual eBooks.' };
      }
      if (bundleType === 'TRIO' && includedBooks.length !== 3) {
        return { status: 400 as const, error: 'A Trio Pack must include exactly 3 individual eBooks.' };
      }

      const now = new Date().toISOString();
      const chosenCover = sanitizeExistingCoverUrl(req.body?.coverImageUrl);
      const bundlePricing = getBundlePricingSummary(priceInr, includedBooks);
      const highlights = Array.isArray(req.body?.highlights) && req.body.highlights.length > 0
        ? req.body.highlights.map((h: unknown) => String(h || '').trim()).filter(Boolean)
        : includedBooks.map((b) => `Includes: ${b.title}`);

      const prod: ProductRecord = {
        id: makeId('bnd'),
        productType: 'BUNDLE',
        bundleType,
        includedProductIds: includedBooks.map((b) => b.id),
        title: title.slice(0, 180),
        slug: slugify(title) || makeId('bundle'),
        subtitle:
          String(req.body?.subtitle || '').trim().slice(0, 240) ||
          `${includedBooks.length} eBooks · Save ₹${Math.round(bundlePricing.savingsInr)}`,
        classId: String(req.body?.classId || includedBooks[0].classId || db.classes[0]?.id || 'class-9'),
        subjectId: null,
        category: String(req.body?.category || 'Combo Bundle').trim().slice(0, 80),
        description: String(req.body?.description || '').trim().slice(0, 4000),
        highlights,
        pageCount: null,
        language: String(req.body?.language || 'English').trim().slice(0, 40),
        priceInr: roundCurrency(bundlePricing.sellingPriceInr),
        salePriceInr: null,
        status,
        coverImageUrl: chosenCover,
        privatePdfKey: null,
        pdfOriginalName: null,
        pdfSizeBytes: null,
        isDemoSeed: false,
        createdAt: now,
        updatedAt: now,
      };
      db.products.unshift(prod);
      addAudit(
        db,
        ctx.user,
        'BUNDLE_CREATED',
        'BUNDLE',
        prod.id,
        `Created ${bundleType} bundle "${prod.title}" (${includedBooks.length} eBooks, ₹${prod.priceInr}).`
      );
      return { status: 201 as const, bundle: toPublicProduct(prod, db) };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ bundle: result.bundle });
  });

  app.patch('/api/admin/bundles/:bundleId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const bundleId = paramStr(req.params.bundleId);

    const result = await withTransaction((db) => {
      const bundle = db.products.find(
        (p) => p.id === bundleId && normalizeProductType(p) === 'BUNDLE'
      );
      if (!bundle) return { status: 404 as const, error: 'Bundle not found.' };

      const nextType: BundleType = isValidBundleType(req.body?.bundleType)
        ? req.body.bundleType
        : bundle.bundleType || 'COMBO';

      let nextIncludedIds = Array.isArray(bundle.includedProductIds)
        ? [...bundle.includedProductIds]
        : [];
      if (Array.isArray(req.body?.includedProductIds)) {
        const rawIncluded: string[] = Array.from(
          new Set(req.body.includedProductIds.map((x: unknown) => String(x || '').trim()).filter(Boolean))
        );
        const validBooks = rawIncluded
          .map((id) => db.products.find((p) => p.id === id && normalizeProductType(p) === 'EBOOK'))
          .filter((p): p is ProductRecord => Boolean(p));
        if (validBooks.length !== rawIncluded.length || validBooks.length < 2) {
          return {
            status: 400 as const,
            error: 'Select at least 2 valid individual eBooks for this bundle.',
          };
        }
        nextIncludedIds = validBooks.map((b) => b.id);
      }

      if (nextType === 'DUO' && nextIncludedIds.length !== 2) {
        return { status: 400 as const, error: 'A Duo Pack must include exactly 2 individual eBooks.' };
      }
      if (nextType === 'TRIO' && nextIncludedIds.length !== 3) {
        return { status: 400 as const, error: 'A Trio Pack must include exactly 3 individual eBooks.' };
      }

      if (typeof req.body?.title === 'string' && req.body.title.trim()) {
        bundle.title = req.body.title.trim().slice(0, 180);
      }
      if (typeof req.body?.subtitle === 'string') {
        bundle.subtitle = req.body.subtitle.trim().slice(0, 240);
      }
      if (typeof req.body?.classId === 'string' && req.body.classId.trim()) {
        bundle.classId = req.body.classId.trim();
      }
      if (typeof req.body?.description === 'string') {
        bundle.description = req.body.description.trim().slice(0, 4000);
      }
      if (req.body?.priceInr !== undefined) {
        const pVal = Number(req.body.priceInr);
        if (!Number.isFinite(pVal) || pVal < 0) {
          return { status: 400 as const, error: 'Invalid bundle selling price.' };
        }
        bundle.priceInr = roundCurrency(pVal);
        bundle.salePriceInr = null;
      }
      if (req.body?.coverImageUrl !== undefined) {
        const sanitized = sanitizeExistingCoverUrl(req.body.coverImageUrl);
        bundle.coverImageUrl = sanitized;
      }
      if (req.body?.status === 'DRAFT' || req.body?.status === 'PUBLISHED' || req.body?.status === 'ARCHIVED') {
        bundle.status = req.body.status;
      }
      if (Array.isArray(req.body?.highlights)) {
        bundle.highlights = req.body.highlights.map((h: unknown) => String(h || '').trim()).filter(Boolean);
      }
      bundle.bundleType = nextType;
      bundle.includedProductIds = nextIncludedIds;
      bundle.updatedAt = new Date().toISOString();

      addAudit(
        db,
        ctx.user,
        'BUNDLE_UPDATED',
        'BUNDLE',
        bundle.id,
        `Updated bundle "${bundle.title}" (${bundle.status}, ₹${bundle.priceInr}).`
      );
      return { status: 200 as const, bundle: toPublicProduct(bundle, db) };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ bundle: result.bundle });
  });

  app.delete('/api/admin/bundles/:bundleId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const bundleId = paramStr(req.params.bundleId);

    const result = await withTransaction((db) => {
      const bundle = db.products.find(
        (p) => p.id === bundleId && normalizeProductType(p) === 'BUNDLE'
      );
      if (!bundle) return { status: 404 as const, error: 'Bundle not found.' };
      const hasOrders = db.orders.some(
        (o) =>
          o.productId === bundle.id ||
          (Array.isArray(o.items) && o.items.some((i) => i.productId === bundle.id))
      );
      if (hasOrders) {
        return {
          status: 409 as const,
          error: 'Cannot delete a bundle that has existing customer orders. Unpublish or archive it instead.',
        };
      }
      db.products = db.products.filter((p) => p.id !== bundle.id);
      // Only remove bundle cover file if no other product (especially original individual eBooks) shares it!
      const coverStillUsed =
        bundle.coverImageUrl?.startsWith('/media/') &&
        db.products.some((other) => other.coverImageUrl === bundle.coverImageUrl);
      if (bundle.coverImageUrl?.startsWith('/media/') && !coverStillUsed) {
        safeUnlink(PUBLIC_MEDIA_DIR, path.basename(bundle.coverImageUrl));
      }
      addAudit(
        db,
        ctx.user,
        'BUNDLE_DELETED',
        'BUNDLE',
        bundle.id,
        `Deleted bundle "${bundle.title}". Original individual eBooks preserved.`
      );
      return { status: 200 as const, deletedId: bundle.id };
    });

    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ deletedId: result.deletedId });
  });

  app.post('/api/admin/seed/clear-demo', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    const removedCount = await withTransaction((db) => {
      const before = db.products.length;
      const keep: ProductRecord[] = [];
      for (const p of db.products) {
        const linked = db.orders.some((o) => o.productId === p.id) || db.entitlements.some((e) => e.productId === p.id);
        if (p.isDemoSeed && !linked) {
          if (p.coverImageUrl?.startsWith('/media/')) safeUnlink(PUBLIC_MEDIA_DIR, path.basename(p.coverImageUrl));
          if (p.privatePdfKey) safeUnlink(PRIVATE_PDFS_DIR, p.privatePdfKey);
        } else {
          keep.push(p);
        }
      }
      db.products = keep;
      return before - keep.length;
    });
    res.json({ ok: true, removedCount });
  });

  app.post('/api/admin/maintenance/cleanup', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_PRODUCTS');
    if (!ctx) return;
    if (ctx.admin.role !== 'MASTER_ADMIN') {
      res.status(403).json({ error: 'Only Master Admin can clean unused storage files.' });
      return;
    }
    const result = await withTransaction((db) => {
      const { orphanMedia, orphanPdfs } = listOrphanFiles(db);
      for (const f of orphanMedia) safeUnlink(PUBLIC_MEDIA_DIR, f);
      for (const f of orphanPdfs) safeUnlink(PRIVATE_PDFS_DIR, f);
      addAudit(
        db,
        ctx.user,
        'STORAGE_CLEANED',
        'STORAGE',
        null,
        `Removed ${orphanMedia.length} unused media file(s) and ${orphanPdfs.length} unused PDF file(s).`
      );
      return { removedMediaCount: orphanMedia.length, removedPdfCount: orphanPdfs.length };
    });
    res.json(result);
  });

  // --- ADMIN CLASSES & SUBJECTS ---
  app.get('/api/admin/classes', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CLASSES');
    if (!ctx) return;
    res.json({
      classes: ctx.db.classes.sort((a, b) => a.sortOrder - b.sortOrder),
      subjects: ctx.db.subjects,
    });
  });

  app.post('/api/admin/classes', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CLASSES');
    if (!ctx) return;
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Class name is required.' });
      return;
    }
    const cls = await withTransaction((db) => {
      const now = new Date().toISOString();
      const baseSlug = slugify(name) || makeId('cls');
      const item: StoreClass = {
        id: db.classes.some((c) => c.id === baseSlug) ? makeId('cls') : baseSlug,
        name: name.slice(0, 80),
        slug: baseSlug,
        description: String(req.body?.description || '').trim().slice(0, 300),
        enabled: true,
        sortOrder: Number(req.body?.sortOrder ?? db.classes.length + 1),
        createdAt: now,
        updatedAt: now,
      };
      db.classes.push(item);
      addAudit(db, ctx.user, 'CLASS_CREATED', 'CLASS', item.id, `Added class "${item.name}".`);
      return item;
    });
    res.status(201).json({ storeClass: cls });
  });

  app.patch('/api/admin/classes/:classId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CLASSES');
    if (!ctx) return;
    const classId = paramStr(req.params.classId);
    const updated = await withTransaction((db) => {
      const cls = db.classes.find((c) => c.id === classId);
      if (!cls) return null;
      if (typeof req.body?.name === 'string' && req.body.name.trim()) cls.name = req.body.name.trim().slice(0, 80);
      if (typeof req.body?.description === 'string') cls.description = req.body.description.trim().slice(0, 300);
      if (typeof req.body?.enabled === 'boolean') cls.enabled = req.body.enabled;
      if (typeof req.body?.sortOrder === 'number') cls.sortOrder = req.body.sortOrder;
      cls.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'CLASS_UPDATED', 'CLASS', cls.id, `Updated class "${cls.name}" (enabled=${cls.enabled}).`);
      return cls;
    });
    if (!updated) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    res.json({ storeClass: updated });
  });

  app.post('/api/admin/subjects', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CLASSES');
    if (!ctx) return;
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Subject name is required.' });
      return;
    }
    const sub = await withTransaction((db) => {
      const now = new Date().toISOString();
      const item: StoreSubject = {
        id: makeId('subj'),
        name: name.slice(0, 80),
        slug: slugify(name) || makeId('subj'),
        classId: String(req.body?.classId || db.classes[0]?.id || 'class-9'),
        enabled: true,
        createdAt: now,
        updatedAt: now,
      };
      db.subjects.push(item);
      addAudit(db, ctx.user, 'SUBJECT_CREATED', 'SUBJECT', item.id, `Added subject "${item.name}".`);
      return item;
    });
    res.status(201).json({ subject: sub });
  });

  app.patch('/api/admin/subjects/:subjectId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CLASSES');
    if (!ctx) return;
    const subjectId = paramStr(req.params.subjectId);
    const updated = await withTransaction((db) => {
      const sub = db.subjects.find((s) => s.id === subjectId);
      if (!sub) return null;
      if (typeof req.body?.name === 'string' && req.body.name.trim()) sub.name = req.body.name.trim().slice(0, 80);
      if (typeof req.body?.enabled === 'boolean') sub.enabled = req.body.enabled;
      sub.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'SUBJECT_UPDATED', 'SUBJECT', sub.id, `Updated subject "${sub.name}" (enabled=${sub.enabled}).`);
      return sub;
    });
    if (!updated) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    res.json({ subject: updated });
  });

  // --- ADMIN COUPONS ---
  app.get('/api/admin/coupons', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_COUPONS');
    if (!ctx) return;
    res.json({ coupons: ctx.db.coupons, classes: ctx.db.classes });
  });

  app.post('/api/admin/coupons', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_COUPONS');
    if (!ctx) return;
    const code = normalizeCouponCode(String(req.body?.code || ''));
    if (!code) {
      res.status(400).json({ error: 'Coupon code is required.' });
      return;
    }
    const result = await withTransaction((db) => {
      if (db.coupons.some((c) => c.code === code)) {
        return { status: 409 as const, error: `Coupon "${code}" already exists.` };
      }
      const now = new Date().toISOString();
      const coupon: CouponRecord = {
        id: makeId('cpn'),
        code,
        description: String(req.body?.description || '').trim(),
        discountType: req.body?.discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
        discountValue: Math.max(0, Number(req.body?.discountValue || 0)),
        scope: req.body?.scope === 'CLASSES' || req.body?.scope === 'PRODUCTS' ? req.body.scope : 'ALL',
        eligibleClassIds: Array.isArray(req.body?.eligibleClassIds) ? req.body.eligibleClassIds : [],
        eligibleProductIds: Array.isArray(req.body?.eligibleProductIds) ? req.body.eligibleProductIds : [],
        minCartAmountInr: req.body?.minCartAmountInr ? Number(req.body.minCartAmountInr) : null,
        maxDiscountInr: req.body?.maxDiscountInr ? Number(req.body.maxDiscountInr) : null,
        startAt: req.body?.startAt || null,
        expiresAt: req.body?.expiresAt || null,
        totalUsageLimit: req.body?.totalUsageLimit ? Number(req.body.totalUsageLimit) : null,
        perCustomerUsageLimit: req.body?.perCustomerUsageLimit ? Number(req.body.perCustomerUsageLimit) : null,
        usedCount: 0,
        active: req.body?.active !== false,
        createdAt: now,
        updatedAt: now,
      };
      db.coupons.unshift(coupon);
      addAudit(db, ctx.user, 'COUPON_CREATED', 'COUPON', coupon.id, `Created coupon ${code}.`);
      return { status: 201 as const, coupon };
    });
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ coupon: result.coupon });
  });

  app.patch('/api/admin/coupons/:couponId', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_COUPONS');
    if (!ctx) return;
    const couponId = paramStr(req.params.couponId);
    const updated = await withTransaction((db) => {
      const coupon = db.coupons.find((c) => c.id === couponId);
      if (!coupon) return null;
      if (typeof req.body?.active === 'boolean') coupon.active = req.body.active;
      if (typeof req.body?.description === 'string') coupon.description = req.body.description;
      coupon.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'COUPON_UPDATED', 'COUPON', coupon.id, `Updated coupon ${coupon.code} (active=${coupon.active}).`);
      return coupon;
    });
    if (!updated) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    res.json({ coupon: updated });
  });

  // --- ADMIN ORDERS & PAYMENTS ---
  app.get('/api/admin/orders', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VIEW_ORDERS');
    if (!ctx) return;
    res.json({ orders: ctx.db.orders });
  });

  app.patch('/api/admin/orders/:orderId/support', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VIEW_ORDERS');
    if (!ctx) return;
    const orderId = paramStr(req.params.orderId);
    const updated = await withTransaction((db) => {
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) return null;
      if (req.body?.supportStatus === 'OPEN' || req.body?.supportStatus === 'IN_REVIEW' || req.body?.supportStatus === 'RESOLVED') {
        order.supportStatus = req.body.supportStatus;
      }
      if (req.body?.supportNote !== undefined) order.supportNote = String(req.body.supportNote || '').trim();
      order.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'ORDER_SUPPORT_UPDATED', 'ORDER', order.id, `Updated support status for ${order.orderRef} to ${order.supportStatus}.`);
      return order;
    });
    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({ order: updated });
  });

  app.get('/api/admin/payments', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VERIFY_PAYMENTS');
    if (!ctx) return;
    const titleById = new Map(ctx.db.products.map((p) => [p.id, p.title]));
    const sorted = [...ctx.db.paymentSubmissions]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((s) => {
        const order = ctx.db.orders.find((o) => o.id === s.orderId);
        const entitledIds = order ? buildOrderEntitledIds(ctx.db, order) : [s.productId];
        return {
          ...s,
          orderItems: order?.items || [],
          entitledTitles: entitledIds.map((id) => titleById.get(id) || id),
        };
      });
    res.json({ submissions: sorted });
  });

  app.post('/api/admin/payments/:submissionId/decision', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VERIFY_PAYMENTS');
    if (!ctx) return;
    const submissionId = paramStr(req.params.submissionId);
    const decision = req.body?.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const note = String(req.body?.reason || req.body?.decisionNote || '').trim().slice(0, 400);

    const result = await withTransaction((db) => {
      const sub = db.paymentSubmissions.find((s) => s.id === submissionId);
      if (!sub) return { status: 404 as const, error: 'Payment submission not found.' };
      if (sub.status !== 'PENDING_VERIFICATION') {
        return {
          status: 409 as const,
          error: `This payment submission has already been ${sub.status.toLowerCase()}.`,
        };
      }

      const order = db.orders.find((o) => o.id === sub.orderId);
      if (order && order.status === 'PAID' && decision === 'APPROVED') {
        return { status: 409 as const, error: 'This order has already been verified and paid.' };
      }

      const now = new Date().toISOString();
      sub.status = decision;
      sub.decisionNote = note || null;
      sub.reviewedByUserId = ctx.user.id;
      sub.reviewedByEmail = ctx.user.email;
      sub.reviewedAt = now;

      let unlockedCount = 0;
      if (order) {
        order.status = decision === 'APPROVED' ? 'PAID' : 'REJECTED';
        order.adminNote = note || null;
        order.paidAt = decision === 'APPROVED' ? now : null;
        order.updatedAt = now;
        if (decision === 'APPROVED') {
          const entitledIds = buildOrderEntitledIds(db, order);
          for (const targetProductId of entitledIds) {
            const targetProd = db.products.find((p) => p.id === targetProductId);
            if (targetProd && normalizeProductType(targetProd) === 'BUNDLE') continue;
            const existing = db.entitlements.find(
              (e) => e.userId === order.userId && e.productId === targetProductId && e.active
            );
            if (!existing) {
              const ent: EntitlementRecord = {
                id: makeId('ent'),
                userId: order.userId,
                productId: targetProductId,
                orderId: order.id,
                orderRef: order.orderRef,
                active: true,
                source: 'PURCHASE',
                grantedByUserId: ctx.user.id,
                revokedReason: null,
                grantedAt: now,
                updatedAt: now,
              };
              db.entitlements.push(ent);
              unlockedCount += 1;
            }
          }
        }
      }
      addAudit(
        db,
        ctx.user,
        decision === 'APPROVED' ? 'PAYMENT_APPROVED' : 'PAYMENT_REJECTED',
        'PAYMENT',
        sub.id,
        `${decision === 'APPROVED' ? `Approved ${sub.orderRef} (unlocked ${unlockedCount} eBook(s))` : `Rejected ${sub.orderRef}`} (UTR ${sub.utr}).`
      );
      return { status: 200 as const, submission: sub, order, unlockedCount };
    });
    if ('error' in result) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      submission: result.submission,
      order: result.order,
      unlockedCount: result.unlockedCount,
    });
  });

  // --- ADMIN CUSTOMERS & ADMINS ---
  app.get('/api/admin/customers', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CUSTOMERS');
    if (!ctx) return;
    const { db } = ctx;
    const customers = db.users.map((u) => ({
      ...toPublicUser(db, u),
      ordersCount: db.orders.filter((o) => o.userId === u.id).length,
      entitlements: db.entitlements
        .filter((e) => e.userId === u.id)
        .map((e) => ({
          id: e.id,
          productId: e.productId,
          productTitle: db.products.find((p) => p.id === e.productId)?.title || e.productId,
          active: e.active,
          orderRef: e.orderRef,
        })),
    }));
    res.json({
      customers,
      products: db.products.map((p) => ({ id: p.id, title: p.title })),
    });
  });

  app.patch('/api/admin/customers/:customerId/status', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CUSTOMERS');
    if (!ctx) return;
    const customerId = paramStr(req.params.customerId);
    const nextStatus = req.body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const updated = await withTransaction((db) => {
      const target = db.users.find((u) => u.id === customerId);
      if (!target) return null;
      target.status = nextStatus;
      target.updatedAt = new Date().toISOString();
      if (nextStatus === 'SUSPENDED') {
        db.sessions = db.sessions.filter((s) => s.userId !== target.id);
      }
      addAudit(db, ctx.user, 'CUSTOMER_STATUS_UPDATED', 'USER', target.id, `Set ${target.email} status to ${nextStatus}.`);
      return toPublicUser(db, target);
    });
    if (!updated) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    res.json({ customer: updated });
  });

  app.post('/api/admin/entitlements/manual', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CUSTOMERS');
    if (!ctx) return;
    const userId = String(req.body?.userId || '');
    const productId = String(req.body?.productId || '');
    const ent = await withTransaction((db) => {
      const now = new Date().toISOString();
      const item: EntitlementRecord = {
        id: makeId('ent'),
        userId,
        productId,
        orderId: 'manual',
        orderRef: 'MANUAL-GRANT',
        active: true,
        source: 'MANUAL_GRANT',
        grantedByUserId: ctx.user.id,
        revokedReason: null,
        grantedAt: now,
        updatedAt: now,
      };
      db.entitlements.push(item);
      addAudit(db, ctx.user, 'ENTITLEMENT_GRANTED', 'ENTITLEMENT', item.id, `Manually granted product ${productId} to ${userId}.`);
      return item;
    });
    res.status(201).json({ entitlement: ent });
  });

  app.post('/api/admin/entitlements/:entId/revoke', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_CUSTOMERS');
    if (!ctx) return;
    const entId = paramStr(req.params.entId);
    const updated = await withTransaction((db) => {
      const ent = db.entitlements.find((e) => e.id === entId);
      if (!ent) return null;
      ent.active = false;
      ent.revokedReason = String(req.body?.reason || 'Revoked by administrator').slice(0, 300);
      ent.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'ENTITLEMENT_REVOKED', 'ENTITLEMENT', ent.id, `Revoked entitlement ${ent.id}.`);
      return ent;
    });
    if (!updated) {
      res.status(404).json({ error: 'Entitlement not found.' });
      return;
    }
    res.json({ entitlement: updated });
  });

  app.get('/api/admin/admins', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_ADMINS');
    if (!ctx) return;
    const lockedEmail = getLockedMasterAdminEmail();
    res.json({
      admins: ctx.db.adminProfiles
        .filter((a) => a.email.trim().toLowerCase() === lockedEmail && a.role === 'MASTER_ADMIN')
        .map(toPublicAdmin),
    });
  });

  app.post('/api/admin/admins', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_ADMINS');
    if (!ctx) return;
    res.status(403).json({
      error: 'Single Master Admin lock is enabled. Additional admin accounts cannot be created.',
    });
  });

  app.patch('/api/admin/admins/:userId', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_ADMINS');
    if (!ctx) return;
    res.status(403).json({
      error: 'Single Master Admin lock is enabled. Admin roles and ownership cannot be changed.',
    });
  });

  app.post('/api/admin/admins/:userId/revoke-sessions', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_ADMINS');
    if (!ctx) return;
    const targetId = paramStr(req.params.userId);
    const revokedCount = await withTransaction((db) => {
      const before = db.sessions.length;
      db.sessions = db.sessions.filter((s) => s.userId !== targetId);
      return before - db.sessions.length;
    });
    res.json({ revokedCount });
  });

  // --- ADMIN SETTINGS & UPI SETTINGS ---
  app.get('/api/admin/settings', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VIEW_OVERVIEW');
    if (!ctx) return;
    res.json({
      settings: ctx.db.settings,
      paymentConfigured: isUpiPaymentConfigured(ctx.db.settings),
      canManageUpi: hasAdminPermission(ctx.admin, 'MANAGE_UPI_SETTINGS'),
      canManageWebsite: hasAdminPermission(ctx.admin, 'MANAGE_WEBSITE_SETTINGS'),
      smtpConfigured: isSmtpConfigured(),
    });
  });

  app.put('/api/admin/settings/website', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_WEBSITE_SETTINGS');
    if (!ctx) return;
    const updated = await withTransaction((db) => {
      const fields = [
        'storeName',
        'publisherName',
        'tagline',
        'supportEmail',
        'supportPhone',
        'supportHours',
        'announcementBanner',
        'termsContent',
        'privacyContent',
        'refundContent',
      ] as const;
      for (const f of fields) {
        if (typeof req.body?.[f] === 'string') {
          db.settings[f] = req.body[f].trim();
        }
      }
      if (typeof req.body?.requireEmailVerification === 'boolean') {
        db.settings.requireEmailVerification = req.body.requireEmailVerification;
      }
      if (typeof req.body?.allowCouponStacking === 'boolean') {
        db.settings.allowCouponStacking = req.body.allowCouponStacking;
      }
      db.settings.updatedAt = new Date().toISOString();
      addAudit(db, ctx.user, 'WEBSITE_SETTINGS_UPDATED', 'SETTINGS', 'website', 'Updated website settings.');
      return db.settings;
    });
    res.json({ settings: updated });
  });

  app.put('/api/admin/settings/upi', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_UPI_SETTINGS');
    if (!ctx) return;
    const upiId = String(req.body?.upiId || '').trim();
    if (upiId && !isValidUpiId(upiId)) {
      res.status(400).json({ error: 'Please enter a valid UPI ID (for example: name@ybl or merchant@okaxis).' });
      return;
    }
    const result = await withTransaction((db) => {
      db.settings.upiId = upiId;
      db.settings.payeeName = String(req.body?.payeeName || '').trim().slice(0, 120);
      db.settings.upiNotePrefix = String(req.body?.upiNotePrefix || 'KBORDER').trim().slice(0, 32) || 'KBORDER';
      db.settings.upiDeepLinkEnabled = Boolean(req.body?.upiDeepLinkEnabled);
      db.settings.updatedAt = new Date().toISOString();
      const configured = isUpiPaymentConfigured(db.settings);
      addAudit(db, ctx.user, 'UPI_SETTINGS_UPDATED', 'SETTINGS', 'upi', `Updated UPI settings (live=${configured}).`);
      return { settings: db.settings, paymentConfigured: configured };
    });
    res.json(result);
  });

  app.post('/api/admin/settings/upi/qr', (req: Request, res: Response) => {
    qrUpload.single('qr')(req, res, async (uploadErr) => {
      if (handleUploadError(uploadErr, res)) return;
      const ctx = requireAdmin(req, res, 'MANAGE_UPI_SETTINGS');
      if (!ctx) {
        if (req.file) safeUnlink(PUBLIC_MEDIA_DIR, req.file.filename);
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select a QR code image file.' });
        return;
      }
      if (!inferImageExt(req.file)) {
        safeUnlink(PUBLIC_MEDIA_DIR, req.file.filename);
        res.status(400).json({ error: 'Only PNG, JPG, JPEG, or WebP QR images are supported.' });
        return;
      }
      const result = await withTransaction((db) => {
        const oldUrl = db.settings.upiQrImageUrl;
        db.settings.upiQrImageUrl = `/media/${req.file!.filename}`;
        db.settings.updatedAt = new Date().toISOString();
        if (oldUrl && oldUrl.startsWith('/media/')) {
          safeUnlink(PUBLIC_MEDIA_DIR, path.basename(oldUrl));
        }
        addAudit(db, ctx.user, 'UPI_QR_UPLOADED', 'SETTINGS', 'upi', 'Uploaded new UPI QR code image.');
        return { settings: db.settings, paymentConfigured: isUpiPaymentConfigured(db.settings) };
      });
      res.json(result);
    });
  });

  app.delete('/api/admin/settings/upi/qr', async (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'MANAGE_UPI_SETTINGS');
    if (!ctx) return;
    const result = await withTransaction((db) => {
      const oldUrl = db.settings.upiQrImageUrl;
      db.settings.upiQrImageUrl = null;
      db.settings.updatedAt = new Date().toISOString();
      if (oldUrl && oldUrl.startsWith('/media/')) {
        safeUnlink(PUBLIC_MEDIA_DIR, path.basename(oldUrl));
      }
      addAudit(db, ctx.user, 'UPI_QR_REMOVED', 'SETTINGS', 'upi', 'Removed UPI QR code image.');
      return { settings: db.settings, paymentConfigured: false };
    });
    res.json(result);
  });

  app.get('/api/admin/audit-logs', (req: Request, res: Response) => {
    const ctx = requireAdmin(req, res, 'VIEW_AUDIT_LOGS');
    if (!ctx) return;
    res.json({ logs: ctx.db.auditLogs });
  });

  // Unknown API routes return clean JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
