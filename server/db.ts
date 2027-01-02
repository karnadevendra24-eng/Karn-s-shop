import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AdminProfile,
  DatabaseSchema,
  ProductRecord,
  StoreClass,
  StoreSettings,
  StoreSubject,
  UserRecord,
} from '../src/shared/types.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/shared/types.js';
import { hashPassword, makeId } from './crypto.js';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const IS_VERCEL = Boolean(process.env.VERCEL);

export const BUNDLED_PUBLIC_MEDIA_DIR = path.join(ROOT_DIR, 'public', 'media');

export const DATA_DIR = process.env.KB_DATA_DIR
  ? path.resolve(process.env.KB_DATA_DIR)
  : IS_VERCEL
    ? path.join(os.tmpdir(), 'karn-brothers-data')
    : path.join(ROOT_DIR, 'server', 'data');

export const STORAGE_DIR = process.env.KB_STORAGE_DIR
  ? path.resolve(process.env.KB_STORAGE_DIR)
  : IS_VERCEL
    ? path.join(os.tmpdir(), 'karn-brothers-storage')
    : path.join(ROOT_DIR, 'server', 'storage');

export const PUBLIC_MEDIA_DIR = path.join(STORAGE_DIR, 'public_media');
export const PRIVATE_PDFS_DIR = path.join(STORAGE_DIR, 'private_pdfs');
export const PAYMENT_PROOFS_DIR = path.join(STORAGE_DIR, 'payment_proofs');
export const STORE_FILE = path.join(DATA_DIR, 'store.json');

export function ensureDirectories(): void {
  for (const dir of [DATA_DIR, STORAGE_DIR, PUBLIC_MEDIA_DIR, PRIVATE_PDFS_DIR, PAYMENT_PROOFS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function hasPublicMediaAsset(filename: string): boolean {
  return (
    fs.existsSync(path.join(PUBLIC_MEDIA_DIR, filename)) ||
    fs.existsSync(path.join(BUNDLED_PUBLIC_MEDIA_DIR, filename))
  );
}

function createInitialSeed(): DatabaseSchema {
  const now = new Date().toISOString();
  const hasMathsCover = hasPublicMediaAsset('cover-1798723751441-zwFhOnJp.jpg');
  const hasPhonePeQr = hasPublicMediaAsset('upi-qr-phonepe.jpg');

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
      coverImageUrl: hasMathsCover ? '/media/cover-1798723751441-zwFhOnJp.jpg' : '',
      privatePdfKey: null,
      pdfOriginalName: null,
      pdfSizeBytes: null,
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
    upiQrImageUrl: hasPhonePeQr ? '/media/upi-qr-phonepe.jpg' : null,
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
        action: 'STORE_INITIALIZED',
        actorUserId: null,
        actorEmail: 'system',
        actorRole: 'SYSTEM',
        targetType: 'STORE',
        targetId: 'store',
        summary: 'Initialized KARN BROTHERS store with preserved catalog cover and live PhonePe UPI QR settings.',
        createdAt: now,
      },
    ],
    carts: {},
    meta: {
      version: 1,
      seededAt: now,
      orderSequence: 1000,
    },
  };
}

function readDbFromDisk(): DatabaseSchema {
  ensureDirectories();
  if (!fs.existsSync(STORE_FILE)) {
    const seed = createInitialSeed();
    writeDbToDisk(seed);
    return seed;
  }
  const raw = fs.readFileSync(STORE_FILE, 'utf8');
  const parsed = JSON.parse(raw) as DatabaseSchema;
  if (!parsed.carts || typeof parsed.carts !== 'object') {
    parsed.carts = {};
  }
  return parsed;
}

