import {
  buildUpiUri,
  evaluateCouponForProduct,
  extractPublicSettings,
  getEffectivePriceInr,
  isUpiPaymentConfigured,
  isValidUpiId,
  isValidUtr,
  normalizeCouponCode,
  slugify,
} from '../shared/pricing';
import { DEFAULT_ROLE_PERMISSIONS } from '../shared/types';
import type {
  AdminPermission,
  AdminProfile,
  AdminRole,
  AuditLogRecord,
  CouponRecord,
  DatabaseSchema,
  EntitlementRecord,
  OrderRecord,
  PaymentSubmissionRecord,
  ProductRecord,
  PublicAdminProfile,
  PublicProduct,
  PublicUser,
  StoreClass,
  StoreSettings,
  StoreSubject,
  UserRecord,
} from '../shared/types';

const STORAGE_KEY = 'karn_brothers_static_store_v1';
const SESSION_KEY = 'karn_brothers_static_session_v1';

function withAppBase(assetPath: string): string {
  const base = (import.meta.env.BASE_URL || '/').trim();
  if (!assetPath.startsWith('/')) return assetPath;
  if (assetPath.startsWith('http://') || assetPath.startsWith('https://') || assetPath.startsWith('data:')) {
    return assetPath;
  }
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${assetPath.slice(1)}`;
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}-${rand}`;
}

