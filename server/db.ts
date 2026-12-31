import fs from 'node:fs';
import path from 'node:path';
import type {
  AdminProfile,
  AuditLogRecord,
  DatabaseSchema,
  ProductRecord,
  PublicAdminProfile,
  PublicProduct,
  PublicUser,
  StoreSettings,
  UserRecord,
} from '../src/shared/types';
import { getEffectivePriceInr, slugify } from '../src/shared/pricing';
import { createId, hashPassword } from './crypto';
import { buildSamplePdfBuffer } from './pdfGenerator';

const BASE_DATA_DIR = path.resolve(process.env.KB_DATA_DIR || path.join(process.cwd(), 'server', 'data'));
const BASE_STORAGE_DIR = path.resolve(process.env.KB_STORAGE_DIR || path.join(process.cwd(), 'server', 'storage'));

export const PRIVATE_PDF_DIR = path.join(BASE_STORAGE_DIR, 'private_pdfs');
export const PUBLIC_MEDIA_DIR = path.join(BASE_STORAGE_DIR, 'public_media');
export const PAYMENT_PROOFS_DIR = path.join(BASE_STORAGE_DIR, 'payment_proofs');
const DB_FILE = path.join(BASE_DATA_DIR, 'store.json');

export function ensureDirectories(): void {
  fs.mkdirSync(BASE_DATA_DIR, { recursive: true });
  fs.mkdirSync(PRIVATE_PDF_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_MEDIA_DIR, { recursive: true });
  fs.mkdirSync(PAYMENT_PROOFS_DIR, { recursive: true });
}

export function resolveSafeChildPath(baseDir: string, filename: string): string | null {
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName === '.' || cleanName === '..') return null;
  if (!/^[a-zA-Z0-9._\-]+$/.test(cleanName)) return null;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) return null;
  return resolvedTarget;
}

function defaultSettings(nowIso: string): StoreSettings {
  return {
    storeName: 'KARN BROTHERS',
    publisherName: 'KARN BROTHERS PRIVATE LIMITED',
    tagline: 'Precision-edited academic editions for board and annual exam excellence.',
    supportEmail: 'support@karnbrothers.in',
    supportPhone: '',
    supportHours: 'Monday to Saturday, 10:00 AM – 6:00 PM IST',
    announcementBanner: 'New Class 9 academic editions are now live with instant digital library access after payment verification.',
    requireEmailVerification: false,
    allowCouponStacking: false,
    upiId: '',
    payeeName: '',
    upiQrImageUrl: null,
    upiNotePrefix: 'KBORDER',
    upiDeepLinkEnabled: true,
    termsContent:
      'Placeholder Terms of Service — Edit this content in Admin > Website Settings.\n\n1. Digital Editions: All eBooks sold on KARN BROTHERS are licensed for personal, non-commercial study use by the purchasing student account.\n2. Account Integrity: Customers are responsible for maintaining the confidentiality of their login credentials.\n3. Manual UPI Verification: Orders are fulfilled only after an authorized administrator verifies the payment against the bank or UPI settlement record.',
    privacyContent:
      'Placeholder Privacy Policy — Edit this content in Admin > Website Settings.\n\n1. Data Minimization: We collect your email address, optional display name, order history, and manually submitted payment references solely to fulfill eBook orders and provide support.\n2. Security: Passwords are hashed using salted scrypt cryptography. We never ask for your email account password, card number, UPI PIN, or OTP.\n3. Access Control: Customers can only view their own orders and download their own approved eBooks.',
    refundContent:
      'Placeholder Refund Policy — Edit this content in Admin > Website Settings.\n\n1. Digital Goods: Because eBooks are digital publications delivered after verification, approved purchases are generally non-refundable once accessed.\n2. Duplicate or Failed Transfers: If a payment was debited twice or rejected during verification, contact support with your Order Reference and UTR for manual review.\n3. Verification Window: Manual UPI reviews are typically completed during published support hours.',
    updatedAt: nowIso,
  };
}