function writeDbToDisk(db: DatabaseSchema): void {
  ensureDirectories();
  const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

let txQueue: Promise<unknown> = Promise.resolve();

export function readDb(): DatabaseSchema {
  return readDbFromDisk();
}

export function withTransaction<T>(fn: (db: DatabaseSchema) => Promise<T> | T): Promise<T> {
  const run = txQueue.then(async () => {
    const db = readDbFromDisk();
    const result = await fn(db);
    writeDbToDisk(db);
    return result;
  });
  txQueue = run.catch(() => undefined);
  return run;
}

export const DEFAULT_LOCKED_MASTER_ADMIN_EMAIL = 'karnadevendra24@gmail.com';

export function getLockedMasterAdminEmail(): string {
  const envEmail = process.env.MASTER_ADMIN_EMAIL?.trim().toLowerCase();
  return envEmail || DEFAULT_LOCKED_MASTER_ADMIN_EMAIL;
}

export async function bootstrapEnvMasterAdmin(): Promise<void> {
  const lockedEmail = getLockedMasterAdminEmail();
  const envPassword = process.env.MASTER_ADMIN_PASSWORD || '';
  const hasEnvPassword = envPassword.length >= 8;

  await withTransaction(async (db) => {
    const now = new Date().toISOString();
    let changed = false;

    // Always strip any admin access that does not belong to the single locked owner account.
    const removedAdmins = db.adminProfiles.filter(
      (a) => a.email.trim().toLowerCase() !== lockedEmail || a.role !== 'MASTER_ADMIN'
    );
    if (removedAdmins.length > 0) {
      const removedIds = new Set(removedAdmins.map((a) => a.userId));
      db.adminProfiles = db.adminProfiles.filter(
        (a) => a.email.trim().toLowerCase() === lockedEmail && a.role === 'MASTER_ADMIN'
      );
      db.sessions = db.sessions.filter((s) => !removedIds.has(s.userId));
      changed = true;
      db.auditLogs.unshift({
        id: makeId('aud'),
        action: 'UNAUTHORIZED_ADMINS_REVOKED',
        actorUserId: null,
        actorEmail: 'system',
        actorRole: 'SYSTEM',
        targetType: 'ADMIN',
        targetId: null,
        summary: `Revoked ${removedAdmins.length} non-owner admin profile(s) and their sessions under single Master Admin lock.`,
        createdAt: now,
      });
    }

    // Ensure no other user carries the legacy isAdmin flag.
    for (const u of db.users) {
      if (u.email.trim().toLowerCase() !== lockedEmail && u.isAdmin) {
        u.isAdmin = false;
        u.updatedAt = now;
        changed = true;
      }
    }

    if (hasEnvPassword) {
      let user: UserRecord | undefined = db.users.find(
        (u) => u.email.trim().toLowerCase() === lockedEmail
      );
      const nextHash = await hashPassword(envPassword);
      if (!user) {
        user = {
          id: makeId('usr'),
          email: lockedEmail,
          displayName: 'Master Admin',
          passwordHash: nextHash,
          emailVerified: true,
          status: 'ACTIVE',
          isAdmin: true,
          createdAt: now,
          updatedAt: now,
        };
        db.users.push(user);
      } else {
        user.email = lockedEmail;
        user.isAdmin = true;
        user.status = 'ACTIVE';
        user.emailVerified = true;
        user.passwordHash = nextHash;
        user.updatedAt = now;
      }

      db.adminProfiles = [
        {
          userId: user.id,
          email: lockedEmail,
          displayName: user.displayName || 'Master Admin',
          role: 'MASTER_ADMIN',
          permissions: [...DEFAULT_ROLE_PERMISSIONS.MASTER_ADMIN],
          active: true,
          createdAt: now,
          updatedAt: now,
        },
      ];

      // Invalidate all existing sessions on env-enforced lock boot so compromised cookies stop working immediately.
      db.sessions = [];
      changed = true;
      db.auditLogs.unshift({
        id: makeId('aud'),
        action: 'MASTER_ADMIN_LOCK_ENFORCED',
        actorUserId: user.id,
        actorEmail: lockedEmail,
        actorRole: 'MASTER_ADMIN',
        targetType: 'ADMIN',
        targetId: user.id,
        summary: `Enforced single Master Admin lock for ${lockedEmail} from environment variables and cleared all prior sessions.`,
        createdAt: now,
      });
    }

    if (changed && db.auditLogs.length > 500) {
      db.auditLogs.length = 500;
    }
  });
}

export function listOrphanFiles(db: DatabaseSchema): {
  orphanMedia: string[];
  orphanPdfs: string[];
} {
  ensureDirectories();
  const usedMedia = new Set<string>();
  const usedPdfs = new Set<string>();

  if (db.settings.upiQrImageUrl?.startsWith('/media/')) {
    usedMedia.add(path.basename(db.settings.upiQrImageUrl));
  }
  for (const p of db.products) {
    if (p.coverImageUrl?.startsWith('/media/')) {
      usedMedia.add(path.basename(p.coverImageUrl));
    }
    if (p.privatePdfKey) {
      usedPdfs.add(path.basename(p.privatePdfKey));
    }
  }

  const orphanMedia = fs.existsSync(PUBLIC_MEDIA_DIR)
    ? fs.readdirSync(PUBLIC_MEDIA_DIR).filter((f) => !usedMedia.has(f))
    : [];
  const orphanPdfs = fs.existsSync(PRIVATE_PDFS_DIR)
    ? fs.readdirSync(PRIVATE_PDFS_DIR).filter((f) => !usedPdfs.has(f))
    : [];

  return { orphanMedia, orphanPdfs };
}
