import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Wallet,
  Megaphone,
  Users,
  UserPlus,
  UserMinus,
  RefreshCw,
  LogOut,
  CheckCircle2,
  XCircle,
  UserCheck,
  UserX,
  Mail,
  ArrowLeft,
  TrendingUp,
  BadgeDollarSign,
  ExternalLink,
} from 'lucide-react';
import {
  supabase,
  bridgeGoogleTokenToSupabaseSession,
  signInWithSupabasePassword,
  signOutSupabase,
} from '../lib/supabase';
import { signInWithRealGoogle } from '../lib/firebase';
import {
  SUPABASE_PAGE_SIZE,
  buildPaginationRange,
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
} from '../utils/cloudinaryMedia';

interface SuperAdminMetrics {
  usersCount: number;
  schoolAdminsCount: number;
  ordersCount: number;
  bookingsCount: number;
  activeAdsCount: number;
  pendingAdsCount: number;
  supaWalletBalanceNaira: number;
  commissionRevenueNaira: number;
  adRevenueNaira: number;
  totalPlatformRevenueNaira: number;
  totalCampusWalletPoolNaira: number;
  totalEscrowNaira: number;
}

interface RevenueLedgerRow {
  id: string;
  sourceType: string;
  amountNaira: number;
  reference: string;
  payerName: string;
  payerEmail: string;
  description: string;
  createdAt: string;
  isOutflow: boolean;
}

interface AdminAdRow {
  id: string;
  title: string;
  description: string;
  mediaUrl: string | null;
  mediaType: 'image' | 'video';
  amountNaira: number;
  durationDays: number;
  targetProductOrLink: string | null;
  rejectionReason: string | null;
  status: 'pending_approval' | 'approved' | 'rejected' | 'expired' | 'completed';
  advertiserName: string;
  advertiserEmail: string;
  createdAt: string;
}

interface AdminUserRow {
  id: string;
  email: string;
  fullName: string;
  role: 'student' | 'school_admin' | 'super_admin';
  isBanned: boolean;
  walletBalanceNaira: number;
  createdAt: string;
}

type SuperTab = 'revenue' | 'ads' | 'school_admins' | 'users';

const SUPER_ADMIN_EMAIL = 'boboike600@gmail.com';

