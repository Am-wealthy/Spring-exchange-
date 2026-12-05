import React, { useCallback, useEffect, useState } from 'react';
import {
  Wallet,
  PlusCircle,
  RefreshCw,
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Mail,
  Landmark,
  ShieldCheck,
} from 'lucide-react';
import {
  createIdempotencyKey,
  getEdgeFunctionUrl,
  getSupabaseAccessToken,
  signInWithSupabasePassword,
  signUpWithSupabasePassword,
  supabase,
  SUPABASE_ANON_KEY,
} from '../lib/supabase';
import { getFirebaseIdToken } from '../lib/firebase';
import { NIGERIAN_BANKS, type NigerianBankOption } from '../utils/nigerianBanks';
import {
  type BackendAuthSuccessPayload,
  isSupabaseFallbackError,
  validateAuthFormInputs,
} from '../utils/authValidation';
import { StudentProfile } from '../types';

interface WalletLedgerItem {
  id: string;
  type: 'credit' | 'debit';
  category: string;
  amountNaira: number;
  reference: string;
  status: 'pending' | 'success' | 'failed' | 'reversed';
  description: string;
  createdAt: string;
}

interface WalletSectionProps {
  profile: StudentProfile;
  onSignInGoogle?: () => void;
  onBackendAuthenticated?: (payload: BackendAuthSuccessPayload) => Promise<void> | void;
  refreshTrigger?: number;
  onBalanceSynced?: (balanceNaira: number) => void;
}

const QUICK_AMOUNTS = [500, 1000, 2000, 5000];

function formatCategoryLabel(category: string): string {
  switch (category) {
    case 'wallet_funding':
      return 'Wallet Funding (Squad GTCO)';
    case 'order_escrow':
      return 'Order Escrow Hold';
    case 'order_payout':
      return 'Seller Order Payout';
    case 'order_refund':
      return 'Dispute / Order Refund';
    case 'platform_commission':
      return 'Platform Commission (5%)';
    case 'skill_escrow':
      return 'Service Booking Escrow';
    case 'skill_payout':
      return 'Service Booking Payout';
    case 'ad_payment':
      return 'Spring Market Ad Payment';
    case 'ad_refund':
      return 'Rejected Ad Auto-Refund';
    case 'admin_withdrawal':
      return 'Admin Withdrawal';
    case 'vendor_withdrawal':
      return 'Bank Withdrawal (Squad Payout)';
    case 'withdrawal_reversal':
      return 'Withdrawal Refunded to Wallet';
    default:
      return category.replace(/_/g, ' ');
  }
}

