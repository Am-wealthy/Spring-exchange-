export interface NigerianBankOption {
  code: string;
  name: string;
}

/**
 * Curated NIP bank & licensed fintech directory supported by GTCO Squad Payout API.
 * Codes follow NIBSS / NIP institution codes used by Squad `/payout/account/lookup` & `/payout/transfer`.
 */
export const NIGERIAN_BANKS: readonly NigerianBankOption[] = [
  { code: '000014', name: 'Access Bank' },
  { code: '000013', name: 'GTBank (Guaranty Trust Bank)' },
  { code: '000015', name: 'Zenith Bank' },
  { code: '000004', name: 'United Bank for Africa (UBA)' },
  { code: '000016', name: 'First Bank of Nigeria' },
  { code: '000007', name: 'Fidelity Bank' },
  { code: '000003', name: 'First City Monument Bank (FCMB)' },
  { code: '000001', name: 'Sterling Bank' },
  { code: '000018', name: 'Union Bank of Nigeria' },
  { code: '000017', name: 'Wema Bank' },
  { code: '000008', name: 'Polaris Bank' },
  { code: '000012', name: 'Stanbic IBTC Bank' },
  { code: '000010', name: 'Ecobank Nigeria' },
  { code: '000002', name: 'Keystone Bank' },
  { code: '000011', name: 'Unity Bank' },
  { code: '000006', name: 'Jaiz Bank' },
  { code: '000023', name: 'Providus Bank' },
  { code: '000022', name: 'SunTrust Bank' },
  { code: '000026', name: 'Taj Bank' },
  { code: '000027', name: 'Globus Bank' },
  { code: '000025', name: 'Titan Trust Bank' },
  { code: '000031', name: 'Premium Trust Bank' },
  { code: '100004', name: 'OPay Digital Services (OPay)' },
  { code: '100033', name: 'PalmPay' },
  { code: '090267', name: 'Kuda Microfinance Bank' },
  { code: '090405', name: 'Moniepoint Microfinance Bank' },
];

export const BANK_BY_CODE = new Map<string, NigerianBankOption>(
  NIGERIAN_BANKS.map((bank) => [bank.code, bank])
);

export const MIN_VENDOR_WITHDRAWAL_NAIRA = 500;
export const MAX_VENDOR_WITHDRAWAL_NAIRA = 5_000_000;

export function findNigerianBank(bankCode: string): NigerianBankOption | null {
  const normalized = String(bankCode || '').trim();
  return BANK_BY_CODE.get(normalized) || null;
}

export function isValidNubanAccountNumber(accountNumber: string): boolean {
  return /^\d{10}$/.test(String(accountNumber || '').trim());
}

export function validateVendorWithdrawalInput(input: {
  amountNaira: unknown;
  bankCode: unknown;
  accountNumber: unknown;
  accountName: unknown;
}):
  | {
      ok: true;
      amountNaira: number;
      bankCode: string;
      bankName: string;
      accountNumber: string;
      accountName: string;
    }
  | { ok: false; error: string } {
  const amountNaira = Number(input.amountNaira);
  if (
    !Number.isFinite(amountNaira) ||
    !Number.isInteger(amountNaira) ||
    amountNaira < MIN_VENDOR_WITHDRAWAL_NAIRA ||
    amountNaira > MAX_VENDOR_WITHDRAWAL_NAIRA
  ) {
    return {
      ok: false,
      error: `Withdrawal amount must be a whole Naira amount between ₦${MIN_VENDOR_WITHDRAWAL_NAIRA.toLocaleString('en-NG')} and ₦${MAX_VENDOR_WITHDRAWAL_NAIRA.toLocaleString('en-NG')}.`,
    };
  }

  const bankCode = String(input.bankCode || '').trim();
  const bank = findNigerianBank(bankCode);
  if (!bank) {
    return { ok: false, error: 'Unsupported bank code selected. Please pick a bank from the list.' };
  }

  const accountNumber = String(input.accountNumber || '').trim();
  if (!isValidNubanAccountNumber(accountNumber)) {
    return { ok: false, error: 'Account number must be exactly 10 digits (NUBAN).' };
  }

  const accountName = String(input.accountName || '').trim().replace(/\s+/g, ' ');
  if (accountName.length < 3 || accountName.length > 120) {
    return {
      ok: false,
      error: 'Please verify the bank account first so the account holder name is confirmed.',
    };
  }

  return {
    ok: true,
    amountNaira,
    bankCode: bank.code,
    bankName: bank.name,
    accountNumber,
    accountName,
  };
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

/**
 * Prevents Open Redirect attacks on payment callback URLs by allowing only
 * same-origin or explicitly configured application origins.
 */
export function resolveAllowedCallbackUrl(
  requestedCallbackUrl: unknown,
  allowedOrigins: string[],
  fallbackOrigin: string
): string {
  const safeFallbackOrigin = fallbackOrigin.replace(/\/+$/, '');
  if (typeof requestedCallbackUrl !== 'string' || !requestedCallbackUrl.trim()) {
    return safeFallbackOrigin;
  }

  const normalizedAllowed = new Set(
    allowedOrigins
      .map((origin) => {
        try {
          return new URL(origin).origin;
        } catch {
          return '';
        }
      })
      .filter(Boolean)
  );
  if (safeFallbackOrigin) {
    try {
      normalizedAllowed.add(new URL(safeFallbackOrigin).origin);
    } catch {
      // ignore invalid fallback
    }
  }

  try {
    const parsed = new URL(requestedCallbackUrl.trim());
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      normalizedAllowed.has(parsed.origin)
    ) {
      return parsed.toString();
    }
  } catch {
    // Reject non-URLs or relative protocol tricks like //evil.com
  }

  return safeFallbackOrigin;
}