export const AdminPortal: React.FC = () => {
  const [authStatus, setAuthStatus] = useState<
    'loading' | 'unauthenticated' | 'forbidden' | 'super_admin'
  >('loading');
  const [currentUser, setCurrentUser] = useState<{
    id: string;
    email: string;
    fullName: string;
    role: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<SuperTab>('revenue');

  const [metrics, setMetrics] = useState<SuperAdminMetrics | null>(null);
  const [revenueLedger, setRevenueLedger] = useState<RevenueLedgerRow[]>([]);
  const [advertisements, setAdvertisements] = useState<AdminAdRow[]>([]);
  const [usersList, setUsersList] = useState<AdminUserRow[]>([]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Supa Admin login inputs
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Assign School Admin form
  const [newSchoolAdminEmail, setNewSchoolAdminEmail] = useState('');
  const [isAssigningSchoolAdmin, setIsAssigningSchoolAdmin] = useState(false);

  // Ad rejection reasons
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});

  const loadSuperOverview = useCallback(async () => {
    setErrorMsg(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        setCurrentUser(null);
        setAuthStatus('unauthenticated');
        return;
      }

      const { data: myProfile, error: profileErr } = await supabase
        .from('profiles')
        .select('id, full_name, email, role, is_banned')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileErr || !myProfile) {
        setCurrentUser({
          id: session.user.id,
          email: session.user.email || '',
          fullName: 'Account',
          role: 'student',
        });
        setAuthStatus('forbidden');
        return;
      }

      if (myProfile.role !== 'super_admin' || myProfile.is_banned) {
        setCurrentUser({
          id: myProfile.id,
          email: myProfile.email,
          fullName: myProfile.full_name,
          role: myProfile.role,
        });
        setAuthStatus('forbidden');
        return;
      }

      setCurrentUser({
        id: myProfile.id,
        email: myProfile.email,
        fullName: myProfile.full_name,
        role: myProfile.role,
      });
      setAuthStatus('super_admin');

      const { from, to } = buildPaginationRange(0, SUPABASE_PAGE_SIZE);
      const [walletRes, profilesRes, adsRes, txRes, ordersRes, bookingsRes] = await Promise.all([
        supabase
          .from('platform_revenue_wallet')
          .select('id, balance, total_commissions, total_ad_revenue')
          .eq('id', 1)
          .maybeSingle(),
        supabase
          .from('profiles')
          .select('id, full_name, email, role, is_banned, wallet_balance, created_at')
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase
          .from('ads')
          .select('id, advertiser_id, title, caption, media_type, media_url, target_link, duration_days, amount_paid, status, rejection_reason, created_at')
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase
          .from('wallet_transactions')
          .select('id, user_id, type, category, amount, reference, created_at')
          .in('category', ['platform_commission', 'ad_payment', 'ad_refund', 'admin_withdrawal'])
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase.from('orders').select('id, total_amount, status').range(from, to),
        supabase.from('skill_bookings').select('id, total_amount, status').range(from, to),
      ]);

      const profileRows = (profilesRes.data || []) as Array<{
        id: string;
        full_name: string;
        email: string;
        role: 'student' | 'school_admin' | 'super_admin';
        is_banned: boolean;
        wallet_balance: number | string;
        created_at: string;
      }>;

      const profileMap = new Map(profileRows.map((p) => [p.id, p]));

      const mappedUsers: AdminUserRow[] = profileRows.map((p) => ({
        id: p.id,
        email: p.email,
        fullName: p.full_name,
        role: p.role,
        isBanned: Boolean(p.is_banned),
        walletBalanceNaira: Number(p.wallet_balance || 0),
        createdAt: p.created_at,
      }));
      setUsersList(mappedUsers);

      const adsRows = (adsRes.data || []) as Array<any>;
      const mappedAds: AdminAdRow[] = adsRows.map((ad) => {
        const advertiser = profileMap.get(ad.advertiser_id);
        return {
          id: ad.id,
          title: ad.title,
          description: ad.caption || '',
          mediaUrl: ad.media_url,
          mediaType: ad.media_type === 'video' ? 'video' : 'image',
          amountNaira: Number(ad.amount_paid || 0),
          durationDays: Number(ad.duration_days || 1),
          targetProductOrLink: ad.target_link || null,
          rejectionReason: ad.rejection_reason || null,
          status: ad.status,
          advertiserName: advertiser?.full_name || 'Wordspring Member',
          advertiserEmail: advertiser?.email || '',
          createdAt: ad.created_at,
        };
      });
      setAdvertisements(mappedAds);

      const txRows = (txRes.data || []) as Array<any>;
      const mappedLedger: RevenueLedgerRow[] = txRows
        .filter((tx) => !(tx.category === 'ad_payment' && tx.type === 'debit'))
        .map((tx) => {
          const payer = profileMap.get(tx.user_id);
          const isOutflow = tx.category === 'ad_refund' || tx.category === 'admin_withdrawal';
          const desc =
            tx.category === 'platform_commission'
              ? '5% Escrow Sales Commission'
              : tx.category === 'ad_payment'
              ? 'Member Paid Advertisement Fee'
              : tx.category === 'ad_refund'
              ? '100% Rejected Ad Refund'
              : 'Admin Withdrawal';
          return {
            id: tx.id,
            sourceType: tx.category,
            amountNaira: Number(tx.amount || 0),
            reference: tx.reference,
            payerName: payer?.full_name || 'Platform Account',
            payerEmail: payer?.email || '',
            description: desc,
            createdAt: tx.created_at,
            isOutflow,
          };
        });
      setRevenueLedger(mappedLedger);

      const ordersRows = (ordersRes.data || []) as Array<{
        id: string;
        total_amount: number | string;
        status: string;
      }>;
      const bookingsRows = (bookingsRes.data || []) as Array<{
        id: string;
        total_amount: number | string;
        status: string;
      }>;

      const orderEscrow = ordersRows
        .filter((o) =>
          ['paid', 'preparing', 'shipped', 'delivered_by_vendor', 'disputed'].includes(o.status)
        )
        .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

      const bookingEscrow = bookingsRows
        .filter((b) => ['paid', 'in_progress'].includes(b.status))
        .reduce((sum, b) => sum + Number(b.total_amount || 0), 0);

      const totalCampusWalletPoolNaira = profileRows
        .filter((p) => p.role !== 'super_admin')
        .reduce((sum, p) => sum + Number(p.wallet_balance || 0), 0);

      const revWallet = walletRes.data as
        | { balance: number | string; total_commissions: number | string; total_ad_revenue: number | string }
        | null;

      const commissionRev = Number(revWallet?.total_commissions || 0);
      const adRev = Number(revWallet?.total_ad_revenue || 0);

      setMetrics({
        usersCount: profileRows.length,
        schoolAdminsCount: profileRows.filter((p) => p.role === 'school_admin').length,
        ordersCount: ordersRows.length,
        bookingsCount: bookingsRows.length,
        activeAdsCount: mappedAds.filter((a) => a.status === 'approved').length,
        pendingAdsCount: mappedAds.filter((a) => a.status === 'pending_approval').length,
        supaWalletBalanceNaira: Number(revWallet?.balance || 0),
        commissionRevenueNaira: commissionRev,
        adRevenueNaira: adRev,
        totalPlatformRevenueNaira: commissionRev + adRev,
        totalCampusWalletPoolNaira,
        totalEscrowNaira: orderEscrow + bookingEscrow,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load Market Admin overview.');
    }
  }, []);

  useEffect(() => {
    void loadSuperOverview();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void loadSuperOverview();
    });
    return () => subscription.unsubscribe();
  }, [loadSuperOverview]);

  const handleGoogleSuperSignIn = async () => {
    setErrorMsg(null);
    setIsLoggingIn(true);
    try {
      const googleUser = await signInWithRealGoogle();
      const bridged = await bridgeGoogleTokenToSupabaseSession(
        googleUser.firebaseIdToken || googleUser.googleIdToken || ''
      );
      if (!bridged.bridged) {
        if (googleUser.googleIdToken) {
          await supabase.auth.signInWithIdToken({
            provider: 'google',
            token: googleUser.googleIdToken,
          });
        } else {
          throw new Error('Could not establish Market Admin Supabase session. Use Email & Password below.');
        }
      }
      await loadSuperOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSuperPasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoggingIn(true);
    try {
      await signInWithSupabasePassword(loginEmail, loginPassword);
      setLoginPassword('');
      await loadSuperOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid Market Admin credentials.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutSupabase();
    } catch {
      // ignore
    }
    setCurrentUser(null);
    setAuthStatus('unauthenticated');
  };

  const handleReviewAd = async (adId: string, decision: 'approved' | 'rejected') => {
    setErrorMsg(null);
    setActionMsg(null);
    const reason = (rejectionReasons[adId] || '').trim();
    const { error } = await supabase.rpc('review_student_ad', {
      p_ad_id: adId,
      p_decision: decision,
      p_rejection_reason: decision === 'rejected' ? reason || 'Policy violation' : null,
    });
    if (error) {
      setErrorMsg(error.message || 'Could not review advertisement.');
      return;
    }
    setActionMsg(
      decision === 'rejected'
        ? 'Advertisement rejected and 100% refunded to member wallet.'
        : 'Advertisement approved and now live across Spring Market.'
    );
    await loadSuperOverview();
  };

  const handleAssignSchoolAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setActionMsg(null);
    const targetEmail = newSchoolAdminEmail.trim().toLowerCase();
    if (!targetEmail) return;

    const existing = usersList.find((u) => u.email.toLowerCase() === targetEmail);
    if (!existing) {
      setErrorMsg(
        `No account found for ${targetEmail}. Ask them to sign in once via Google or email on Spring Market first.`
      );
      return;
    }

    setIsAssigningSchoolAdmin(true);
    try {
      const { error } = await supabase.rpc('manage_school_admin_role', {
        p_target_user_id: existing.id,
        p_new_role: 'school_admin',
        p_is_banned: false,
      });
      if (error) {
        setErrorMsg(error.message || 'Failed to assign Church Admin.');
        return;
      }
      setNewSchoolAdminEmail('');
      setActionMsg(
        `Church Admin role assigned to ${existing.email}. They can now sign in at /school-admin.`
      );
      await loadSuperOverview();
    } finally {
      setIsAssigningSchoolAdmin(false);
    }
  };

  const handleRevokeSchoolAdmin = async (userId: string, email: string, isBanned: boolean) => {
    setErrorMsg(null);
    setActionMsg(null);
    const { error } = await supabase.rpc('manage_school_admin_role', {
      p_target_user_id: userId,
      p_new_role: 'student',
      p_is_banned: isBanned,
    });
    if (error) {
      setErrorMsg(error.message || 'Failed to revoke Church Admin.');
      return;
    }
    setActionMsg(`Revoked Church Admin access for ${email}.`);
    await loadSuperOverview();
  };

  const handleToggleUserBan = async (user: AdminUserRow) => {
    setErrorMsg(null);
    setActionMsg(null);
    const nextBanned = !user.isBanned;
    const { error } = await supabase.rpc('manage_school_admin_role', {
      p_target_user_id: user.id,
      p_new_role: user.role === 'school_admin' ? 'school_admin' : 'student',
      p_is_banned: nextBanned,
    });
    if (error) {
      setErrorMsg(error.message || 'Failed to update user status.');
      return;
    }
    setActionMsg(`User ${user.email} is now ${nextBanned ? 'suspended' : 'active'}.`);
    await loadSuperOverview();
  };

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[#060A24] text-white flex items-center justify-center p-6">
        <div className="text-sm font-semibold text-slate-300">Verifying Market Admin Session...</div>
      </div>
    );
  }

  if (authStatus === 'unauthenticated' || authStatus === 'forbidden') {
    return (
      <div className="min-h-screen bg-[#060A24] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#0B1340] border border-[#1E2E7A] rounded-3xl p-6 space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#14205C] border border-[#4CC417]/40 flex items-center justify-center text-[#4CC417]">
              {authStatus === 'forbidden' ? (
                <ShieldAlert className="w-6 h-6 text-red-400" />
              ) : (
                <ShieldCheck className="w-6 h-6 text-[#4CC417]" />
              )}
            </div>
            <div>
              <h1 className="font-heading font-extrabold text-lg text-white">
                Market Admin Owner Console
              </h1>
              <p className="text-xs text-slate-300">
                Restricted route (/bobo) • Spring Market Owner RLS
              </p>
            </div>
          </div>

          {authStatus === 'forbidden' ? (
            <div className="p-4 rounded-2xl bg-red-950/50 border border-red-800 text-xs text-red-200 space-y-2.5">
              <p className="font-bold text-sm">403 Access Denied</p>
              <p>
                Signed in as <strong>{currentUser?.email}</strong> (role:{' '}
                <code>{currentUser?.role}</code>). Only the <code>super_admin</code> account (
                <code>{SUPER_ADMIN_EMAIL}</code>) may access <code>/bobo</code>.
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer"
              >
                Sign Out &amp; Switch Account
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleSuperPasswordSignIn} className="space-y-2.5">
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Market Admin Email"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#060A24] border border-[#24368A] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Market Admin Password"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#060A24] border border-[#24368A] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {isLoggingIn ? 'Authenticating...' : 'Sign In as Market Admin'}
                </button>
              </form>

              <div className="relative flex items-center justify-center">
                <span className="h-px bg-[#1E2E7A] flex-1" />
                <span className="px-3 text-[10px] uppercase font-bold text-slate-400 bg-[#0B1340] whitespace-nowrap">
                  Or Owner Google Sign-In
                </span>
                <span className="h-px bg-[#1E2E7A] flex-1" />
              </div>

              <button
                type="button"
                disabled={isLoggingIn}
                onClick={handleGoogleSuperSignIn}
                className="w-full py-3 px-4 rounded-2xl bg-[#14205C] hover:bg-[#1D2B6F] border border-[#24368A] text-white font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                <Mail className="w-4 h-4 text-[#4CC417]" />
                <span>Sign In with Owner Gmail</span>
              </button>
            </div>
          )}

          {errorMsg && <p className="text-xs text-red-400 font-semibold">{errorMsg}</p>}

          <div className="flex items-center justify-between pt-1 border-t border-[#1E2E7A] text-xs">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 font-semibold text-slate-300 hover:text-white"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Spring Market</span>
            </a>
            <a
              href="/school-admin"
              className="font-semibold text-[#6BE33A] hover:text-white"
            >
              Church Admin Portal →
            </a>
          </div>
        </div>
      </div>
    );
  }

  const schoolAdmins = usersList.filter((u) => u.role === 'school_admin');

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#060A24] text-[#0B1340] dark:text-white">
      {/* Market Admin Header */}
      <header className="bg-[#0B1340] text-white border-b-2 border-[#4CC417] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#4CC417] text-[#0B1340] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-heading font-extrabold text-base text-white">
                Market Admin Owner Console (/bobo)
              </h1>
              <p className="text-[11px] text-white/80">
                Owner: {currentUser?.email} • 5% Sales Commission &amp; Member Ad Revenue
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/school-admin"
              className="px-3 py-1.5 rounded-xl bg-[#14205C] hover:bg-[#1D2B6F] border border-[#24368A] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>Church Admin</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => void loadSuperOverview()}
              className="px-3 py-1.5 rounded-xl bg-[#14205C] hover:bg-[#1D2B6F] border border-[#24368A] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {actionMsg && (
          <div className="p-3 rounded-2xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-xs font-bold text-[#2A7D0E] dark:text-[#6BE33A]">
            {actionMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Revenue & Platform Metrics */}
        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3.5 bg-[#0B1340] text-white rounded-2xl border border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-[#6BE33A] uppercase flex items-center gap-1">
                <Wallet className="w-3 h-3" /> Platform Wallet
              </span>
              <span className="block font-heading font-black text-xl mt-1 tabular-nums">
                ₦{metrics.supaWalletBalanceNaira.toLocaleString()}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">
                5% Sales Commission
              </span>
              <span className="block font-heading font-black text-xl text-[#2A7D0E] dark:text-[#6BE33A] mt-1 tabular-nums">
                ₦{metrics.commissionRevenueNaira.toLocaleString()}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">
                Ads Revenue
              </span>
              <span className="block font-heading font-black text-xl text-[#0B1340] dark:text-[#6BE33A] mt-1 tabular-nums">
                ₦{metrics.adRevenueNaira.toLocaleString()}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">
                Total Owner Revenue
              </span>
              <span className="block font-heading font-black text-xl text-[#0B1340] dark:text-white mt-1 tabular-nums">
                ₦{metrics.totalPlatformRevenueNaira.toLocaleString()}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">
                Active Ads ({metrics.activeAdsCount})
              </span>
              <span className="block font-heading font-black text-xl text-[#0B1340] dark:text-[#6BE33A] mt-1 tabular-nums">
                {metrics.ordersCount} Orders
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">
                Escrow / Member Pool
              </span>
              <span className="block font-heading font-black text-sm text-[#0B1340] dark:text-slate-200 mt-1 tabular-nums">
                ₦{metrics.totalEscrowNaira.toLocaleString()} / ₦
                {metrics.totalCampusWalletPoolNaira.toLocaleString()}
              </span>
            </div>
          </div>
        )}

        {/* Market Admin Navigation Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'revenue', label: 'Revenue & 5% Commissions', icon: TrendingUp },
            { id: 'ads', label: `Paid Member Ads (${advertisements.length})`, icon: Megaphone },
            { id: 'school_admins', label: `Church Admins (${schoolAdmins.length})`, icon: UserPlus },
            { id: 'users', label: `All Members (${usersList.length})`, icon: Users },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as SuperTab)}
                className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
                    : 'bg-white dark:bg-[#0B1340] border border-slate-200 dark:border-[#1E2E7A] text-[#0B1340] dark:text-slate-200 hover:bg-[#EEF2FB] dark:hover:bg-[#14205C]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Revenue & 5% Commission Ledger */}
        {activeTab === 'revenue' && (
          <div className="space-y-4">
            {metrics && (
              <div className="bg-[#0B1340] text-white rounded-2xl border border-[#1E2E7A] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#6BE33A]">
                    Platform Revenue Wallet (Spring Market Ledger Locked)
                  </span>
                  <div className="flex items-baseline gap-3 flex-wrap">
                    <span className="font-heading font-black text-2xl tabular-nums">
                      ₦{metrics.supaWalletBalanceNaira.toLocaleString()}
                    </span>
                    <span className="text-[11px] text-slate-300 tabular-nums">
                      5% Commissions: ₦{metrics.commissionRevenueNaira.toLocaleString()} • Member Ads: ₦
                      {metrics.adRevenueNaira.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="text-xs text-slate-200 bg-[#14205C] border border-[#24368A] rounded-xl px-3.5 py-2.5 max-w-sm">
                  Balances are credited atomically by <code>SECURITY DEFINER</code> escrow &amp; ad
                  RPCs and protected against client tampering.
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
              <div className="px-4 py-3 bg-[#EEF2FB]/60 dark:bg-[#080E30] border-b border-slate-200 dark:border-[#1E2E7A] flex items-center justify-between gap-2">
                <h2 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white flex items-center gap-1.5">
                  <BadgeDollarSign className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
                  <span>Platform Revenue Ledger (5% Sales Fee + 100% Member Ads)</span>
                </h2>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-300 tabular-nums">
                  {revenueLedger.length} entries
                </span>
              </div>
              {revenueLedger.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-300">
                  No commission or advertisement revenue recorded yet. Completed orders credit 5% automatically.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
                  {revenueLedger.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-[#0B1340] dark:text-white">
                            {entry.reference}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              entry.isOutflow
                                ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                : entry.sourceType === 'platform_commission'
                                ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]'
                                : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A]'
                            }`}
                          >
                            {entry.sourceType.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-200 font-medium">{entry.description}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-300">
                          Account: {entry.payerName} {entry.payerEmail ? `(${entry.payerEmail})` : ''}{' '}
                          • {new Date(entry.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <span
                        className={`font-heading font-black text-sm tabular-nums flex-shrink-0 ${
                          entry.isOutflow ? 'text-red-700 dark:text-red-400' : 'text-[#2A7D0E] dark:text-[#6BE33A]'
                        }`}
                      >
                        {entry.isOutflow ? '-' : '+'}₦{entry.amountNaira.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Member Ads Approval */}
        {activeTab === 'ads' && (
          <div className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
            <div className="px-4 py-3 bg-[#EEF2FB]/60 dark:bg-[#080E30] border-b border-slate-200 dark:border-[#1E2E7A] flex items-center justify-between gap-2 flex-wrap">
              <h2 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white">
                Member Paid Advertisements (₦1,000 / Day)
              </h2>
              {metrics?.pendingAdsCount ? (
                <span className="px-2.5 py-0.5 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] text-[11px] font-bold">
                  {metrics.pendingAdsCount} Pending Approval
                </span>
              ) : null}
            </div>
            {advertisements.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-300">
                No member advertisements submitted yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
                {[...advertisements]
                  .sort(
                    (a, b) =>
                      (a.status === 'pending_approval' ? 0 : 1) -
                      (b.status === 'pending_approval' ? 0 : 1)
                  )
                  .map((ad) => {
                    const isPending = ad.status === 'pending_approval';
                    return (
                      <div
                        key={ad.id}
                        className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs ${
                          isPending ? 'bg-[#EEF2FB]/40 dark:bg-[#14205C]/30' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {ad.mediaUrl && (
                            <div className="w-20 h-16 rounded-xl overflow-hidden bg-[#060A24] border border-slate-200 dark:border-[#24368A] flex-shrink-0">
                              {ad.mediaType === 'video' ? (
                                <video
                                  src={optimizeCloudinaryVideoUrl(ad.mediaUrl)}
                                  poster={getCloudinaryVideoPosterUrl(ad.mediaUrl)}
                                  preload="metadata"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <img
                                  src={optimizeCloudinaryImageUrl(ad.mediaUrl, { width: 240 })}
                                  alt={ad.title}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </div>
                          )}
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-[#0B1340] dark:text-white">{ad.title}</span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  ad.status === 'approved'
                                    ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]'
                                    : isPending
                                    ? 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A]'
                                    : ad.status === 'rejected'
                                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                    : 'bg-slate-100 dark:bg-[#14205C] text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {isPending ? 'Pending Approval' : ad.status}
                              </span>
                            </div>
                            <p className="text-slate-600 dark:text-slate-300">{ad.description}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-300">
                              Paid <strong className="text-[#2A7D0E] dark:text-[#6BE33A]">₦{ad.amountNaira.toLocaleString()}</strong>{' '}
                              ({ad.durationDays}d) by {ad.advertiserName} ({ad.advertiserEmail})
                            </p>
                            {ad.targetProductOrLink && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-300">
                                Target:{' '}
                                <span className="font-semibold text-[#0B1340] dark:text-slate-200">
                                  {ad.targetProductOrLink}
                                </span>
                              </p>
                            )}
                            {ad.rejectionReason && (
                              <p className="text-[11px] text-red-700 dark:text-red-400 font-semibold">
                                Rejection Reason: {ad.rejectionReason}
                              </p>
                            )}
                          </div>
                        </div>

                        {isPending && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-shrink-0">
                            <input
                              type="text"
                              value={rejectionReasons[ad.id] || ''}
                              onChange={(e) =>
                                setRejectionReasons((prev) => ({
                                  ...prev,
                                  [ad.id]: e.target.value,
                                }))
                              }
                              placeholder="Optional rejection reason..."
                              className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl w-full sm:w-44"
                            />
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => void handleReviewAd(ad.id, 'approved')}
                                className="px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve Ad</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleReviewAd(ad.id, 'rejected')}
                                className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/70 text-red-700 dark:text-red-300 font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject &amp; Refund 100%</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Manage Church Admins */}
        {activeTab === 'school_admins' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleAssignSchoolAdmin}
              className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] p-5 space-y-3 h-fit"
            >
              <h2 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
                <span>Assign Church Admin</span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-300 leading-relaxed">
                Enter the email of an existing Spring Market account to promote them to{' '}
                <code>school_admin</code>. They can then publish Wordspring News and resolve disputes at{' '}
                <code>/school-admin</code>.
              </p>
              <input
                type="email"
                required
                value={newSchoolAdminEmail}
                onChange={(e) => setNewSchoolAdminEmail(e.target.value)}
                placeholder="Existing Account Email"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
              />
              <button
                type="submit"
                disabled={isAssigningSchoolAdmin}
                className="w-full py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {isAssigningSchoolAdmin ? 'Promoting...' : 'Assign Church Admin Role'}
              </button>
            </form>

            <div className="lg:col-span-2 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
              <div className="px-4 py-3 bg-[#EEF2FB]/60 dark:bg-[#080E30] border-b border-slate-200 dark:border-[#1E2E7A]">
                <h3 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white">
                  Active Church Administrators ({schoolAdmins.length})
                </h3>
              </div>
              {schoolAdmins.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-300 text-center">
                  No Church Admins assigned yet. Use the form on the left to promote an existing account.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
                  {schoolAdmins.map((admin) => (
                    <div
                      key={admin.id}
                      className="p-4 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#0B1340] dark:text-white">{admin.fullName}</p>
                        <p className="text-slate-500 dark:text-slate-300">
                          {admin.email} • <span className="uppercase font-semibold">Church Admin</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleRevokeSchoolAdmin(admin.id, admin.email, admin.isBanned)
                        }
                        className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/70 text-red-700 dark:text-red-300 font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: All Users */}
        {activeTab === 'users' && (
          <div className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
            <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
              {usersList.map((u) => (
                <div key={u.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-[#0B1340] dark:text-white flex items-center gap-2 flex-wrap">
                      <span>{u.fullName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] uppercase text-[10px]">
                        {u.role === 'super_admin'
                          ? 'Market Admin'
                          : u.role === 'school_admin'
                          ? 'Church Admin'
                          : 'Wordspring Member'}
                      </span>
                      {u.isBanned && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 uppercase text-[10px]">
                          Suspended
                        </span>
                      )}
                    </p>
                    <p className="text-slate-500 dark:text-slate-300 truncate">
                      {u.email} • Wallet: ₦{u.walletBalanceNaira.toLocaleString()}
                    </p>
                  </div>
                  {u.role !== 'super_admin' && u.email.toLowerCase() !== SUPER_ADMIN_EMAIL && (
                    <button
                      type="button"
                      onClick={() => void handleToggleUserBan(u)}
                      className={`px-3 py-1.5 rounded-xl font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        !u.isBanned
                          ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/70'
                          : 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] hover:bg-[#DCF7CE] dark:hover:bg-[#15391B]'
                      }`}
                    >
                      {!u.isBanned ? (
                        <>
                          <UserX className="w-3.5 h-3.5" />
                          <span>Suspend</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Activate</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