export const WalletSection: React.FC<WalletSectionProps> = ({
  profile,
  onSignInGoogle,
  onBackendAuthenticated,
  refreshTrigger = 0,
  onBalanceSynced,
}) => {
  const [balanceNaira, setBalanceNaira] = useState<number>(profile.walletBalance ?? 0);
  const [escrowBalanceNaira, setEscrowBalanceNaira] = useState<number>(0);
  const [transactions, setTransactions] = useState<WalletLedgerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [authNeeded, setAuthNeeded] = useState(false);

  const onBalanceSyncedRef = React.useRef(onBalanceSynced);
  onBalanceSyncedRef.current = onBalanceSynced;
  const fallbackWalletBalanceRef = React.useRef(Number(profile.walletBalance ?? 0));
  fallbackWalletBalanceRef.current = Number(profile.walletBalance ?? 0);
  const lastSyncedBalanceRef = React.useRef<number | null>(null);

  // Funding form state
  const [amountInput, setAmountInput] = useState('1000');
  const [isFunding, setIsFunding] = useState(false);
  const [fundError, setFundError] = useState<string | null>(null);
  const [checkoutData, setCheckoutData] = useState<{
    checkoutUrl: string;
    transactionRef: string;
    amountNaira: number;
  } | null>(null);

  // Email/password wallet login fallback state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [emailInput, setEmailInput] = useState(profile.email || '');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [fullNameInput, setFullNameInput] = useState(profile.name || '');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);

  // Vendor Bank Withdrawal state
  const [bankOptions, setBankOptions] = useState<readonly NigerianBankOption[]>(NIGERIAN_BANKS);
  const [withdrawBankCode, setWithdrawBankCode] = useState(NIGERIAN_BANKS[0]?.code || '000014');
  const [withdrawAccountNumber, setWithdrawAccountNumber] = useState('');
  const [verifiedAccountName, setVerifiedAccountName] = useState('');
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [isResolvingAccount, setIsResolvingAccount] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUser = sessionData.session?.user;

      if (!sessionUser) {
        if (profile.isGoogleSignedIn && profile.email) {
          setAuthNeeded(false);
          setBalanceNaira(fallbackWalletBalanceRef.current);
          setEscrowBalanceNaira(0);
          setTransactions([]);
        } else {
          setAuthNeeded(true);
          setBalanceNaira(0);
          setEscrowBalanceNaira(0);
          setTransactions([]);
        }
        return;
      }

      setAuthNeeded(false);

      const [profRes, txRes, escrowOrdersRes] = await Promise.all([
        supabase
          .from('profiles')
          .select('wallet_balance')
          .eq('id', sessionUser.id)
          .single(),
        supabase
          .from('wallet_transactions')
          .select('id, type, category, amount, reference, status, created_at')
          .eq('user_id', sessionUser.id)
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('orders')
          .select('total_amount')
          .eq('buyer_id', sessionUser.id)
          .in('status', ['paid', 'preparing', 'shipped', 'delivered_by_vendor', 'disputed'])
          .limit(20),
      ]);

      if (!profRes.error && profRes.data) {
        const nextBalance = Number(profRes.data.wallet_balance || 0);
        setBalanceNaira(nextBalance);
        if (lastSyncedBalanceRef.current !== nextBalance) {
          lastSyncedBalanceRef.current = nextBalance;
          onBalanceSyncedRef.current?.(nextBalance);
        }
      }

      if (!escrowOrdersRes.error && Array.isArray(escrowOrdersRes.data)) {
        const held = escrowOrdersRes.data.reduce(
          (sum, row) => sum + Number(row.total_amount || 0),
          0
        );
        setEscrowBalanceNaira(held);
      }

      if (!txRes.error && Array.isArray(txRes.data)) {
        setTransactions(
          txRes.data.map((row) => ({
            id: row.id,
            type: row.type === 'credit' ? 'credit' : 'debit',
            category: row.category,
            amountNaira: Number(row.amount || 0),
            reference: row.reference,
            status: row.status,
            description: formatCategoryLabel(row.category),
            createdAt: row.created_at,
          }))
        );
      }
    } catch {
      // Keep UI resilient
    } finally {
      setLoading(false);
      setHasLoadedOnce(true);
    }
  }, [profile.email, profile.isGoogleSignedIn]);

  useEffect(() => {
    void loadWallet();
  }, [loadWallet, refreshTrigger]);

  useEffect(() => {
    let active = true;
    const fetchBanks = async () => {
      const token = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
      if (!token) return;
      try {
        const res = await fetch('/api/wallet/banks', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (active && res.ok && Array.isArray(data?.banks) && data.banks.length > 0) {
          setBankOptions(data.banks);
        }
      } catch {
        // Keep curated NIGERIAN_BANKS list
      }
    };
    void fetchBanks();
    return () => {
      active = false;
    };
  }, [authNeeded]);

  const handleBackendAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    const validation = validateAuthFormInputs({
      mode: authMode === 'register' ? 'signup' : 'signin',
      email: emailInput,
      password: passwordInput,
      confirmPassword: confirmPasswordInput,
      fullName: fullNameInput || emailInput.split('@')[0],
    });
    if (!validation.valid) {
      setAuthError(validation.error || 'Please check your credentials.');
      return;
    }

    setIsSubmittingAuth(true);
    try {
      if (authMode === 'register') {
        try {
          const res = await signUpWithSupabasePassword(
            validation.trimmedEmail,
            passwordInput,
            validation.trimmedFullName
          );
          if (!res.session) {
            setAuthNotice(
              'Account created! Check your email inbox to confirm your address before signing in.'
            );
            setAuthMode('login');
            setPasswordInput('');
            setConfirmPasswordInput('');
            return;
          }
        } catch (sbErr: unknown) {
          if (!isSupabaseFallbackError(sbErr, 'signup')) {
            throw sbErr;
          }
          const backendRes = await fetch('/api/auth/register', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({
              email: validation.trimmedEmail,
              password: passwordInput,
              fullName: validation.trimmedFullName,
            }),
          });
          const backendData = (await backendRes.json().catch(() => null)) as
            | (BackendAuthSuccessPayload & { success?: boolean; error?: string })
            | null;
          if (!backendRes.ok || !backendData?.success || !backendData?.user) {
            throw new Error(backendData?.error || 'Could not create account.');
          }
          await onBackendAuthenticated?.({
            user: backendData.user,
            accessToken: backendData.accessToken || '',
            isNewRegistration: true,
            claimedPreviewAdmin: backendData.claimedPreviewAdmin,
          });
        }
      } else {
        try {
          await signInWithSupabasePassword(validation.trimmedEmail, passwordInput);
        } catch (sbErr: unknown) {
          if (!isSupabaseFallbackError(sbErr, 'signin')) {
            throw sbErr;
          }
          const backendRes = await fetch('/api/auth/login', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({
              email: validation.trimmedEmail,
              password: passwordInput,
            }),
          });
          const backendData = (await backendRes.json().catch(() => null)) as
            | (BackendAuthSuccessPayload & { success?: boolean; error?: string })
            | null;
          if (!backendRes.ok || !backendData?.success || !backendData?.user) {
            throw new Error(backendData?.error || 'Invalid email or password.');
          }
          await onBackendAuthenticated?.({
            user: backendData.user,
            accessToken: backendData.accessToken || '',
            isNewRegistration: false,
          });
        }
      }
      setPasswordInput('');
      setConfirmPasswordInput('');
      setAuthNeeded(false);
      await loadWallet();
    } catch (err: any) {
      setAuthError(err?.message || 'Authentication failed.');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleFundWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFundError(null);
    setCheckoutData(null);

    const numericAmount = Number(amountInput);
    if (!Number.isFinite(numericAmount) || numericAmount < 100) {
      setFundError('Minimum wallet top-up is ₦100.');
      return;
    }

    if (!profile.email && !(await getSupabaseAccessToken())) {
      setAuthNeeded(true);
      setFundError('Please sign in before funding your wallet.');
      return;
    }

    setIsFunding(true);
    try {
      const token = await getSupabaseAccessToken();
      if (token) {
        const res = await fetch(getEdgeFunctionUrl('initialize-squad-payment'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            apikey: SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            amount: numericAmount,
            callbackUrl: window.location.origin,
          }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success && data?.checkout_url) {
          setCheckoutData({
            checkoutUrl: data.checkout_url,
            transactionRef: data.transaction_ref,
            amountNaira: Number(data.amount_naira ?? numericAmount),
          });
          await loadWallet();
          return;
        }
      }

      // Direct backend Squad initiation (authenticated)
      const authToken = token || (await getFirebaseIdToken());
      const backendRes = await fetch('/api/payments/squad/initiate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          email: profile.email,
          amountNaira: numericAmount,
          orderNumber: `WALLET-${Date.now()}`,
          listingTitle: 'Spring Market Wallet Top-Up',
          listingType: 'product',
          buyerName: profile.name,
          callbackUrl: window.location.origin,
        }),
      });
      const backendData = await backendRes.json().catch(() => null);
      if (!backendRes.ok || !backendData?.success || !backendData?.checkoutUrl) {
        setFundError(backendData?.error || 'Could not initialize Squad wallet top-up.');
        return;
      }

      setCheckoutData({
        checkoutUrl: backendData.checkoutUrl,
        transactionRef: backendData.transactionRef,
        amountNaira: Number(backendData.amountNaira ?? numericAmount),
      });
    } catch {
      setFundError('Failed to connect to Squad payment service.');
    } finally {
      setIsFunding(false);
    }
  };

  const handleResolveBankAccount = async () => {
    setWithdrawError(null);
    setWithdrawSuccess(null);
    setVerifiedAccountName('');

    const cleanAcct = withdrawAccountNumber.trim();
    if (!/^\d{10}$/.test(cleanAcct)) {
      setWithdrawError('Enter a valid 10-digit Nigerian NUBAN account number.');
      return;
    }

    const token = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
    if (!token) {
      setWithdrawError('Please sign in first to verify a payout bank account.');
      return;
    }

    setIsResolvingAccount(true);
    try {
      const res = await fetch('/api/wallet/resolve-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          bankCode: withdrawBankCode,
          accountNumber: cleanAcct,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.accountName) {
        setWithdrawError(data?.error || 'Could not confirm account holder name.');
        return;
      }
      setVerifiedAccountName(String(data.accountName));
    } catch {
      setWithdrawError('Unable to reach bank verification service right now.');
    } finally {
      setIsResolvingAccount(false);
    }
  };

  const handleBankWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError(null);
    setWithdrawSuccess(null);

    const amount = Math.round(Number(withdrawAmountInput));
    if (!Number.isFinite(amount) || amount < 500) {
      setWithdrawError('Minimum bank withdrawal is ₦500.');
      return;
    }
    if (amount > balanceNaira) {
      setWithdrawError(
        `Insufficient available balance (₦${balanceNaira.toLocaleString('en-NG')}).`
      );
      return;
    }
    if (!/^\d{10}$/.test(withdrawAccountNumber.trim()) || !verifiedAccountName.trim()) {
      setWithdrawError('Verify your 10-digit bank account first before withdrawing.');
      return;
    }

    const token = await getSupabaseAccessToken();
    if (!token) {
      setWithdrawError('Supabase wallet session required. Please refresh or sign in again.');
      return;
    }

    setIsWithdrawing(true);
    try {
      const res = await fetch('/api/wallet/withdraw', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          amountNaira: amount,
          bankCode: withdrawBankCode,
          accountNumber: withdrawAccountNumber.trim(),
          accountName: verifiedAccountName.trim(),
          idempotencyKey: createIdempotencyKey(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        if (typeof data?.newBalanceNaira === 'number') {
          setBalanceNaira(data.newBalanceNaira);
          onBalanceSyncedRef.current?.(data.newBalanceNaira);
        }
        setWithdrawError(data?.error || 'Bank transfer could not be completed.');
        await loadWallet();
        return;
      }

      if (typeof data?.newBalanceNaira === 'number') {
        setBalanceNaira(data.newBalanceNaira);
        onBalanceSyncedRef.current?.(data.newBalanceNaira);
      }
      const ref = data?.withdrawal?.transaction_reference || '';
      setWithdrawSuccess(
        `₦${amount.toLocaleString('en-NG')} sent to ${verifiedAccountName} (${withdrawAccountNumber})${ref ? ` • Ref: ${ref}` : ''}.`
      );
      setWithdrawAmountInput('');
      await loadWallet();
    } catch {
      setWithdrawError('Network error submitting bank withdrawal.');
    } finally {
      setIsWithdrawing(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs overflow-hidden">
      <div className="px-5 py-4 bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b border-[#4CC417]/40 text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
            <Wallet className="w-5 h-5 text-[#6BE33A]" />
          </div>
          <div>
            <h2 className="font-heading font-extrabold text-base text-white">
              Spring Market Naira Wallet
            </h2>
            <p className="text-[11px] text-white/80">
              Add funds via Squad GTCO • Protected by Supabase RLS &amp; escrow ledger
            </p>
          </div>
        </div>
        {!authNeeded && (
          <button
            type="button"
            onClick={() => void loadWallet()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      <div className="p-5 space-y-5">
        {loading && !hasLoadedOnce && !authNeeded ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">Loading your wallet...</div>
        ) : authNeeded ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-slate-700 dark:text-slate-300">
                <strong className="text-[#0B1340] dark:text-white block font-extrabold mb-0.5">
                  Sign in to access &amp; fund your Spring Market Wallet
                </strong>
                <span>
                  Use your Google Gmail account or sign in with your email &amp; password.
                </span>
              </div>
              {onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="px-4 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs inline-flex items-center gap-1.5 flex-shrink-0 cursor-pointer transition"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Continue with Gmail</span>
                </button>
              )}
            </div>

            <form
              onSubmit={handleBackendAuth}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080E30] border border-slate-200 dark:border-[#1E2E7A] space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0B1340] dark:text-slate-100">
                  {authMode === 'login' ? 'Sign In with Email & Password' : 'Create Member Account'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode(authMode === 'login' ? 'register' : 'login');
                    setConfirmPasswordInput('');
                    setAuthError(null);
                    setAuthNotice(null);
                  }}
                  className="text-[11px] font-bold text-[#2A7D0E] dark:text-[#6BE33A] hover:underline cursor-pointer"
                >
                  {authMode === 'login' ? 'Need an account? Register' : 'Already registered? Sign In'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {authMode === 'register' && (
                  <input
                    type="text"
                    required
                    value={fullNameInput}
                    onChange={(e) => setFullNameInput(e.target.value)}
                    placeholder="Full Name"
                    aria-label="Full Name"
                    className="px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  />
                )}
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="member@gmail.com"
                  aria-label="Member Email"
                  className="px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Password (min 6 chars)"
                  aria-label="Password"
                  className="px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
                {authMode === 'register' && (
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder="Confirm password"
                    aria-label="Confirm Password"
                    className="px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  />
                )}
              </div>

              {authNotice && (
                <p className="text-xs text-[#2A7D0E] dark:text-[#6BE33A] font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{authNotice}</span>
                </p>
              )}

              {authError && (
                <p className="text-xs text-red-600 dark:text-red-400 font-semibold flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{authError}</span>
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmittingAuth}
                className="px-4 py-2 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] text-xs font-bold transition cursor-pointer disabled:opacity-60"
              >
                {isSubmittingAuth
                  ? 'Authenticating...'
                  : authMode === 'register'
                  ? 'Create Member Wallet'
                  : 'Sign In to Wallet'}
              </button>
            </form>
          </div>
        ) : (
          <>
            {/* Balance Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60">
                <span className="text-[11px] font-bold text-[#2A7D0E] dark:text-[#6BE33A] uppercase tracking-wider block">
                  Available Balance
                </span>
                <span className="font-heading font-black text-2xl sm:text-3xl text-[#0B1340] dark:text-white block mt-1 tabular-nums">
                  ₦{balanceNaira.toLocaleString('en-NG')}
                </span>
                <span className="text-[11px] text-[#2A7D0E] dark:text-[#6BE33A] mt-0.5 block">
                  Ready for products, Flash Drops, services &amp; ads
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A]">
                <span className="text-[11px] font-bold text-[#0B1340] dark:text-[#6BE33A] uppercase tracking-wider flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>Held in Escrow</span>
                </span>
                <span className="font-heading font-black text-2xl sm:text-3xl text-[#0B1340] dark:text-white block mt-1 tabular-nums">
                  ₦{escrowBalanceNaira.toLocaleString('en-NG')}
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 block">
                  Released to sellers only after you confirm receipt
                </span>
              </div>
            </div>

            {/* Add Money Form */}
            <form
              onSubmit={handleFundWallet}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080E30] border border-slate-200 dark:border-[#1E2E7A] space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label
                  htmlFor="wallet-fund-amount"
                  className="text-xs font-extrabold text-[#0B1340] dark:text-slate-100 uppercase tracking-wider"
                >
                  Add Money to Wallet (₦)
                </label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {QUICK_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAmountInput(String(amt))}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                        Number(amountInput) === amt
                          ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] border-[#0B1340] dark:border-[#4CC417]'
                          : 'bg-white dark:bg-[#14205C] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-[#24368A] hover:border-[#4CC417]'
                      }`}
                    >
                      +₦{amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-500 dark:text-slate-400 text-sm">
                    ₦
                  </span>
                  <input
                    id="wallet-fund-amount"
                    type="number"
                    min={100}
                    step={50}
                    required
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="Enter amount (min 100)"
                    className="w-full pl-8 pr-3.5 py-2.5 text-sm font-bold bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isFunding}
                  className="px-5 py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>{isFunding ? 'Initializing Squad...' : 'Add Money via Squad'}</span>
                </button>
              </div>

              {fundError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{fundError}</span>
                </div>
              )}

              {checkoutData && (
                <div className="p-3 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0B1340] dark:text-[#6BE33A]">
                    <CheckCircle2 className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
                    <span>
                      Squad Checkout Ready for ₦{checkoutData.amountNaira.toLocaleString()} (Ref:{' '}
                      {checkoutData.transactionRef})
                    </span>
                  </div>
                  <p className="text-[11px] text-[#2A7D0E] dark:text-slate-200">
                    Your wallet is credited automatically once Squad confirms payment via webhook.
                  </p>
                  <a
                    href={checkoutData.checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold transition"
                  >
                    <span>Complete Payment on Squad</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </form>

            {/* Vendor Withdraw to Nigerian Bank Account */}
            <form
              onSubmit={handleBankWithdraw}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080E30] border border-slate-200 dark:border-[#1E2E7A] space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />
                  <h3 className="text-xs font-extrabold text-[#0B1340] dark:text-slate-100 uppercase tracking-wider">
                    Withdraw Earnings to Bank (₦)
                  </h3>
                </div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Min ₦500 • NIP Instant Payout
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="withdraw-bank-select"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Destination Bank
                  </label>
                  <select
                    id="withdraw-bank-select"
                    value={withdrawBankCode}
                    onChange={(e) => {
                      setWithdrawBankCode(e.target.value);
                      setVerifiedAccountName('');
                    }}
                    className="w-full px-3 py-2 text-xs font-semibold bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  >
                    {bankOptions.map((bank) => (
                      <option key={bank.code} value={bank.code}>
                        {bank.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="withdraw-account-number"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    10-Digit Account Number
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="withdraw-account-number"
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      value={withdrawAccountNumber}
                      onChange={(e) => {
                        setWithdrawAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10));
                        setVerifiedAccountName('');
                      }}
                      placeholder="0123456789"
                      className="flex-1 min-w-0 px-3 py-2 text-xs font-mono font-bold bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleResolveBankAccount()}
                      disabled={isResolvingAccount || withdrawAccountNumber.length !== 10}
                      className="px-3 py-2 rounded-xl bg-[#0B1340] dark:bg-[#1D2B6F] hover:bg-[#14205C] dark:hover:bg-[#24368A] text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50 flex-shrink-0"
                    >
                      {isResolvingAccount ? 'Checking...' : 'Verify'}
                    </button>
                  </div>
                </div>
              </div>

              {verifiedAccountName && (
                <div className="px-3 py-2 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-xs font-bold text-[#0B1340] dark:text-[#6BE33A] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
                  <span>Verified Holder: {verifiedAccountName}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-500 dark:text-slate-400 text-sm">
                    ₦
                  </span>
                  <input
                    id="withdraw-amount-input"
                    type="number"
                    min={500}
                    step={50}
                    max={Math.max(500, Math.floor(balanceNaira))}
                    value={withdrawAmountInput}
                    onChange={(e) => setWithdrawAmountInput(e.target.value)}
                    placeholder="Withdrawal amount (min 500)"
                    className="w-full pl-8 pr-3.5 py-2.5 text-sm font-bold bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isWithdrawing || !verifiedAccountName}
                  className="px-5 py-2.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <Landmark className="w-4 h-4" />
                  <span>{isWithdrawing ? 'Transferring...' : 'Withdraw to Bank'}</span>
                </button>
              </div>

              {withdrawError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{withdrawError}</span>
                </div>
              )}

              {withdrawSuccess && (
                <div className="p-2.5 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-xs text-[#2A7D0E] dark:text-[#6BE33A] font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
                  <span>{withdrawSuccess}</span>
                </div>
              )}
            </form>

            {/* Immutable Transaction Ledger */}
            <div>
              <h3 className="text-xs font-extrabold text-[#0B1340] dark:text-slate-200 uppercase tracking-wider mb-2.5">
                Wallet Transaction History ({transactions.length})
              </h3>
              {transactions.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#080E30] border border-slate-200 dark:border-[#1E2E7A] text-xs text-slate-500 dark:text-slate-400 text-center">
                  No wallet transactions yet. Add money above to get started.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A] border border-slate-200 dark:border-[#1E2E7A] rounded-2xl overflow-hidden">
                  {transactions.slice(0, 15).map((tx) => {
                    const isCredit = tx.type === 'credit';
                    return (
                      <div
                        key={tx.id}
                        className="px-3.5 py-2.5 bg-white dark:bg-[#0B1340] flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${
                              isCredit ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]' : 'bg-red-50 dark:bg-red-950/50 text-[#DC2626] dark:text-red-400'
                            }`}
                          >
                            {isCredit ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{tx.description}</p>
                            <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {tx.reference} • {new Date(tx.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                        </div>

                        <div className="text-right flex-shrink-0">
                          <span
                            className={`font-extrabold block tabular-nums ${
                              isCredit ? 'text-[#2A7D0E] dark:text-[#6BE33A]' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {isCredit ? '+' : '-'}₦{tx.amountNaira.toLocaleString('en-NG')}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase ${
                              tx.status === 'success'
                                ? 'text-[#2A7D0E] dark:text-[#6BE33A]'
                                : tx.status === 'pending'
                                ? 'text-[#0B1340] dark:text-slate-300'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {tx.status}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
