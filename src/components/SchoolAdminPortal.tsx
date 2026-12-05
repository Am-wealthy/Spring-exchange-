import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Newspaper,
  Video,
  AlertTriangle,
  Trash2,
  Pin,
  Plus,
  RefreshCw,
  LogOut,
  CheckCircle2,
  RotateCcw,
  Mail,
  ArrowLeft,
  Upload,
  Pencil,
} from 'lucide-react';
import {
  supabase,
  bridgeGoogleTokenToSupabaseSession,
  isTrustedMediaHttpsUrl,
  signInWithSupabasePassword,
  signOutSupabase,
} from '../lib/supabase';
import { signInWithRealGoogle } from '../lib/firebase';
import { detectMediaTypeFromUrl } from '../utils/supabaseMappers';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import { getNewsCategoryDisplayLabel } from '../utils/newsSections';
import { DisputeEvidenceItem } from '../types';
import {
  SUPABASE_PAGE_SIZE,
  buildPaginationRange,
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
} from '../utils/cloudinaryMedia';

interface SchoolAdminMetrics {
  usersCount: number;
  openDisputesCount: number;
  ordersCount: number;
  videosCount: number;
  newsCount: number;
}

interface SchoolOrderRow {
  id: string;
  orderNumber: string;
  productTitle: string;
  buyerName: string;
  buyerEmail: string;
  sellerName: string;
  sellerEmail: string;
  totalAmountNaira: number;
  status: string;
  deliveryLocation: string;
  disputeReason: string | null;
  evidenceItems: DisputeEvidenceItem[];
  resolutionNote: string | null;
  createdAt: string;
}

interface SchoolVideoRow {
  id: string;
  title: string;
  caption: string;
  uploaderName: string;
  videoUrl: string;
  likeCount: number;
  shareCount: number;
  createdAt: string;
}

interface SchoolNewsRow {
  id: string;
  title: string;
  body: string;
  category: string;
  videoUrl: string | null;
  isPinned: boolean;
  publishedAt: string;
}

type SchoolTab = 'news' | 'videos' | 'disputes';