function createInitialSeedDatabase(): DatabaseSchema {
  const nowIso = new Date().toISOString();

  const classes = [
    {
      id: 'class-9',
      name: 'Class 9',
      slug: 'class-9',
      description: 'Complete exam preparation series: Sample Papers, MPQ, Examination Hacks, and Exam Cheat Sheets.',
      enabled: true,
      sortOrder: 1,
      isDemoSeed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'class-10',
      name: 'Class 10',
      slug: 'class-10',
      description: 'Board preparation series — upcoming editions managed directly from Admin.',
      enabled: true,
      sortOrder: 2,
      isDemoSeed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'class-11',
      name: 'Class 11',
      slug: 'class-11',
      description: 'Senior secondary foundations — ready for new uploads in Admin.',
      enabled: true,
      sortOrder: 3,
      isDemoSeed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'class-12',
      name: 'Class 12',
      slug: 'class-12',
      description: 'Board mastery editions — ready for new uploads in Admin.',
      enabled: true,
      sortOrder: 4,
      isDemoSeed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const subjects = [
    { id: 'subj-all-9', name: 'All Subjects', slug: 'all-subjects', classId: 'class-9', enabled: true, isDemoSeed: true, createdAt: nowIso, updatedAt: nowIso },
    { id: 'subj-math-9', name: 'Mathematics', slug: 'mathematics', classId: 'class-9', enabled: true, isDemoSeed: true, createdAt: nowIso, updatedAt: nowIso },
    { id: 'subj-sci-9', name: 'Science', slug: 'science', classId: 'class-9', enabled: true, isDemoSeed: true, createdAt: nowIso, updatedAt: nowIso },
    { id: 'subj-eng-9', name: 'English', slug: 'english', classId: 'class-9', enabled: true, isDemoSeed: true, createdAt: nowIso, updatedAt: nowIso },
    { id: 'subj-sst-9', name: 'Social Science', slug: 'social-science', classId: 'class-9', enabled: true, isDemoSeed: true, createdAt: nowIso, updatedAt: nowIso },
  ];

  const seedSpecs: Array<{
    id: string;
    title: string;
    subtitle: string;
    category: string;
    priceInr: number;
    description: string;
    highlights: string[];
    pageCount: number;
    coverImageUrl: string;
    pdfFileName: string;
    pdfLines: string[];
  }> = [
    {
      id: 'kb-c9-sample-paper-book',
      title: 'Sample Paper Book',
      subtitle: '10 Full-Length Sample Papers in One eBook',
      category: 'Sample Papers',
      priceInr: 69,
      description:
        'A single consolidated eBook containing 10 full-length Class 9 sample question papers designed strictly on exam blueprint patterns — not 10 separate purchases. Structured for timed mock practice with clear marking guidelines.',
      highlights: [
        'One complete eBook containing 10 full-length sample papers',
        'Aligned with Class 9 annual exam pattern and weightage',
        'Balanced mix of objective, short-answer, and long-answer sets',
        'Formatted cleanly for mobile, tablet, and desktop reading',
      ],
      pageCount: 148,
      coverImageUrl: '/src/assets/images/cover_sample_papers_1798718968344.jpg',
      pdfFileName: 'seed_class9_sample_paper_book.pdf',
      pdfLines: [
        'Edition Overview: ONE consolidated eBook containing 10 Sample Papers.',
        '',
        'Included Inside This Volume (Seed Preview Structure):',
        '  01. Sample Paper 1  - Full Syllabus Blueprint Set',
        '  02. Sample Paper 2  - Concept Application Set',
        '  03. Sample Paper 3  - High-Weightage Practice Set',
        '  04. Sample Paper 4  - Analytical & Competency Set',
        '  05. Sample Paper 5  - Time-Management Drill Set',
        '  06. Sample Paper 6  - Revision Benchmark Set',
        '  07. Sample Paper 7  - Numerical & Derivation Focus',
        '  08. Sample Paper 8  - Case-Based Questions Focus',
        '  09. Sample Paper 9  - Pre-Final Simulation Set',
        '  10. Sample Paper 10 - Grand Mastery Mock Paper',
        '',
        'Note for Admin: Upload your final complete PDF via Admin > eBooks.',
      ],
    },
    {
      id: 'kb-c9-mpq',
      title: 'Most Probable Questions (MPQ)',
      subtitle: 'High-Priority Exam Question Bank',
      category: 'Question Bank',
      priceInr: 49,
      description:
        'Curated high-probability questions selected from recurring school exam patterns, textbook exercises, and competency frameworks to sharpen final revision.',
      highlights: [
        'Chapter-wise high-probability question selection',
        'Structured from foundational concepts to high-scoring answers',
        'Ideal companion for focused pre-exam sprints',
        'Crisp print-ready PDF edition delivered to My Library',
      ],
      pageCount: 96,
      coverImageUrl: '/src/assets/images/cover_mpq_1798718968829.jpg',
      pdfFileName: 'seed_class9_mpq.pdf',
      pdfLines: [
        'Most Probable Questions (MPQ) - Class 9 Preview Edition',
        '',
        'Section A: Frequently Tested Concepts & Short Recall',
        'Section B: Structured 2-Mark and 3-Mark Answer Frameworks',
        'Section C: Long-Answer Derivations & Analytical Reasoning',
        'Section D: Case-Study & Assertion-Reason Practice',
        '',
        'Note for Admin: Replace this preview file with your published MPQ PDF.',
      ],
    },
    {
      id: 'kb-c9-exam-hacks',
      title: 'Examination Hacks',
      subtitle: 'Presentation, Timing & Scoring Strategy',
      category: 'Strategy Guide',
      priceInr: 29,
      description:
        'Practical, no-fluff strategies for answer presentation, reading-time allocation, avoiding careless errors, and securing full step-marking in Class 9 exams.',
      highlights: [
        'Minute-by-minute exam hall time-management framework',
        'Answer presentation templates that improve readability',
        'Common mistake checklist for numericals and definitions',
        'Quick 24-hour pre-exam revision protocol',
      ],
      pageCount: 54,
      coverImageUrl: '/src/assets/images/cover_exam_hacks_1798718971237.jpg',
      pdfFileName: 'seed_class9_exam_hacks.pdf',
      pdfLines: [
        'Examination Hacks - Class 9 Preview Edition',
        '',
        '01. The First 15 Minutes Reading Strategy',
        '02. Securing Every Step Mark in Long Answers',
        '03. Structuring Diagrams, Tables, and Key Terms',
        '04. High-Yield Error Checking in the Final 15 Minutes',
        '05. Active Recall & Spaced Revision Checklists',
        '',
        'Note for Admin: Replace this preview file with your published PDF.',
      ],
    },
    {
      id: 'kb-c9-cheat-sheets',
      title: 'Exam Cheat Sheets',
      subtitle: 'Rapid-Recall Formulas, Dates & Key Facts',
      category: 'Quick Revision',
      priceInr: 39,
      description:
        'Ultra-condensed visual summary sheets combining essential formulas, key definitions, reactions, theorems, and revision triggers for rapid last-minute review.',
      highlights: [
        'Single-glance formula and theorem summary tables',
        'High-retention bullet points designed for rapid recall',
        'Zero filler — strictly exam-relevant highlights',
        'Optimized for quick phone or tablet scanning',
      ],
      pageCount: 68,
      coverImageUrl: '/src/assets/images/cover_cheat_sheets_1798718971183.jpg',
      pdfFileName: 'seed_class9_cheat_sheets.pdf',
      pdfLines: [
        'Exam Cheat Sheets - Class 9 Preview Edition',
        '',
        'Included Quick-Revision Modules:',
        '  - Formula & Theorem Reference Tables',
        '  - Essential Definitions & Key Terminology',
        '  - High-Frequency Differences & Comparisons',
        '  - Last-Night Revision Checklist',
        '',
        'Note for Admin: Replace this preview file with your published PDF.',
      ],
    },
  ];

  const products: ProductRecord[] = seedSpecs.map((spec) => {
    const pdfBuffer = buildSamplePdfBuffer({
      title: spec.title,
      subtitle: spec.subtitle,
      className: 'Class 9',
      lines: spec.pdfLines,
    });
    const pdfPath = resolveSafeChildPath(PRIVATE_PDF_DIR, spec.pdfFileName);
    if (pdfPath) {
      fs.writeFileSync(pdfPath, pdfBuffer);
    }

    return {
      id: spec.id,
      title: spec.title,
      slug: slugify(spec.title),
      subtitle: spec.subtitle,
      classId: 'class-9',
      subjectId: 'subj-all-9',
      category: spec.category,
      description: spec.description,
      highlights: spec.highlights,
      pageCount: spec.pageCount,
      language: 'English',
      priceInr: spec.priceInr,
      salePriceInr: null,
      status: 'PUBLISHED',
      coverImageUrl: spec.coverImageUrl,
      privatePdfKey: spec.pdfFileName,
      pdfOriginalName: `${spec.title.replace(/\s+/g, '_')}_Sample_Preview.pdf`,
      pdfSizeBytes: pdfBuffer.length,
      isDemoSeed: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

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
    settings: defaultSettings(nowIso),
    auditLogs: [
      {
        id: createId('aud'),
        action: 'SYSTEM_SEED_INITIALIZED',
        actorUserId: null,
        actorEmail: 'system',
        actorRole: 'SYSTEM',
        targetType: 'STORE',
        targetId: 'initial-seed',
        summary: 'Initialized default Classes 9–12 and 4 Class 9 sample catalog eBooks (labelled as replaceable seed items).',
        createdAt: nowIso,
      },
    ],
    meta: {
      version: 1,
      seededAt: nowIso,
      orderSequence: 1000,
    },
  };
}

let cachedDb: DatabaseSchema | null = null;
let writeQueue: Promise<unknown> = Promise.resolve();

function loadFromDisk(): DatabaseSchema {
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialSeedDatabase();
    writeAtomically(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  return JSON.parse(raw) as DatabaseSchema;
}

function writeAtomically(db: DatabaseSchema): void {
  ensureDirectories();
  const tmpFile = `${DB_FILE}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function readDb(): DatabaseSchema {
  if (!cachedDb) {
    cachedDb = loadFromDisk();
  }
  return cachedDb;
}

/**
 * Serialized transactional updater to prevent race conditions during
 * coupon redemption, order creation, payment approval, and admin setup.
 */
export function withTransaction<T>(fn: (db: DatabaseSchema) => T | Promise<T>): Promise<T> {
  const next = writeQueue.then(async () => {
    const db = readDb();
    const result = await fn(db);
    writeAtomically(db);
    return result;
  });
  writeQueue = next.catch(() => {});
  return next;
}

export async function bootstrapEnvMasterAdminIfConfigured(): Promise<void> {
  const envEmail = process.env.MASTER_ADMIN_EMAIL?.trim().toLowerCase();
  const envPassword = process.env.MASTER_ADMIN_PASSWORD || '';
  if (!envEmail || envPassword.length < 8) return;

  await withTransaction(async (db) => {
    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(envPassword);
    let user = db.users.find((u) => u.email === envEmail);
    if (!user) {
      user = {
        id: createId('usr'),
        email: envEmail,
        displayName: 'Master Admin',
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
      user.emailVerified = true;
      user.status = 'ACTIVE';
      user.isAdmin = true;
      user.updatedAt = nowIso;
    }

    const existingProfile = db.adminProfiles.find((a) => a.userId === user!.id);
    if (!existingProfile) {
      db.adminProfiles.push({
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        role: 'MASTER_ADMIN',
        permissions: [
          'VIEW_OVERVIEW',
          'MANAGE_PRODUCTS',
          'MANAGE_CLASSES',
          'MANAGE_COUPONS',
          'VIEW_ORDERS',
          'VERIFY_PAYMENTS',
          'MANAGE_UPI_SETTINGS',
          'MANAGE_CUSTOMERS',
          'MANAGE_ADMINS',
          'MANAGE_WEBSITE_SETTINGS',
          'VIEW_REPORTS',
          'VIEW_AUDIT_LOGS',
        ],
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      existingProfile.role = 'MASTER_ADMIN';
      existingProfile.active = true;
      existingProfile.updatedAt = nowIso;
    }

    appendAuditLog(db, {
      action: 'MASTER_ADMIN_ENV_SYNC',
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'MASTER_ADMIN',
      targetType: 'ADMIN',
      targetId: user.id,
      summary: 'Master Admin account synchronized from server environment variables.',
    });
  });
}

export function appendAuditLog(
  db: DatabaseSchema,
  input: Omit<AuditLogRecord, 'id' | 'createdAt'>
): AuditLogRecord {
  const entry: AuditLogRecord = {
    id: createId('aud'),
    createdAt: new Date().toISOString(),
    ...input,
  };
  db.auditLogs.unshift(entry);
  if (db.auditLogs.length > 5000) {
    db.auditLogs.length = 5000;
  }
  return entry;
}

export function toPublicAdminProfile(profile: AdminProfile | null | undefined): PublicAdminProfile | null {
  if (!profile) return null;
  return {
    userId: profile.userId,
    email: profile.email,
    displayName: profile.displayName,
    role: profile.role,
    permissions: [...profile.permissions],
    active: profile.active,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export function toPublicUser(user: UserRecord, adminProfile?: AdminProfile | null): PublicUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    emailVerified: user.emailVerified,
    status: user.status,
    isAdmin: user.isAdmin,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    adminProfile: toPublicAdminProfile(adminProfile),
  };
}

export function toPublicProduct(product: ProductRecord): PublicProduct {
  return {
    id: product.id,
    title: product.title,
    slug: product.slug,
    subtitle: product.subtitle,
    classId: product.classId,
    subjectId: product.subjectId,
    category: product.category,
    description: product.description,
    highlights: [...product.highlights],
    pageCount: product.pageCount,
    language: product.language,
    priceInr: product.priceInr,
    salePriceInr: product.salePriceInr,
    effectivePriceInr: getEffectivePriceInr(product),
    status: product.status,
    coverImageUrl: product.coverImageUrl,
    hasPdfFile: Boolean(product.privatePdfKey),
    pdfOriginalName: product.pdfOriginalName,
    pdfSizeBytes: product.pdfSizeBytes,
    isDemoSeed: product.isDemoSeed,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
