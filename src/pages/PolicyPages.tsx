import { CustomerLayout } from '../components/Layout';
import { useAuth } from '../context/AuthContext';

export function PolicyPage({ kind }: { kind: 'TERMS' | 'PRIVACY' | 'REFUND' | 'CONTACT' }) {
  const { publicInfo } = useAuth();

  if (kind === 'CONTACT') {
    return (
      <CustomerLayout>
        <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
          <p className="text-xs text-[#E2C87B]">Support</p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-[#F5F3EE]">
            Contact KARN BROTHERS
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#A19E95]">
            For manual UPI verification questions, download assistance, or account support, quote your Order Reference ID (for example, KB-2026-1001). Never send passwords, UPI PINs, or OTPs.
          </p>
          <dl className="mt-8 grid gap-6 border border-[#27272A] bg-[#121214] p-6 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[#A19E95]">Publisher</dt>
              <dd className="mt-1 text-sm font-medium text-[#F5F3EE]">
                {publicInfo?.publisherName || 'KARN BROTHERS PRIVATE LIMITED'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#A19E95]">Support Email</dt>
              <dd className="mt-1 text-sm font-medium text-[#E2C87B]">
                {publicInfo?.supportEmail || 'support@karnbrothers.in'}
              </dd>
            </div>
            {publicInfo?.supportPhone && (
              <div>
                <dt className="text-xs text-[#A19E95]">Support Phone</dt>
                <dd className="mt-1 text-sm font-medium tabular-nums text-[#F5F3EE]">
                  {publicInfo.supportPhone}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-[#A19E95]">Support Hours</dt>
              <dd className="mt-1 text-sm text-[#D8D4C9]">
                {publicInfo?.supportHours || 'Monday to Saturday, 10:00 AM – 6:00 PM IST'}
              </dd>
            </div>
          </dl>
        </div>
      </CustomerLayout>
    );
  }

  const map = {
    TERMS: {
      title: 'Terms of Service',
      body: publicInfo?.termsContent || 'Placeholder Terms of Service content.',
    },
    PRIVACY: {
      title: 'Privacy Policy',
      body: publicInfo?.privacyContent || 'Placeholder Privacy Policy content.',
    },
    REFUND: {
      title: 'Refund Policy',
      body: publicInfo?.refundContent || 'Placeholder Refund Policy content.',
    },
  }[kind];

  return (
    <CustomerLayout>
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
        <p className="text-xs text-[#E2C87B]">
          {publicInfo?.publisherName || 'KARN BROTHERS PRIVATE LIMITED'}
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-[#F5F3EE]">{map.title}</h1>
        <div className="mt-8 space-y-4 border border-[#27272A] bg-[#121214] p-6 text-sm leading-relaxed text-[#D8D4C9] whitespace-pre-line">
          {map.body}
        </div>
      </div>
    </CustomerLayout>
  );
}