export const SchoolAdminPortal: React.FC = () => {
  const [authStatus, setAuthStatus] = useState<
    'loading' | 'unauthenticated' | 'forbidden' | 'authorized'
  >('loading');
  const [adminUser, setAdminUser] = useState<{
    id: string;
    email: string;
    fullName: string;
    role: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<SchoolTab>('news');

  const [metrics, setMetrics] = useState<SchoolAdminMetrics | null>(null);
  const [orders, setOrders] = useState<SchoolOrderRow[]>([]);
  const [videos, setVideos] = useState<SchoolVideoRow[]>([]);
  const [news, setNews] = useState<SchoolNewsRow[]>([]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Login inputs
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // News composer state
  const [newsTitle, setNewsTitle] = useState('');
  const [newsCategory, setNewsCategory] = useState('Announcement');
  const [newsBody, setNewsBody] = useState('');
  const [newsPinned, setNewsPinned] = useState(false);
  const [newsVideoUrl, setNewsVideoUrl] = useState('');
  const [isUploadingNewsMedia, setIsUploadingNewsMedia] = useState(false);
  const [isSavingNews, setIsSavingNews] = useState(false);
  const [editingNewsId, setEditingNewsId] = useState<string | null>(null);
  const [editNewsTitle, setEditNewsTitle] = useState('');
  const [editNewsCategory, setEditNewsCategory] = useState('Announcement');
  const [editNewsBody, setEditNewsBody] = useState('');
  const [editNewsPinned, setEditNewsPinned] = useState(false);
  const [isUpdatingNews, setIsUpdatingNews] = useState(false);
  const newsFileRef = useRef<HTMLInputElement>(null);

  // Official School Video composer state
  const [videoTitle, setVideoTitle] = useState('');
  const [videoCaption, setVideoCaption] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [isSavingVideo, setIsSavingVideo] = useState(false);
  const videoFileRef = useRef<HTMLInputElement>(null);

  // Dispute resolution notes keyed by orderId
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  const loadSchoolOverview = useCallback(async () => {
    setErrorMsg(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        setAdminUser(null);
        setAuthStatus('unauthenticated');
        return;
      }

      const { data: myProfile, error: profileErr } = await supabase
        .from('profiles')
        .select('id, full_name, email, role, is_banned')
        .eq('id', session.user.id)
        .maybeSingle();

      if (profileErr || !myProfile) {
        setAdminUser({
          id: session.user.id,
          email: session.user.email || '',
          fullName: 'Account',
          role: 'student',
        });
        setAuthStatus('forbidden');
        return;
      }

      const role = myProfile.role;
      const isAllowed =
        (role === 'school_admin' || role === 'super_admin') && !myProfile.is_banned;
      if (!isAllowed) {
        setAdminUser({
          id: myProfile.id,
          email: myProfile.email,
          fullName: myProfile.full_name,
          role,
        });
        setAuthStatus('forbidden');
        return;
      }

      setAdminUser({
        id: myProfile.id,
        email: myProfile.email,
        fullName: myProfile.full_name,
        role,
      });
      setAuthStatus('authorized');

      const { from, to } = buildPaginationRange(0, SUPABASE_PAGE_SIZE);
      const [newsRes, videosRes, ordersRes, productsRes, profilesRes] = await Promise.all([
        supabase
          .from('school_news')
          .select('id, headline, body, category, video_url, is_pinned, created_at')
          .order('is_pinned', { ascending: false })
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase
          .from('videos')
          .select('id, uploader_id, title, caption, video_url, like_count, share_count, created_at')
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase
          .from('orders')
          .select('id, order_number, product_id, buyer_id, seller_id, total_amount, status, delivery_location, dispute_reason, dispute_evidence_urls, resolution_note, created_at')
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase.from('products').select('id, title').range(from, to),
        supabase.from('profiles').select('id, full_name, email').range(from, to),
      ]);

      const profileRows = (profilesRes.data || []) as Array<{
        id: string;
        full_name: string;
        email: string;
      }>;
      const profileMap = new Map(profileRows.map((p) => [p.id, p]));
      const productMap = new Map(
        ((productsRes.data || []) as Array<{ id: string; title: string }>).map((p) => [
          p.id,
          p.title,
        ])
      );

      const mappedNews: SchoolNewsRow[] = ((newsRes.data || []) as Array<any>).map((n) => ({
        id: n.id,
        title: n.headline,
        body: n.body,
        category: n.category,
        videoUrl: n.video_url || null,
        isPinned: Boolean(n.is_pinned),
        publishedAt: n.created_at,
      }));
      setNews(mappedNews);

      const mappedVideos: SchoolVideoRow[] = ((videosRes.data || []) as Array<any>).map((v) => ({
        id: v.id,
        title: v.title,
        caption: v.caption || '',
        uploaderName: profileMap.get(v.uploader_id)?.full_name || 'Wordspring Creator',
        videoUrl: v.video_url,
        likeCount: Number(v.like_count || 0),
        shareCount: Number(v.share_count || 0),
        createdAt: v.created_at,
      }));
      setVideos(mappedVideos);

      const mappedOrders: SchoolOrderRow[] = ((ordersRes.data || []) as Array<any>).map((o) => {
        const buyer = profileMap.get(o.buyer_id);
        const seller = profileMap.get(o.seller_id);
        const evUrls: string[] = Array.isArray(o.dispute_evidence_urls)
          ? o.dispute_evidence_urls
          : [];
        return {
          id: o.id,
          orderNumber: o.order_number,
          productTitle: productMap.get(o.product_id) || `Order #${o.order_number}`,
          buyerName: buyer?.full_name || 'Wordspring Buyer',
          buyerEmail: buyer?.email || '',
          sellerName: seller?.full_name || 'Wordspring Seller',
          sellerEmail: seller?.email || '',
          totalAmountNaira: Number(o.total_amount || 0),
          status: o.status,
          deliveryLocation: o.delivery_location || 'Wordspring Sanctuary Meetup',
          disputeReason: o.dispute_reason || null,
          evidenceItems: evUrls.map((url, idx) => ({
            url,
            mediaType: detectMediaTypeFromUrl(url),
            label: `Evidence ${idx + 1}`,
          })),
          resolutionNote: o.resolution_note || null,
          createdAt: o.created_at,
        };
      });
      setOrders(mappedOrders);

      setMetrics({
        usersCount: profileRows.length,
        openDisputesCount: mappedOrders.filter((o) => o.status === 'disputed').length,
        ordersCount: mappedOrders.length,
        videosCount: mappedVideos.length,
        newsCount: mappedNews.length,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load Church Admin dashboard.');
    }
  }, []);

  useEffect(() => {
    void loadSchoolOverview();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void loadSchoolOverview();
    });
    return () => subscription.unsubscribe();
  }, [loadSchoolOverview]);

  const handleGoogleSignIn = async () => {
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
          throw new Error('Could not establish Church Admin Supabase session. Use Email & Password below.');
        }
      }
      await loadSchoolOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google sign-in failed.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoggingIn(true);
    try {
      await signInWithSupabasePassword(loginEmail, loginPassword);
      setLoginPassword('');
      await loadSchoolOverview();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Invalid Church Admin credentials.');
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
    setAdminUser(null);
    setAuthStatus('unauthenticated');
  };

  const handleNewsFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsUploadingNewsMedia(true);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'video');
      if (uploaded.mediaType !== 'video') {
        setErrorMsg('Wordspring News attachments support Cloudinary MP4/MOV/WebM videos.');
        return;
      }
      setNewsVideoUrl(uploaded.url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to upload news video.');
    } finally {
      setIsUploadingNewsMedia(false);
      e.target.value = '';
    }
  };

  const handleCreateNews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUser) return;
    setActionMsg(null);
    setErrorMsg(null);

    const trimmedVideo = newsVideoUrl.trim();
    if (trimmedVideo && !isTrustedMediaHttpsUrl(trimmedVideo)) {
      setErrorMsg('News video URL must be a valid Cloudinary or Spring Market Storage HTTPS link.');
      return;
    }

    setIsSavingNews(true);
    try {
      const { error } = await supabase.from('school_news').insert({
        author_id: adminUser.id,
        headline: newsTitle.trim(),
        category: newsCategory,
        body: newsBody.trim(),
        is_pinned: newsPinned,
        video_url: trimmedVideo || null,
      });
      if (error) {
        setErrorMsg(error.message || 'Failed to publish Wordspring news.');
        return;
      }
      setNewsTitle('');
      setNewsBody('');
      setNewsPinned(false);
      setNewsVideoUrl('');
      setActionMsg('Official Wordspring News published and visible on the News page.');
      await loadSchoolOverview();
    } finally {
      setIsSavingNews(false);
    }
  };

  const handleTogglePinNews = async (item: SchoolNewsRow) => {
    const { error } = await supabase
      .from('school_news')
      .update({ is_pinned: !item.isPinned, updated_at: new Date().toISOString() })
      .eq('id', item.id);
    if (error) {
      setErrorMsg(error.message || 'Failed to update pin status.');
      return;
    }
    setActionMsg(item.isPinned ? 'Notice unpinned.' : 'Notice pinned to top of Wordspring News.');
    await loadSchoolOverview();
  };

  const handleDeleteNews = async (id: string) => {
    const { error } = await supabase.from('school_news').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message || 'Failed to delete news.');
      return;
    }
    setActionMsg('Wordspring news post deleted.');
    await loadSchoolOverview();
  };

  const startEditNews = (item: SchoolNewsRow) => {
    setEditingNewsId(item.id);
    setEditNewsTitle(item.title);
    setEditNewsCategory(item.category);
    setEditNewsBody(item.body);
    setEditNewsPinned(item.isPinned);
    setErrorMsg(null);
  };

  const handleSaveEditNews = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNewsId) return;
    setIsUpdatingNews(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const { error } = await supabase
        .from('school_news')
        .update({
          headline: editNewsTitle.trim(),
          category: editNewsCategory,
          body: editNewsBody.trim(),
          is_pinned: editNewsPinned,
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingNewsId);
      if (error) {
        setErrorMsg(error.message || 'Could not update Wordspring news.');
        return;
      }
      setEditingNewsId(null);
      setActionMsg('Wordspring news post updated.');
      await loadSchoolOverview();
    } finally {
      setIsUpdatingNews(false);
    }
  };

  const handleVideoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsUploadingVideo(true);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'video');
      if (uploaded.mediaType !== 'video') {
        setErrorMsg('Please select a video file (MP4, MOV, or WebM).');
        return;
      }
      setVideoUrl(uploaded.url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to upload church video.');
    } finally {
      setIsUploadingVideo(false);
      e.target.value = '';
    }
  };

  const handlePublishOfficialVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUser) return;
    setErrorMsg(null);
    setActionMsg(null);
    const trimmedUrl = videoUrl.trim();
    if (!isTrustedMediaHttpsUrl(trimmedUrl)) {
      setErrorMsg('Upload a church video or paste a verified Cloudinary / Spring Market Storage HTTPS video URL.');
      return;
    }
    setIsSavingVideo(true);
    try {
      const { error } = await supabase.from('videos').insert({
        uploader_id: adminUser.id,
        title: videoTitle.trim(),
        caption: videoCaption.trim() || videoTitle.trim(),
        video_url: trimmedUrl,
      });
      if (error) {
        setErrorMsg(error.message || 'Failed to publish official church video.');
        return;
      }
      setVideoTitle('');
      setVideoCaption('');
      setVideoUrl('');
      setActionMsg('Official Church Video published to Wordspring Videos.');
      await loadSchoolOverview();
    } finally {
      setIsSavingVideo(false);
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    const { error } = await supabase.rpc('soft_delete_video', { p_video_id: videoId });
    if (error) {
      setErrorMsg(error.message || 'Failed to remove video.');
      return;
    }
    setActionMsg('Video archived (soft deleted for audit integrity).');
    await loadSchoolOverview();
  };

  const handleResolveOrder = async (
    orderId: string,
    resolution: 'release_to_seller' | 'refund_buyer'
  ) => {
    setErrorMsg(null);
    setActionMsg(null);
    const { error } = await supabase.rpc('resolve_order_dispute', {
      p_order_id: orderId,
      p_resolution: resolution,
      p_note: (resolutionNotes[orderId] || '').trim(),
    });
    if (error) {
      setErrorMsg(error.message || 'Could not settle dispute.');
      return;
    }
    setActionMsg(
      resolution === 'release_to_seller'
        ? 'Dispute settled in favor of seller (95% released to seller, 5% commission to Market Admin).'
        : 'Dispute settled in favor of buyer (100% refunded to buyer wallet).'
    );
    await loadSchoolOverview();
  };

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[#060A24] text-white flex items-center justify-center p-6">
        <div className="text-sm font-semibold text-slate-300">Verifying Church Admin Session...</div>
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
                Church Admin Portal
              </h1>
              <p className="text-xs text-slate-300">
                Wordspring News, Official Videos &amp; Member Dispute Resolution
              </p>
            </div>
          </div>

          {authStatus === 'forbidden' ? (
            <div className="p-4 rounded-2xl bg-red-950/50 border border-red-800 text-xs text-red-200 space-y-2.5">
              <p className="font-bold text-sm">403 Access Denied</p>
              <p>
                Signed in as <strong>{adminUser?.email}</strong> (role:{' '}
                <code>{adminUser?.role}</code>). Only accounts assigned as <code>school_admin</code>{' '}
                by the Market Admin can access <code>/school-admin</code>.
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
              <form onSubmit={handlePasswordSignIn} className="space-y-2.5">
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="Church Admin Email"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#060A24] border border-[#24368A] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Church Admin Password"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#060A24] border border-[#24368A] rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                />
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="w-full py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                >
                  {isLoggingIn ? 'Signing In...' : 'Authenticate Church Admin'}
                </button>
              </form>

              <div className="relative flex items-center justify-center">
                <span className="h-px bg-[#1E2E7A] flex-1" />
                <span className="px-3 text-[10px] uppercase font-bold text-slate-400 bg-[#0B1340] whitespace-nowrap">
                  Or Church Google Sign-In
                </span>
                <span className="h-px bg-[#1E2E7A] flex-1" />
              </div>

              <button
                type="button"
                disabled={isLoggingIn}
                onClick={handleGoogleSignIn}
                className="w-full py-3 px-4 rounded-2xl bg-[#14205C] hover:bg-[#1D2B6F] border border-[#24368A] text-white font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                <Mail className="w-4 h-4 text-[#4CC417]" />
                <span>Sign In with Google</span>
              </button>
            </div>
          )}

          {errorMsg && <p className="text-xs text-red-400 font-semibold">{errorMsg}</p>}

          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-[#6BE33A] pt-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Spring Market</span>
          </a>
        </div>
      </div>
    );
  }

  const disputedFirstOrders = [...orders].sort((a, b) => {
    const aDisp = a.status === 'disputed' ? 1 : 0;
    const bDisp = b.status === 'disputed' ? 1 : 0;
    return bDisp - aDisp;
  });

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#060A24] text-[#0B1340] dark:text-white">
      {/* Header */}
      <header className="bg-[#0B1340] text-white border-b-2 border-[#4CC417] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#4CC417] text-[#0B1340] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-heading font-extrabold text-base text-white">
                Wordspring Church Admin (/school-admin)
              </h1>
              <p className="text-[11px] text-white/80">
                {adminUser?.fullName} ({adminUser?.email}) • News, Videos &amp; Disputes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/"
              className="px-3 py-1.5 rounded-xl bg-[#14205C] hover:bg-[#1D2B6F] border border-[#24368A] text-xs font-bold whitespace-nowrap"
            >
              Spring Market
            </a>
            <button
              type="button"
              onClick={() => void loadSchoolOverview()}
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

        {/* Metrics */}
        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">Wordspring News</span>
              <span className="block font-heading font-black text-xl mt-0.5 tabular-nums">
                {metrics.newsCount}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">Wordspring Videos</span>
              <span className="block font-heading font-black text-xl mt-0.5 tabular-nums">
                {metrics.videosCount}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-red-200 dark:border-red-900/60">
              <span className="text-[10px] font-bold text-red-600 dark:text-red-400 uppercase">Open Disputes</span>
              <span className="block font-heading font-black text-xl text-red-700 dark:text-red-400 mt-0.5 tabular-nums">
                {metrics.openDisputesCount}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">Total Orders</span>
              <span className="block font-heading font-black text-xl mt-0.5 tabular-nums">
                {metrics.ordersCount}
              </span>
            </div>
            <div className="p-3.5 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase">Members</span>
              <span className="block font-heading font-black text-xl mt-0.5 tabular-nums">
                {metrics.usersCount}
              </span>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap overflow-x-auto no-scrollbar pb-1">
          {[
            { id: 'news', label: `Wordspring News & Info (${news.length})`, icon: Newspaper },
            { id: 'videos', label: `Official Church Videos (${videos.length})`, icon: Video },
            {
              id: 'disputes',
              label: `Dispute Resolution (${metrics?.openDisputesCount ?? 0} Open)`,
              icon: AlertTriangle,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as SchoolTab)}
                className={`px-2.5 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap flex-shrink-0 ${
                  active
                    ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
                    : 'bg-white dark:bg-[#0B1340] border border-slate-200 dark:border-[#1E2E7A] text-[#0B1340] dark:text-slate-200 hover:bg-[#EEF2FB] dark:hover:bg-[#14205C]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Wordspring News & Information */}
        {activeTab === 'news' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleCreateNews}
              className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] p-5 space-y-3 h-fit"
            >
              <h2 className="font-heading font-extrabold text-sm flex items-center gap-1.5 text-[#0B1340] dark:text-white">
                <Plus className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
                <span>Publish Official Wordspring News</span>
              </h2>
              <input
                type="text"
                required
                minLength={3}
                value={newsTitle}
                onChange={(e) => setNewsTitle(e.target.value)}
                placeholder="Headline (e.g. Sunday Worship & Fellowship Schedule)"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
              />
              <select
                value={newsCategory}
                onChange={(e) => setNewsCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl font-semibold"
              >
                <option value="Announcement">{getNewsCategoryDisplayLabel('Announcement')}</option>
                <option value="Academics">{getNewsCategoryDisplayLabel('Academics')}</option>
                <option value="Hostel Notice">{getNewsCategoryDisplayLabel('Hostel Notice')}</option>
                <option value="SUG / Campus Event">{getNewsCategoryDisplayLabel('SUG / Campus Event')}</option>
              </select>
              <textarea
                rows={4}
                required
                minLength={10}
                value={newsBody}
                onChange={(e) => setNewsBody(e.target.value)}
                placeholder="Write official announcements for Wordspring Church members..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
              />

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    ref={newsFileRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    onChange={handleNewsFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingNewsMedia}
                    onClick={() => newsFileRef.current?.click()}
                    className="px-3 py-2 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#E1E9F8] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border border-[#C6D2EC] dark:border-[#24368A]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingNewsMedia ? 'Uploading...' : 'Attach News Video'}</span>
                  </button>
                  {newsVideoUrl && (
                    <button
                      type="button"
                      onClick={() => setNewsVideoUrl('')}
                      className="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      Clear video
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={newsVideoUrl}
                  onChange={(e) => setNewsVideoUrl(e.target.value)}
                  placeholder="Or paste Cloudinary video URL (optional)"
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newsPinned}
                  onChange={(e) => setNewsPinned(e.target.checked)}
                />
                <span>Pin announcement to top</span>
              </label>

              <button
                type="submit"
                disabled={isSavingNews || isUploadingNewsMedia}
                className="w-full py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {isSavingNews ? 'Publishing...' : 'Publish & Notify Members'}
              </button>
            </form>

            <div className="lg:col-span-2 space-y-3">
              {news.length === 0 ? (
                <div className="p-6 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] text-xs text-slate-500 dark:text-slate-300 text-center">
                  No official church bulletins published yet.
                </div>
              ) : (
                news.map((item) => (
                  <div
                    key={item.id}
                    className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] p-4 flex items-start justify-between gap-3"
                  >
                    {editingNewsId === item.id ? (
                      <form onSubmit={handleSaveEditNews} className="flex-1 space-y-2.5">
                        <input
                          type="text"
                          required
                          minLength={3}
                          value={editNewsTitle}
                          onChange={(e) => setEditNewsTitle(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl font-semibold"
                        />
                        <select
                          value={editNewsCategory}
                          onChange={(e) => setEditNewsCategory(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl font-semibold"
                        >
                          <option value="Announcement">{getNewsCategoryDisplayLabel('Announcement')}</option>
                          <option value="Academics">{getNewsCategoryDisplayLabel('Academics')}</option>
                          <option value="Hostel Notice">{getNewsCategoryDisplayLabel('Hostel Notice')}</option>
                          <option value="SUG / Campus Event">{getNewsCategoryDisplayLabel('SUG / Campus Event')}</option>
                        </select>
                        <textarea
                          rows={3}
                          required
                          minLength={10}
                          value={editNewsBody}
                          onChange={(e) => setEditNewsBody(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
                        />
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editNewsPinned}
                            onChange={(e) => setEditNewsPinned(e.target.checked)}
                          />
                          <span>Pin announcement to top</span>
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={isUpdatingNews}
                            className="px-3.5 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer disabled:opacity-60"
                          >
                            {isUpdatingNews ? 'Saving...' : 'Save Changes'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNewsId(null)}
                            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#14205C] hover:bg-slate-200 dark:hover:bg-[#1D2B6F] text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] text-[10px] font-bold">
                              {getNewsCategoryDisplayLabel(item.category)}
                            </span>
                            {item.isPinned && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2A7D0E] dark:text-[#6BE33A]">
                                <Pin className="w-3 h-3" /> Pinned
                              </span>
                            )}
                          </div>
                          <h3 className="font-bold text-sm text-[#0B1340] dark:text-white">{item.title}</h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">{item.body}</p>
                          {item.videoUrl && (
                            <div className="mt-2 rounded-xl overflow-hidden border border-slate-200 dark:border-[#24368A] max-w-sm bg-[#060A24]">
                              <video
                                src={optimizeCloudinaryVideoUrl(item.videoUrl)}
                                poster={getCloudinaryVideoPosterUrl(item.videoUrl)}
                                preload="metadata"
                                controls
                                className="w-full max-h-44"
                              />
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditNews(item)}
                            className="p-2 rounded-xl text-[#0B1340] dark:text-[#6BE33A] hover:bg-[#EEF2FB] dark:hover:bg-[#14205C] cursor-pointer"
                            aria-label={`Edit news ${item.title}`}
                            title="Edit post"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTogglePinNews(item)}
                            className="p-2 rounded-xl text-[#2A7D0E] dark:text-[#6BE33A] hover:bg-[#ECFBE5] dark:hover:bg-[#102B14]/70 cursor-pointer"
                            title={item.isPinned ? 'Unpin' : 'Pin to top'}
                          >
                            <Pin className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteNews(item.id)}
                            className="p-2 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                            aria-label={`Delete news ${item.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Official Church Videos */}
        {activeTab === 'videos' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handlePublishOfficialVideo}
              className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] p-5 space-y-3 h-fit"
            >
              <h2 className="font-heading font-extrabold text-sm flex items-center gap-1.5 text-[#0B1340] dark:text-white">
                <Video className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
                <span>Post Official Church Video</span>
              </h2>
              <input
                type="text"
                required
                minLength={3}
                value={videoTitle}
                onChange={(e) => setVideoTitle(e.target.value)}
                placeholder="Video Title (e.g. Sunday Sermon Highlights)"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
              />
              <textarea
                rows={3}
                value={videoCaption}
                onChange={(e) => setVideoCaption(e.target.value)}
                placeholder="Caption / notes for Wordspring members..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
              />
              <div className="space-y-1.5">
                <input
                  ref={videoFileRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  onChange={handleVideoFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isUploadingVideo}
                  onClick={() => videoFileRef.current?.click()}
                  className="px-3 py-2 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#E1E9F8] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer border border-[#C6D2EC] dark:border-[#24368A]"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingVideo ? 'Uploading...' : 'Upload Church Video'}</span>
                </button>
                <input
                  type="url"
                  required
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://res.cloudinary.com/.../video.mp4"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={isSavingVideo || isUploadingVideo}
                className="w-full py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {isSavingVideo ? 'Publishing...' : 'Publish Official Church Video'}
              </button>
            </form>

            <div className="lg:col-span-2 bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
              {videos.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-300 text-center">No uploaded videos yet.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
                  {videos.map((v) => (
                    <div key={v.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-[#0B1340] dark:text-white truncate">{v.title}</p>
                          <span className="px-2 py-0.5 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] text-[10px] font-bold">
                            {v.uploaderName}
                          </span>
                        </div>
                        <p className="text-slate-500 dark:text-slate-300 truncate">
                          {v.likeCount} likes • {v.shareCount} shares • {v.videoUrl}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteVideo(v.id)}
                        className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/70 text-red-700 dark:text-red-300 font-bold inline-flex items-center gap-1 flex-shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Transaction Disputes & Evidence Review */}
        {activeTab === 'disputes' && (
          <div className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
            <div className="px-4 py-3 bg-[#EEF2FB]/60 dark:bg-[#080E30] border-b border-slate-200 dark:border-[#1E2E7A]">
              <h2 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white">
                Member Transaction Disputes &amp; Escrow Resolution
              </h2>
            </div>
            {disputedFirstOrders.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-300 text-center">
                No orders or disputes recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
                {disputedFirstOrders.map((order) => (
                  <div
                    key={order.id}
                    className={`p-4 space-y-3 text-xs ${
                      order.status === 'disputed' ? 'bg-red-50/40 dark:bg-red-950/20' : ''
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-[#0B1340] dark:text-white">
                            #{order.orderNumber}
                          </span>
                          <span className="font-bold text-[#0B1340] dark:text-white">{order.productTitle}</span>
                          <strong className="text-[#0B1340] dark:text-[#6BE33A] tabular-nums">
                            ₦{order.totalAmountNaira.toLocaleString()}
                          </strong>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              order.status === 'disputed'
                                ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                : order.status === 'completed'
                                ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]'
                                : order.status === 'refunded'
                                ? 'bg-slate-200 dark:bg-[#14205C] text-slate-700 dark:text-slate-300'
                                : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A]'
                            }`}
                          >
                            {order.status}
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">
                          Buyer: <strong>{order.buyerName}</strong> ({order.buyerEmail}) • Seller:{' '}
                          <strong>{order.sellerName}</strong> ({order.sellerEmail})
                        </p>
                        <p className="text-slate-500 dark:text-slate-300">Delivery: {order.deliveryLocation}</p>
                      </div>
                    </div>

                    {order.disputeReason && (
                      <div className="p-3.5 rounded-2xl bg-white dark:bg-[#14205C] border border-red-200 dark:border-red-900/60 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-bold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4" />
                            Dispute Reason: {order.disputeReason}
                          </span>
                        </div>

                        {order.evidenceItems.length > 0 && (
                          <div>
                            <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase mb-1.5">
                              Buyer Attached Evidence ({order.evidenceItems.length})
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {order.evidenceItems.map((ev, idx) => (
                                <div
                                  key={`${order.id}-ev-${idx}`}
                                  className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#24368A] bg-[#060A24] aspect-video"
                                >
                                  {ev.mediaType === 'video' ? (
                                    <video
                                      src={optimizeCloudinaryVideoUrl(ev.url)}
                                      poster={getCloudinaryVideoPosterUrl(ev.url)}
                                      preload="metadata"
                                      controls
                                      className="w-full h-full object-contain"
                                    />
                                  ) : (
                                    <img
                                      src={optimizeCloudinaryImageUrl(ev.url, { width: 480 })}
                                      alt={ev.label || `Evidence ${idx + 1}`}
                                      loading="lazy"
                                      decoding="async"
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {order.resolutionNote && (
                          <p className="text-[11px] font-semibold text-[#2A7D0E] dark:text-[#6BE33A]">
                            Resolution Note: {order.resolutionNote}
                          </p>
                        )}
                      </div>
                    )}

                    {order.status === 'disputed' && (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={resolutionNotes[order.id] || ''}
                          onChange={(e) =>
                            setResolutionNotes((prev) => ({
                              ...prev,
                              [order.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional Church Admin ruling note..."
                          className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-white rounded-xl"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleResolveOrder(order.id, 'release_to_seller')}
                            className="px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Release to Seller (95%)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleResolveOrder(order.id, 'refund_buyer')}
                            className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Refund Buyer (100%)</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