async function hashSecret(value: string, salt: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`${salt}:${value}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `sha256:${salt}:${hex}`;
  }
  return `local:${salt}:${value}`;
}

async function verifySecret(value: string, stored: string): Promise<boolean> {
  if (stored.startsWith('sha256:')) {
    const parts = stored.split(':');
    const salt = parts[1] || '';
    const candidate = await hashSecret(value, salt);
    return candidate === stored;
  }
  if (stored.startsWith('local:')) {
    const parts = stored.split(':');
    const salt = parts[1] || '';
    return `local:${salt}:${value}` === stored;
  }
  return false;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function createDefaultSeed(): DatabaseSchema {
  const now = new Date().toISOString();
  const classes: StoreClass[] = [
    {
      id: 'class-9',
      name: 'Class 9',
      slug: 'class-9',
      description: 'Complete exam preparation series: Sample Papers, MPQ, Examination Hacks, and Exam Cheat Sheets.',
      enabled: true,
      sortOrder: 1,
      isDemoSeed: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'class-10',
      name: 'Class 10',
      slug: 'class-10',
      description: 'Board preparation series — upcoming editions managed directly from Admin.',
      enabled: true,
      sortOrder: 2,
      isDemoSeed: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'class-11',
      name: 'Class 11',
      slug: 'class-11',
      description: 'Senior secondary foundations — ready for new uploads in Admin.',
      enabled: true,
      sortOrder: 3,
      isDemoSeed: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'class-12',
      name: 'Class 12',
      slug: 'class-12',
      description: 'Board mastery editions — ready for new uploads in Admin.',
      enabled: true,
      sortOrder: 4,
      isDemoSeed: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const subjects: StoreSubject[] = [
    { id: 'subj-all-9', name: 'All Subjects', slug: 'all-subjects', classId: 'class-9', enabled: true, createdAt: now, updatedAt: now },
    { id: 'subj-math-9', name: 'Mathematics', slug: 'mathematics', classId: 'class-9', enabled: true, createdAt: now, updatedAt: now },
    { id: 'subj-sci-9', name: 'Science', slug: 'science', classId: 'class-9', enabled: true, createdAt: now, updatedAt: now },
    { id: 'subj-eng-9', name: 'English', slug: 'english', classId: 'class-9', enabled: true, createdAt: now, updatedAt: now },
    { id: 'subj-sst-9', name: 'Social Science', slug: 'social-science', classId: 'class-9', enabled: true, createdAt: now, updatedAt: now },
  ];

  const products: ProductRecord[] = [
    {
      id: 'prd-aa66c074e4648546',
      title: 'Class 9 Maths Most Probable Questions 2026-27 | 115 Solved Questions + Visual Notes (CBSE, Ganita Manjari)',
      slug: 'class-9-maths-most-probable-questions-2026-27',
      subtitle: '115 Solved Questions • Visual Notes • Mindmaps • 1 Sample Paper | Digital PDF, No Refunds',
      classId: 'class-9',
      subjectId: 'subj-math-9',
      category: 'Sample Papers',
      description:
        'Class 9 Maths Most Probable Questions 2026-27 (CBSE, Ganita Manjari) — 115 solved questions with visual notes, chapter mindmaps, and 1 full sample paper for focused exam revision.',
      highlights: [
        '115 most probable solved Maths questions',
        'Visual notes and concise mindmaps for quick revision',
        'Includes 1 practice sample paper aligned with CBSE pattern',
        'Clean digital PDF edition formatted for mobile and desktop study',
      ],
      pageCount: null,
      language: 'English',
      priceInr: 49,
      salePriceInr: null,
      status: 'PUBLISHED',
      coverImageUrl: '/media/cover-1798723751441-zwFhOnJp.jpg',
      privatePdfKey: null,
      pdfOriginalName: 'Class 9 Maths Most Probable Questions (1).pdf',
      pdfSizeBytes: 2914377,
      isDemoSeed: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const settings: StoreSettings = {
    storeName: 'KARN BROTHERS',
    publisherName: 'KARN BROTHERS PRIVATE LIMITED',
    tagline: 'Precision-edited academic editions for board and annual exam excellence.',
    supportEmail: 'support@karnbrothers.in',
    supportPhone: '',
    supportHours: 'Monday to Saturday, 10:00 AM – 6:00 PM IST',
    announcementBanner:
      'New Class 9 academic editions are now live with instant digital library access after payment verification.',
    requireEmailVerification: false,
    allowCouponStacking: false,
    upiId: '9934228465-2@ybl',
    payeeName: 'Mina Devi',
    upiQrImageUrl: '/media/upi-qr-phonepe.jpg',
    upiNotePrefix: 'KBORDER',
    upiDeepLinkEnabled: true,
    termsContent:
      '1. Digital Editions: All eBooks sold on KARN BROTHERS are licensed for personal, non-commercial study use by the purchasing student account.\n2. Account Integrity: Customers are responsible for maintaining the confidentiality of their login credentials.\n3. Manual UPI Verification: Orders are fulfilled only after an authorized administrator verifies the payment against the bank or UPI settlement record.',
    privacyContent:
      '1. Data Minimization: We collect your email address, optional display name, order history, and manually submitted payment references solely to fulfill eBook orders and provide support.\n2. Security: We never ask for your email account password, card number, UPI PIN, or OTP.\n3. Access Control: Customers can only view their own orders and download their own approved eBooks.',
    refundContent:
      '1. Digital Goods: Because eBooks are digital publications delivered after verification, approved purchases are generally non-refundable once accessed.\n2. Duplicate or Failed Transfers: If a payment was debited twice or rejected during verification, contact support with your Order Reference and UTR for manual review.\n3. Verification Window: Manual UPI reviews are typically completed during published support hours.',
    updatedAt: now,
  };

  return {
    users: [],
    adminProfiles: [],
    sessions: [],
    tokens: [],
    classes,
    subjects,
    products,
    coupons: [],
    couponRedemptions: [],
    orders: [],
    paymentSubmissions: [],
    entitlements: [],
    downloadLogs: [],
    settings,
    auditLogs: [
      {
        id: makeId('aud'),
        action: 'STATIC_STORE_INITIALIZED',
        actorUserId: null,
        actorEmail: 'system',
        actorRole: 'SYSTEM',
        targetType: 'STORE',
        targetId: 'static-pages',
        summary: 'Initialized static GitHub Pages storefront catalog and UPI QR settings in browser storage.',
        createdAt: now,
      },
    ],
    meta: {
      version: 1,
      seededAt: now,
      orderSequence: 1000,
    },
  };
}

function loadDb(): DatabaseSchema {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.classes) && parsed.settings) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean seed
  }
  const seed = createDefaultSeed();
  saveDb(seed);
  return seed;
}

function saveDb(db: DatabaseSchema): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function getSessionUserId(): string | null {
  try {
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function setSessionUserId(userId: string | null): void {
  try {
    if (userId) {
      window.localStorage.setItem(SESSION_KEY, userId);
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

function resolveDisplayUrl(url: string | null | undefined): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/media/') || clean.startsWith('/src/assets/')) {
    return withAppBase(clean);
  }
  return clean;
}

function toPublicAdmin(p: AdminProfile): PublicAdminProfile {
  return {
    userId: p.userId,
    email: p.email,
    displayName: p.displayName,
    role: p.role,
    permissions: p.permissions,
    active: p.active,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function toPublicUser(db: DatabaseSchema, u: UserRecord): PublicUser {
  const adminProfile = db.adminProfiles.find((a) => a.userId === u.id && a.active) || null;
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    emailVerified: u.emailVerified,
    status: u.status,
    isAdmin: Boolean(adminProfile),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    adminProfile: adminProfile ? toPublicAdmin(adminProfile) : null,
  };
}

function toPublicProduct(p: ProductRecord): PublicProduct {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    subtitle: p.subtitle,
    classId: p.classId,
    subjectId: p.subjectId,
    category: p.category,
    description: p.description,
    highlights: p.highlights || [],
    pageCount: p.pageCount,
    language: p.language,
    priceInr: p.priceInr,
    salePriceInr: p.salePriceInr,
    effectivePriceInr: getEffectivePriceInr(p),
    status: p.status,
    coverImageUrl: resolveDisplayUrl(p.coverImageUrl),
    hasPdfFile: Boolean(p.privatePdfKey || p.pdfOriginalName),
    pdfOriginalName: p.pdfOriginalName,
    pdfSizeBytes: p.pdfSizeBytes,
    isDemoSeed: p.isDemoSeed,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function toPublicSettings(settings: StoreSettings) {
  return {
    ...extractPublicSettings(settings),
    upiQrImageUrl: settings.upiQrImageUrl ? resolveDisplayUrl(settings.upiQrImageUrl) : null,
    paymentConfigured: isUpiPaymentConfigured(settings),
  };
}

function toAdminSettings(settings: StoreSettings): StoreSettings {
  return {
    ...settings,
    upiQrImageUrl: settings.upiQrImageUrl ? resolveDisplayUrl(settings.upiQrImageUrl) : null,
  };
}

function addAudit(
  db: DatabaseSchema,
  actor: UserRecord | null,
  action: string,
  targetType: string,
  targetId: string | null,
  summary: string
): void {
  const admin = actor ? db.adminProfiles.find((a) => a.userId === actor.id) : null;
  db.auditLogs.unshift({
    id: makeId('aud'),
    action,
    actorUserId: actor?.id || null,
    actorEmail: actor?.email || 'system',
    actorRole: admin?.role || (actor ? 'CUSTOMER' : 'SYSTEM'),
    targetType,
    targetId,
    summary,
    createdAt: new Date().toISOString(),
  });
}

function getCurrentUser(db: DatabaseSchema): UserRecord | null {
  const uid = getSessionUserId();
  if (!uid) return null;
  return db.users.find((u) => u.id === uid && u.status === 'ACTIVE') || null;
}

function parseJsonBody(body: BodyInit | null | undefined): Record<string, any> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, any>;
    } catch {
      return {};
    }
  }
  return {};
}

export interface StaticApiResponse {
  status: number;
  data: Record<string, unknown>;
}

export async function handleStaticApiRequest(
  rawUrl: string,
  options: RequestInit = {}
): Promise<StaticApiResponse> {
  const parsedUrl = new URL(rawUrl, window.location.origin);
  const pathname = parsedUrl.pathname;
  const method = (options.method || 'GET').toUpperCase();
  const db = loadDb();
  const now = new Date().toISOString();

  const ok = (data: Record<string, unknown>, status = 200): StaticApiResponse => ({ status, data });
  const fail = (error: string, status = 400): StaticApiResponse => ({ status, data: { error } });

  const body = options.body instanceof FormData ? null : parseJsonBody(options.body);
  const form = options.body instanceof FormData ? options.body : null;

  // --- PUBLIC INFO ---
  if (pathname === '/api/public/info' && method === 'GET') {
    return ok({
      ...toPublicSettings(db.settings),
      hasMasterAdmin: db.adminProfiles.some((a) => a.role === 'MASTER_ADMIN' && a.active),
      smtpConfigured: false,
    });
  }

  // --- AUTH ---
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getCurrentUser(db);
    return ok({
      authenticated: Boolean(user),
      user: user ? toPublicUser(db, user) : null,
    });
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    setSessionUserId(null);
    return ok({ ok: true });
  }

  if (pathname === '/api/auth/signup' && method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const displayName = String(body?.displayName || '').trim() || email.split('@')[0] || 'Student';
    if (!email || !email.includes('@')) return fail('Please enter a valid email address.');
    if (password.length < 6) return fail('Password must be at least 6 characters.');
    if (db.users.some((u) => u.email === email)) {
      return fail('An account with this email already exists in this browser.', 409);
    }
    const salt = makeId('salt');
    const user: UserRecord = {
      id: makeId('usr'),
      email,
      displayName,
      passwordHash: await hashSecret(password, salt),
      emailVerified: true,
      status: 'ACTIVE',
      isAdmin: false,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };
    db.users.push(user);
    addAudit(db, user, 'USER_SIGNED_UP', 'USER', user.id, `Created local account ${email}.`);
    saveDb(db);
    setSessionUserId(user.id);
    return ok({ user: toPublicUser(db, user), verificationRequired: false, message: 'Account created.' }, 201);
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const user = db.users.find((u) => u.email === email);
    if (!user) return fail('Invalid email or password.', 401);
    if (user.status !== 'ACTIVE') return fail('This account is suspended.', 403);
    const matches = await verifySecret(password, user.passwordHash);
    if (!matches) return fail('Invalid email or password.', 401);
    user.lastLoginAt = now;
    user.updatedAt = now;
    saveDb(db);
    setSessionUserId(user.id);
    return ok({ user: toPublicUser(db, user) });
  }

  if (pathname === '/api/auth/verify-email' && method === 'POST') {
    const user = getCurrentUser(db);
    if (user) {
      user.emailVerified = true;
      user.updatedAt = now;
      saveDb(db);
    }
    return ok({ ok: true, message: 'Email verified.' });
  }

  if (pathname === '/api/auth/request-verification' && method === 'POST') {
    return ok({ ok: true, message: 'Static mode: email verification is skipped locally.' });
  }

  if (pathname === '/api/auth/forgot-password' && method === 'POST') {
    return ok({
      ok: true,
      message: 'Static GitHub Pages mode does not send emails. Accounts are stored in your browser.',
    });
  }

  if (pathname === '/api/auth/reset-password' && method === 'POST') {
    return fail('Password reset emails require a backend server.', 400);
  }

  if (pathname === '/api/profile' && (method === 'PUT' || method === 'PATCH')) {
    const user = getCurrentUser(db);
    if (!user) return fail('Sign in required.', 401);
    if (typeof body?.displayName === 'string' && body.displayName.trim()) {
      user.displayName = body.displayName.trim();
      user.updatedAt = now;
      saveDb(db);
    }
    return ok({ user: toPublicUser(db, user) });
  }

  // --- ADMIN BOOTSTRAP CLAIM ---
  if (pathname === '/api/admin/bootstrap-claim' && method === 'POST') {
    if (db.adminProfiles.some((a) => a.role === 'MASTER_ADMIN' && a.active)) {
      return fail('Master Admin has already been configured in this browser.', 409);
    }
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const displayName = String(body?.displayName || '').trim() || 'Master Admin';
    if (!email || !email.includes('@')) return fail('Please enter a valid admin email.');
    if (password.length < 6) return fail('Password must be at least 6 characters.');
    const salt = makeId('salt');
    let user = db.users.find((u) => u.email === email);
    if (!user) {
      user = {
        id: makeId('usr'),
        email,
        displayName,
        passwordHash: await hashSecret(password, salt),
        emailVerified: true,
        status: 'ACTIVE',
        isAdmin: true,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      };
      db.users.push(user);
    } else {
      user.isAdmin = true;
      user.passwordHash = await hashSecret(password, salt);
      user.updatedAt = now;
      user.lastLoginAt = now;
    }
    db.adminProfiles.push({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      role: 'MASTER_ADMIN',
      permissions: [...DEFAULT_ROLE_PERMISSIONS.MASTER_ADMIN],
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    addAudit(db, user, 'MASTER_ADMIN_CLAIMED', 'ADMIN', user.id, `Claimed Master Admin (${email}) in static browser mode.`);
    saveDb(db);
    setSessionUserId(user.id);
    return ok({ user: toPublicUser(db, user) }, 201);
  }

  // --- STOREFRONT ---
  if (pathname === '/api/store/bootstrap' && method === 'GET') {
    const user = getCurrentUser(db);
    const ownedProductIds = user
      ? db.entitlements.filter((e) => e.userId === user.id && e.active).map((e) => e.productId)
      : [];
    return ok({
      settings: toPublicSettings(db.settings),
      classes: db.classes.filter((c) => c.enabled).sort((a, b) => a.sortOrder - b.sortOrder),
      subjects: db.subjects.filter((s) => s.enabled),
      products: db.products.filter((p) => p.status === 'PUBLISHED').map(toPublicProduct),
      ownedProductIds,
    });
  }

  const productMatch = pathname.match(/^\/api\/store\/products\/([^/]+)$/);
  if (productMatch && method === 'GET') {
    const id = decodeURIComponent(productMatch[1]);
    const prod = db.products.find((p) => p.id === id && p.status === 'PUBLISHED');
    if (!prod) return fail('eBook not found.', 404);
    const user = getCurrentUser(db);
    const storeClass = db.classes.find((c) => c.id === prod.classId) || null;
    const subject = prod.subjectId ? db.subjects.find((s) => s.id === prod.subjectId) || null : null;
    const owned = user
      ? db.entitlements.some((e) => e.userId === user.id && e.productId === prod.id && e.active)
      : false;
    return ok({
      product: toPublicProduct(prod),
      storeClass,
      subject,
      owned,
    });
  }

  if (pathname === '/api/store/coupons/preview' && method === 'POST') {
    const user = getCurrentUser(db);
    const product = db.products.find((p) => p.id === body?.productId && p.status === 'PUBLISHED');
    if (!product) return fail('Product not found.', 404);
    const code = normalizeCouponCode(String(body?.couponCode || ''));
    const coupon = db.coupons.find((c) => c.code === code);
    if (!coupon) return fail('Coupon code not found.', 404);
    const usedByUser = user
      ? db.couponRedemptions.filter((r) => r.couponId === coupon.id && r.userId === user.id).length
      : 0;
    const ev = evaluateCouponForProduct({ coupon, product, customerRedemptionCount: usedByUser });
    if (!ev.valid) return fail(ev.reason || 'Coupon is not valid for this item.', 400);
    return ok({
      valid: true,
      couponCode: coupon.code,
      description: coupon.description,
      subtotalInr: ev.subtotalInr,
      discountInr: ev.discountInr,
      finalAmountInr: ev.finalAmountInr,
    });
  }

  // --- CUSTOMER ORDERS & LIBRARY ---
  if (pathname === '/api/orders' && method === 'GET') {
    const user = getCurrentUser(db);
    if (!user) return fail('Sign in required.', 401);
    const orders = db.orders
      .filter((o) => o.userId === user.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return ok({ orders });
  }

  if (pathname === '/api/orders' && method === 'POST') {
    const user = getCurrentUser(db);
    if (!user) return fail('Sign in required.', 401);
    if (!isUpiPaymentConfigured(db.settings)) {
      return fail('Payment setup pending. Payments are temporarily paused.', 503);
    }
    const product = db.products.find((p) => p.id === body?.productId && p.status === 'PUBLISHED');
    if (!product) return fail('Product not found.', 404);
    const subtotalInr = getEffectivePriceInr(product);
    let discountInr = 0;
    let couponId: string | null = null;
    let couponCode: string | null = null;
    if (body?.couponCode) {
      const code = normalizeCouponCode(String(body.couponCode));
      const coupon = db.coupons.find((c) => c.code === code);
      if (coupon) {
        const usedByUser = db.couponRedemptions.filter((r) => r.couponId === coupon.id && r.userId === user.id).length;
        const ev = evaluateCouponForProduct({ coupon, product, customerRedemptionCount: usedByUser });
        if (ev.valid) {
          discountInr = ev.discountInr;
          couponId = coupon.id;
          couponCode = coupon.code;
        }
      }
    }
    db.meta.orderSequence = (db.meta.orderSequence || 1000) + 1;
    const orderRef = `KB-${new Date().getFullYear()}-${db.meta.orderSequence}`;
    const order: OrderRecord = {
      id: makeId('ord'),
      orderRef,
      userId: user.id,
      userEmail: user.email,
      productId: product.id,
      productTitle: product.title,
      classId: product.classId,
      subtotalInr,
      discountInr,
      finalAmountInr: Math.max(0, subtotalInr - discountInr),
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
    saveDb(db);
    return ok({ order }, 201);
  }

  const orderDetailMatch = pathname.match(/^\/api\/orders\/([^/]+)$/);
  if (orderDetailMatch && method === 'GET') {
    const user = getCurrentUser(db);
    if (!user) return fail('Sign in required.', 401);
    const id = decodeURIComponent(orderDetailMatch[1]);
    const order = db.orders.find((o) => o.id === id && o.userId === user.id);
    if (!order) return fail('Order not found.', 404);
    const submissions = db.paymentSubmissions
      .filter((s) => s.orderId === order.id)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const configured = isUpiPaymentConfigured(db.settings);
    const upiUri = configured
      ? buildUpiUri({
          upiId: db.settings.upiId,
          payeeName: db.settings.payeeName,
          amountInr: order.finalAmountInr,
          orderRef: order.orderRef,
          notePrefix: db.settings.upiNotePrefix,
        })
      : null;
    return ok({
      order,
      submissions,
      paymentConfig: {
        upiId: configured ? db.settings.upiId : '',
        payeeName: configured ? db.settings.payeeName : '',
        upiQrImageUrl: configured && db.settings.upiQrImageUrl ? resolveDisplayUrl(db.settings.upiQrImageUrl) : null,
        upiUri,
        upiDeepLinkEnabled: db.settings.upiDeepLinkEnabled,
        paymentConfigured: configured,
        supportEmail: db.settings.supportEmail,
      },
    });
  }

  const utrMatch = pathname.match(/^\/api\/orders\/([^/]+)\/submit-utr$/);
  if (utrMatch && method === 'POST') {
    const user = getCurrentUser(db);
    if (!user) return fail('Sign in required.', 401);
    if (!isUpiPaymentConfigured(db.settings)) {
      return fail('Payment setup pending.', 503);
    }
    const id = decodeURIComponent(utrMatch[1]);
    const order = db.orders.find((o) => o.id === id && o.userId === user.id);
    if (!order) return fail('Order not found.', 404);
    const utr = String(form ? form.get('utr') || '' : body?.utr || '').trim();
    const payerNote = String(form ? form.get('payerNote') || '' : body?.payerNote || '').trim();
    if (!isValidUtr(utr)) return fail('Please enter a valid UTR / transaction reference (6–32 letters/numbers).');
    let proofUrl: string | null = null;
    let proofName: string | null = null;
    const proofFile = form?.get('proof');
    if (proofFile instanceof File && proofFile.size > 0) {
      proofUrl = await fileToDataUrl(proofFile);
      proofName = proofFile.name;
    }
    const sub: PaymentSubmissionRecord = {
      id: makeId('pay'),
      orderId: order.id,
      orderRef: order.orderRef,
      userId: user.id,
      userEmail: user.email,
      productId: order.productId,
      productTitle: order.productTitle,
      amountInr: order.finalAmountInr,
      utr,
      payerNote,
      proofImageUrl: proofUrl,
      proofOriginalName: proofName,
      status: 'PENDING_VERIFICATION',
      decisionNote: null,
      reviewedByUserId: null,
      reviewedByEmail: null,
      reviewedAt: null,
      createdAt: now,
    };
    db.paymentSubmissions.unshift(sub);
    order.status = 'PENDING_VERIFICATION';
    order.latestUtr = utr;
    order.latestSubmissionId = sub.id;
    order.updatedAt = now;
    saveDb(db);
    return ok({ order, submission: sub }, 201);
  }

  if (pathname === '/api/library' && method === 'GET') {
    const user = getCurrentUser(db);
    if (!user) return fail('Sign in required.', 401);
    const items = db.entitlements
      .filter((e) => e.userId === user.id && e.active)
      .map((entitlement) => {
        const prod = db.products.find((p) => p.id === entitlement.productId);
        if (!prod) return null;
        return {
          entitlement,
          product: toPublicProduct(prod),
          downloadCount: 0,
          lastDownloadedAt: null,
        };
      })
      .filter(Boolean);
    return ok({ items });
  }

  // --- ADMIN CHECK ---
  const user = getCurrentUser(db);
  const adminProfile = user ? db.adminProfiles.find((a) => a.userId === user.id && a.active) || null : null;

  if (pathname.startsWith('/api/admin/')) {
    if (!user) return fail('Admin sign-in required.', 401);
    if (!adminProfile) return fail('Admin permission required.', 403);
  }

  // --- ADMIN OVERVIEW ---
  if (pathname === '/api/admin/overview' && method === 'GET') {
    const paidOrders = db.orders.filter((o) => o.status === 'PAID');
    const revenueInr = paidOrders.reduce((sum, o) => sum + o.finalAmountInr, 0);
    return ok({
      metrics: {
        totalRevenueInr: revenueInr,
        totalOrders: db.orders.length,
        paidOrders: paidOrders.length,
        pendingApprovals: db.paymentSubmissions.filter((s) => s.status === 'PENDING_VERIFICATION').length,
        totalCustomers: db.users.filter((u) => !u.isAdmin).length,
        publishedProducts: db.products.filter((p) => p.status === 'PUBLISHED').length,
        totalProducts: db.products.length,
      },
      recentOrders: db.orders.slice(0, 8),
      recentAuditLogs: db.auditLogs.slice(0, 8),
    });
  }

  // --- ADMIN PRODUCTS ---
  if (pathname === '/api/admin/products' && method === 'GET') {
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
    return ok({ products, classes: db.classes, subjects: db.subjects, orphanFilesCount: 0 });
  }

  if (pathname === '/api/admin/products' && method === 'POST') {
    const title = String(body?.title || '').trim();
    if (!title) return fail('Title is required.');
    const p: ProductRecord = {
      id: makeId('prd'),
      title,
      slug: slugify(title) || makeId('book'),
      subtitle: String(body?.subtitle || '').trim(),
      classId: String(body?.classId || 'class-9'),
      subjectId: body?.subjectId || null,
      category: String(body?.category || 'Notes').trim(),
      description: String(body?.description || '').trim(),
      highlights: Array.isArray(body?.highlights) ? body.highlights : [],
      pageCount: typeof body?.pageCount === 'number' ? body.pageCount : null,
      language: String(body?.language || 'English').trim(),
      priceInr: Number(body?.priceInr || 0),
      salePriceInr: body?.salePriceInr === null || body?.salePriceInr === '' || body?.salePriceInr === undefined ? null : Number(body.salePriceInr),
      status: body?.status === 'PUBLISHED' || body?.status === 'ARCHIVED' ? body.status : 'DRAFT',
      coverImageUrl: '',
      privatePdfKey: null,
      pdfOriginalName: null,
      pdfSizeBytes: null,
      isDemoSeed: false,
      createdAt: now,
      updatedAt: now,
    };
    db.products.unshift(p);
    addAudit(db, user, 'PRODUCT_CREATED', 'PRODUCT', p.id, `Created eBook "${p.title}".`);
    saveDb(db);
    return ok({ product: toPublicProduct(p) }, 201);
  }

  const adminProdCover = pathname.match(/^\/api\/admin\/products\/([^/]+)\/cover$/);
  if (adminProdCover) {
    const id = decodeURIComponent(adminProdCover[1]);
    const p = db.products.find((x) => x.id === id);
    if (!p) return fail('Product not found.', 404);
    if (method === 'DELETE') {
      p.coverImageUrl = '';
      p.updatedAt = now;
      saveDb(db);
      return ok({ product: toPublicProduct(p) });
    }
    const coverFile = form?.get('cover');
    if (coverFile instanceof File) {
      p.coverImageUrl = await fileToDataUrl(coverFile);
      p.updatedAt = now;
      saveDb(db);
      return ok({ product: toPublicProduct(p), coverImageUrl: p.coverImageUrl });
    }
    return fail('Please select a cover image.');
  }

  const adminProdPdf = pathname.match(/^\/api\/admin\/products\/([^/]+)\/pdf$/);
  if (adminProdPdf && method === 'POST') {
    const id = decodeURIComponent(adminProdPdf[1]);
    const p = db.products.find((x) => x.id === id);
    if (!p) return fail('Product not found.', 404);
    const pdfFile = form?.get('pdf');
    if (pdfFile instanceof File) {
      p.pdfOriginalName = pdfFile.name;
      p.pdfSizeBytes = pdfFile.size;
      p.privatePdfKey = `static-${pdfFile.name}`;
      p.updatedAt = now;
      saveDb(db);
      return ok({ product: toPublicProduct(p) });
    }
    return fail('Please select a PDF file.');
  }

  const adminProdArchive = pathname.match(/^\/api\/admin\/products\/([^/]+)\/archive$/);
  if (adminProdArchive && method === 'POST') {
    const id = decodeURIComponent(adminProdArchive[1]);
    const p = db.products.find((x) => x.id === id);
    if (!p) return fail('Product not found.', 404);
    p.status = 'ARCHIVED';
    p.updatedAt = now;
    saveDb(db);
    return ok({ product: toPublicProduct(p) });
  }

  const adminProdId = pathname.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (adminProdId) {
    const id = decodeURIComponent(adminProdId[1]);
    const p = db.products.find((x) => x.id === id);
    if (!p) return fail('Product not found.', 404);
    if (method === 'DELETE') {
      db.products = db.products.filter((x) => x.id !== id);
      saveDb(db);
      return ok({ deletedId: id });
    }
    if (method === 'PUT' || method === 'PATCH') {
      Object.assign(p, {
        ...(body?.title !== undefined ? { title: String(body.title).trim() } : {}),
        ...(body?.subtitle !== undefined ? { subtitle: String(body.subtitle).trim() } : {}),
        ...(body?.classId !== undefined ? { classId: String(body.classId) } : {}),
        ...(body?.subjectId !== undefined ? { subjectId: body.subjectId || null } : {}),
        ...(body?.category !== undefined ? { category: String(body.category).trim() } : {}),
        ...(body?.description !== undefined ? { description: String(body.description).trim() } : {}),
        ...(Array.isArray(body?.highlights) ? { highlights: body.highlights } : {}),
        ...(body?.pageCount !== undefined ? { pageCount: body.pageCount ? Number(body.pageCount) : null } : {}),
        ...(body?.language !== undefined ? { language: String(body.language).trim() } : {}),
        ...(body?.priceInr !== undefined ? { priceInr: Number(body.priceInr) } : {}),
        ...(body?.salePriceInr !== undefined
          ? { salePriceInr: body.salePriceInr === null || body.salePriceInr === '' ? null : Number(body.salePriceInr) }
          : {}),
        ...(body?.status !== undefined ? { status: body.status } : {}),
        updatedAt: now,
      });
      saveDb(db);
      return ok({ product: toPublicProduct(p) });
    }
  }

  if (pathname === '/api/admin/seed/clear-demo' && method === 'POST') {
    db.products = db.products.filter((p) => !p.isDemoSeed);
    saveDb(db);
    return ok({ ok: true });
  }

  if (pathname === '/api/admin/maintenance/cleanup' && method === 'POST') {
    return ok({ removedMediaCount: 0, removedPdfCount: 0 });
  }

  // --- ADMIN CLASSES & SUBJECTS ---
  if (pathname === '/api/admin/classes' && method === 'GET') {
    return ok({ classes: db.classes, subjects: db.subjects });
  }
  if (pathname === '/api/admin/classes' && method === 'POST') {
    const name = String(body?.name || '').trim();
    const cls: StoreClass = {
      id: slugify(name) || makeId('cls'),
      name,
      slug: slugify(name) || makeId('cls'),
      description: String(body?.description || '').trim(),
      enabled: true,
      sortOrder: Number(body?.sortOrder ?? db.classes.length + 1),
      createdAt: now,
      updatedAt: now,
    };
    db.classes.push(cls);
    saveDb(db);
    return ok({ storeClass: cls }, 201);
  }
  const clsMatch = pathname.match(/^\/api\/admin\/classes\/([^/]+)$/);
  if (clsMatch && (method === 'PUT' || method === 'PATCH')) {
    const cls = db.classes.find((c) => c.id === decodeURIComponent(clsMatch[1]));
    if (!cls) return fail('Class not found.', 404);
    Object.assign(cls, body, { updatedAt: now });
    saveDb(db);
    return ok({ storeClass: cls });
  }
  if (pathname === '/api/admin/subjects' && method === 'POST') {
    const name = String(body?.name || '').trim();
    const sub: StoreSubject = {
      id: makeId('subj'),
      name,
      slug: slugify(name) || makeId('subj'),
      classId: String(body?.classId || 'class-9'),
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    db.subjects.push(sub);
    saveDb(db);
    return ok({ subject: sub }, 201);
  }
  const subjMatch = pathname.match(/^\/api\/admin\/subjects\/([^/]+)$/);
  if (subjMatch && (method === 'PUT' || method === 'PATCH')) {
    const sub = db.subjects.find((s) => s.id === decodeURIComponent(subjMatch[1]));
    if (!sub) return fail('Subject not found.', 404);
    Object.assign(sub, body, { updatedAt: now });
    saveDb(db);
    return ok({ subject: sub });
  }

  // --- ADMIN COUPONS ---
  if (pathname === '/api/admin/coupons' && method === 'GET') {
    return ok({ coupons: db.coupons, classes: db.classes });
  }
  if (pathname === '/api/admin/coupons' && method === 'POST') {
    const coupon: CouponRecord = {
      id: makeId('cpn'),
      code: normalizeCouponCode(String(body?.code || '')),
      description: String(body?.description || ''),
      discountType: body?.discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
      discountValue: Number(body?.discountValue || 0),
      scope: body?.scope || 'ALL',
      eligibleClassIds: Array.isArray(body?.eligibleClassIds) ? body.eligibleClassIds : [],
      eligibleProductIds: Array.isArray(body?.eligibleProductIds) ? body.eligibleProductIds : [],
      minCartAmountInr: body?.minCartAmountInr ? Number(body.minCartAmountInr) : null,
      maxDiscountInr: body?.maxDiscountInr ? Number(body.maxDiscountInr) : null,
      startAt: body?.startAt || null,
      expiresAt: body?.expiresAt || null,
      totalUsageLimit: body?.totalUsageLimit ? Number(body.totalUsageLimit) : null,
      perCustomerUsageLimit: body?.perCustomerUsageLimit ? Number(body.perCustomerUsageLimit) : null,
      usedCount: 0,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    db.coupons.unshift(coupon);
    saveDb(db);
    return ok({ coupon }, 201);
  }
  const cpnMatch = pathname.match(/^\/api\/admin\/coupons\/([^/]+)$/);
  if (cpnMatch && (method === 'PUT' || method === 'PATCH')) {
    const coupon = db.coupons.find((c) => c.id === decodeURIComponent(cpnMatch[1]));
    if (!coupon) return fail('Coupon not found.', 404);
    Object.assign(coupon, body, { updatedAt: now });
    saveDb(db);
    return ok({ coupon });
  }

  // --- ADMIN ORDERS & PAYMENTS ---
  if (pathname === '/api/admin/orders' && method === 'GET') {
    return ok({ orders: db.orders });
  }
  const orderSupportMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/support$/);
  if (orderSupportMatch && (method === 'PATCH' || method === 'PUT' || method === 'POST')) {
    const order = db.orders.find((o) => o.id === decodeURIComponent(orderSupportMatch[1]));
    if (!order) return fail('Order not found.', 404);
    if (body?.supportStatus) order.supportStatus = body.supportStatus;
    if (body?.supportNote !== undefined) order.supportNote = body.supportNote;
    order.updatedAt = now;
    saveDb(db);
    return ok({ order });
  }
  if (pathname === '/api/admin/payments' && method === 'GET') {
    return ok({ submissions: db.paymentSubmissions });
  }
  const payDecisionMatch = pathname.match(/^\/api\/admin\/payments\/([^/]+)\/decision$/);
  if (payDecisionMatch && method === 'POST') {
    const sub = db.paymentSubmissions.find((s) => s.id === decodeURIComponent(payDecisionMatch[1]));
    if (!sub) return fail('Submission not found.', 404);
    const decision = body?.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    sub.status = decision;
    sub.decisionNote = body?.decisionNote || null;
    sub.reviewedByUserId = user?.id || null;
    sub.reviewedByEmail = user?.email || null;
    sub.reviewedAt = now;
    const order = db.orders.find((o) => o.id === sub.orderId);
    if (order) {
      order.status = decision === 'APPROVED' ? 'PAID' : 'REJECTED';
      order.adminNote = sub.decisionNote;
      order.paidAt = decision === 'APPROVED' ? now : null;
      order.updatedAt = now;
      if (decision === 'APPROVED') {
        const ent: EntitlementRecord = {
          id: makeId('ent'),
          userId: order.userId,
          productId: order.productId,
          orderId: order.id,
          orderRef: order.orderRef,
          active: true,
          source: 'PURCHASE',
          grantedByUserId: user?.id || null,
          revokedReason: null,
          grantedAt: now,
          updatedAt: now,
        };
        db.entitlements.push(ent);
      }
    }
    saveDb(db);
    return ok({ submission: sub, order });
  }

  // --- ADMIN CUSTOMERS & ADMINS ---
  if (pathname === '/api/admin/customers' && method === 'GET') {
    const customers = db.users.map((u) => ({
      ...toPublicUser(db, u),
      ordersCount: db.orders.filter((o) => o.userId === u.id).length,
      entitlements: db.entitlements.filter((e) => e.userId === u.id),
    }));
    return ok({ customers, products: db.products.map(toPublicProduct) });
  }
  const custStatusMatch = pathname.match(/^\/api\/admin\/customers\/([^/]+)\/status$/);
  if (custStatusMatch) {
    const target = db.users.find((u) => u.id === decodeURIComponent(custStatusMatch[1]));
    if (!target) return fail('Customer not found.', 404);
    target.status = body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    target.updatedAt = now;
    saveDb(db);
    return ok({ customer: toPublicUser(db, target) });
  }
  if (pathname === '/api/admin/entitlements/manual' && method === 'POST') {
    const ent: EntitlementRecord = {
      id: makeId('ent'),
      userId: String(body?.userId || ''),
      productId: String(body?.productId || ''),
      orderId: 'manual',
      orderRef: 'MANUAL-GRANT',
      active: true,
      source: 'MANUAL_GRANT',
      grantedByUserId: user?.id || null,
      revokedReason: null,
      grantedAt: now,
      updatedAt: now,
    };
    db.entitlements.push(ent);
    saveDb(db);
    return ok({ entitlement: ent }, 201);
  }
  const revokeEntMatch = pathname.match(/^\/api\/admin\/entitlements\/([^/]+)\/revoke$/);
  if (revokeEntMatch) {
    const ent = db.entitlements.find((e) => e.id === decodeURIComponent(revokeEntMatch[1]));
    if (!ent) return fail('Entitlement not found.', 404);
    ent.active = false;
    ent.revokedReason = String(body?.reason || 'Revoked by admin');
    ent.updatedAt = now;
    saveDb(db);
    return ok({ entitlement: ent });
  }
  if (pathname === '/api/admin/admins' && method === 'GET') {
    return ok({ admins: db.adminProfiles.map(toPublicAdmin) });
  }
  if (pathname === '/api/admin/admins' && method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase();
    const role: AdminRole = body?.role || 'CUSTOM_ADMIN';
    const permissions: AdminPermission[] = Array.isArray(body?.permissions)
      ? body.permissions
      : DEFAULT_ROLE_PERMISSIONS[role];
    const targetUser: UserRecord =
      db.users.find((u) => u.email === email) ||
      {
        id: makeId('usr'),
        email,
        displayName: String(body?.displayName || email.split('@')[0]),
        passwordHash: await hashSecret(String(body?.password || 'TempPass123!'), makeId('salt')),
        emailVerified: true,
        status: 'ACTIVE',
        isAdmin: true,
        createdAt: now,
        updatedAt: now,
      };
    if (!db.users.some((u) => u.id === targetUser.id)) db.users.push(targetUser);
    const prof: AdminProfile = {
      userId: targetUser.id,
      email: targetUser.email,
      displayName: targetUser.displayName,
      role,
      permissions,
      active: true,
      createdAt: now,
      updatedAt: now,
      invitedByUserId: user?.id,
    };
    db.adminProfiles.push(prof);
    saveDb(db);
    return ok({ admin: toPublicAdmin(prof) }, 201);
  }
  const adminUpdateMatch = pathname.match(/^\/api\/admin\/admins\/([^/]+)$/);
  if (adminUpdateMatch) {
    const prof = db.adminProfiles.find((a) => a.userId === decodeURIComponent(adminUpdateMatch[1]));
    if (!prof) return fail('Admin not found.', 404);
    if (method === 'DELETE') {
      prof.active = false;
      prof.updatedAt = now;
      saveDb(db);
      return ok({ admin: toPublicAdmin(prof) });
    }
    if (body?.role) prof.role = body.role;
    if (Array.isArray(body?.permissions)) prof.permissions = body.permissions;
    if (typeof body?.active === 'boolean') prof.active = body.active;
    prof.updatedAt = now;
    saveDb(db);
    return ok({ admin: toPublicAdmin(prof) });
  }
  const revokeSessMatch = pathname.match(/^\/api\/admin\/admins\/([^/]+)\/revoke-sessions$/);
  if (revokeSessMatch) {
    return ok({ ok: true });
  }

  // --- ADMIN SETTINGS & UPI ---
  if (pathname === '/api/admin/settings' && method === 'GET') {
    return ok({
      settings: toAdminSettings(db.settings),
      canManageUpi: true,
      canManageWebsite: true,
      smtpConfigured: false,
    });
  }
  if (pathname === '/api/admin/settings/website' && (method === 'PUT' || method === 'PATCH')) {
    Object.assign(db.settings, {
      ...(body?.storeName !== undefined ? { storeName: String(body.storeName) } : {}),
      ...(body?.publisherName !== undefined ? { publisherName: String(body.publisherName) } : {}),
      ...(body?.tagline !== undefined ? { tagline: String(body.tagline) } : {}),
      ...(body?.supportEmail !== undefined ? { supportEmail: String(body.supportEmail) } : {}),
      ...(body?.supportPhone !== undefined ? { supportPhone: String(body.supportPhone) } : {}),
      ...(body?.supportHours !== undefined ? { supportHours: String(body.supportHours) } : {}),
      ...(body?.announcementBanner !== undefined ? { announcementBanner: String(body.announcementBanner) } : {}),
      ...(body?.termsContent !== undefined ? { termsContent: String(body.termsContent) } : {}),
      ...(body?.privacyContent !== undefined ? { privacyContent: String(body.privacyContent) } : {}),
      ...(body?.refundContent !== undefined ? { refundContent: String(body.refundContent) } : {}),
      updatedAt: now,
    });
    saveDb(db);
    return ok({ settings: toAdminSettings(db.settings) });
  }
  if (pathname === '/api/admin/settings/upi' && (method === 'PUT' || method === 'PATCH')) {
    const upiId = String(body?.upiId || '').trim();
    if (upiId && !isValidUpiId(upiId)) {
      return fail('Please enter a valid UPI ID (for example: name@ybl).');
    }
    db.settings.upiId = upiId;
    db.settings.payeeName = String(body?.payeeName || '').trim();
    db.settings.upiNotePrefix = String(body?.upiNotePrefix || 'KBORDER').trim() || 'KBORDER';
    db.settings.upiDeepLinkEnabled = Boolean(body?.upiDeepLinkEnabled);
    db.settings.updatedAt = now;
    saveDb(db);
    return ok({
      settings: toAdminSettings(db.settings),
      paymentConfigured: isUpiPaymentConfigured(db.settings),
    });
  }
  if (pathname === '/api/admin/settings/upi/qr') {
    if (method === 'DELETE') {
      db.settings.upiQrImageUrl = null;
      db.settings.updatedAt = now;
      saveDb(db);
      return ok({ settings: toAdminSettings(db.settings), paymentConfigured: false });
    }
    const qrFile = form?.get('qr');
    if (qrFile instanceof File) {
      db.settings.upiQrImageUrl = await fileToDataUrl(qrFile);
      db.settings.updatedAt = now;
      saveDb(db);
      return ok({
        settings: toAdminSettings(db.settings),
        paymentConfigured: isUpiPaymentConfigured(db.settings),
      });
    }
    return fail('Please select a QR image file.');
  }

  if (pathname === '/api/admin/audit-logs' && method === 'GET') {
    return ok({ logs: db.auditLogs });
  }

  return fail(`Endpoint not available in static mode: ${pathname}`, 404);
}
