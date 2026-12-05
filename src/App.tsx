import React, { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { Header } from './components/Header';
import { FlashDropBanner } from './components/FlashDropBanner';
import { IntroSplash } from './components/IntroSplash';
import { MarketFeedSkeleton, NewsFeedSkeleton, RouteViewSkeleton } from './components/SkeletonLoaders';
import type { ProfileSubPage } from './components/ProfileView';
import type { SelectedSellerInfo } from './components/SellerProfileView';
import type { GoogleSignedInUserPayload } from './components/StudentAuthModal';
import {
  type BackendAuthSuccessPayload,
  type BackendAuthUserPayload,
  buildStudentProfileFromBackendAuth,
} from './utils/authValidation';
import type {
  CheckoutTarget,
  EscrowCheckoutConfirmation,
} from './components/OrderCheckoutModal';
import type { SubmitDisputePayload } from './components/OrdersView';
import { CategoryPills } from './components/CategoryPills';
import { FilterBar } from './components/FilterBar';
import { HorizontalCategoryRow } from './components/HorizontalCategoryRow';
import { ListingCard } from './components/ListingCard';
import { BottomNav } from './components/BottomNav';
import { OfflineIndicator } from './components/OfflineIndicator';
import { setSentryUserId } from './lib/sentry';
import { SCHOOL_LOGO_SRC } from './utils/introTypewriter';
import {
  MARKET_LISTINGS_CACHE_KEY,
  applyPromotedTargetsToListings,
  buildMarketListingsFromRows,
  filterValidCachedListings,
} from './utils/marketFeedCache';
import {
  loadCachedPortalNews,
  loadCachedSchoolNews,
  saveCachedPortalNews,
  saveCachedSchoolNews,
} from './utils/newsCache';
import { loadSavedCampusVideos, saveCampusVideos } from './utils/videoFeedCache';

const loadTikTokVideoFeedChunk = () =>
  import('./components/TikTokVideoFeed').then((m) => ({ default: m.TikTokVideoFeed }));
const TikTokVideoFeed = lazy(loadTikTokVideoFeedChunk);
const VideoPlayerModal = lazy(() =>
  import('./components/VideoPlayerModal').then((m) => ({ default: m.VideoPlayerModal }))
);
const PostChoiceModal = lazy(() =>
  import('./components/PostChoiceModal').then((m) => ({ default: m.PostChoiceModal }))
);
const PostListingModal = lazy(() =>
  import('./components/PostListingModal').then((m) => ({ default: m.PostListingModal }))
);
const PostVideoModal = lazy(() =>
  import('./components/PostVideoModal').then((m) => ({ default: m.PostVideoModal }))
);
const PostFlashDropModal = lazy(() =>
  import('./components/PostFlashDropModal').then((m) => ({ default: m.PostFlashDropModal }))
);
const FlashDropsModal = lazy(() =>
  import('./components/FlashDropsModal').then((m) => ({ default: m.FlashDropsModal }))
);
const ListingDetailModal = lazy(() =>
  import('./components/ListingDetailModal').then((m) => ({ default: m.ListingDetailModal }))
);
const OrdersView = lazy(() =>
  import('./components/OrdersView').then((m) => ({ default: m.OrdersView }))
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const SellerProfileView = lazy(() =>
  import('./components/SellerProfileView').then((m) => ({ default: m.SellerProfileView }))
);
const CompleteRegistrationModal = lazy(() =>
  import('./components/CompleteRegistrationModal').then((m) => ({
    default: m.CompleteRegistrationModal,
  }))
);
const StudentAuthModal = lazy(() =>
  import('./components/StudentAuthModal').then((m) => ({ default: m.StudentAuthModal }))
);
const OrderCheckoutModal = lazy(() =>
  import('./components/OrderCheckoutModal').then((m) => ({ default: m.OrderCheckoutModal }))
);
const NotificationsModal = lazy(() =>
  import('./components/NotificationsModal').then((m) => ({ default: m.NotificationsModal }))
);
const AdminPortal = lazy(() =>
  import('./components/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const SchoolAdminPortal = lazy(() =>
  import('./components/SchoolAdminPortal').then((m) => ({ default: m.SchoolAdminPortal }))
);
const NewsView = lazy(() =>
  import('./components/NewsView').then((m) => ({ default: m.NewsView }))
);
import {
  supabase,
  isUuid,
  isTrustedMediaHttpsUrl,
  signOutSupabase,
  createIdempotencyKey,
  bridgeGoogleTokenToSupabaseSession,
  getSupabaseAccessToken,
} from './lib/supabase';
import {
  auth as firebaseAuth,
  subscribeToGoogleAuth,
  signOutGoogle,
  getFirebaseIdToken,
} from './lib/firebase';
import {
  ThemePreference,
  applyThemeToDocument,
  loadThemePreference,
  saveThemePreference,
} from './utils/themePrefs';
import { clearOfflineFeedCaches } from './utils/accountSettings';
import {
  AvatarOverridesMap,
  applyAvatarOverridesToFlashDrops,
  applyAvatarOverridesToListings,
  applyAvatarOverridesToVideos,
  matchesSellerIdentity,
  registerAvatarOverride,
  resolveAvatarForEntity,
} from './utils/avatarSync';
import {
  CheckoutPaymentMethod,
  applySquadVerificationToOrders,
} from './utils/squadCheckout';
import {
  SUPABASE_PAGE_SIZE,
  buildPaginationRange,
  formatFriendlyRpcError,
  optimizeCloudinaryVideoUrl,
} from './utils/cloudinaryMedia';
import {
  PublicProfileRow,
  SupabaseProductRow,
  SupabaseSkillRow,
  SupabaseOrderRow,
  SupabaseAdRow,
  SupabaseVideoRow,
  SupabaseVideoCommentRow,
  SupabaseSchoolNewsRow,
  SupabaseNotificationRow,
  mapSupabaseProductToListing,
  mapSupabaseSkillToListing,
  mapSupabaseFlashDrop,
  mapSupabaseVideoToCampusVideo,
  mapSupabaseCommentRow,
  mapSupabaseOrderToStudentOrder,
  mapSupabaseAdToCampusAd,
  mapSupabaseSchoolNews,
  mapSupabaseNotification,
  mapSupabaseOrderStatus,
  getNextVendorRpcStatus,
} from './utils/supabaseMappers';
import { CURRENT_STUDENT_PROFILE } from './data/sampleListings';
import {
  collectMissingProfileIds,
  filterByRegisteredCreator,
  filterRealPersistedOrders,
} from './utils/registeredContent';
import {
  Listing,
  CampusVideo,
  VideoComment,
  StudentOrder,
  StudentProfile,
  FlashDrop,
  CampusCategory,
  CampusZone,
  AvailabilityStatus,
  NavigationTab,
  OrderStatus,
  PaymentStatus,
  AppNotification,
  NotificationKind,
  PortalNewsArticle,
  SchoolNewsItem,
  CampusAd,
  OrderDispute,
} from './types';
import {
  mergePaginatedSchoolNews,
  sortGozypolyNews,
} from './utils/newsSections';
import {
  computeAutoReleaseDeadlineIso,
  filterListings,
  getAvailabilityDisplayLabel,
  getLevelDisplayLabel,
  getUserOrderBuckets,
  shouldAutoReleaseOrder,
  sortListingsPromotedFirst,
} from './utils/marketplace';
import {
  HistorySnapshot,
  areSnapshotsSamePlace,
  clampScrollPosition,
  createHistorySnapshot,
  isValidHistorySnapshot,
} from './utils/navigationHistory';
import {
  CartItem,
  addItemToCart,
  canAddListingToCart,
  filterCartProductsOnly,
  removeItemFromCart,
  shouldShowFloatingCart,
  updateCartItemQuantity,
} from './utils/cart';
import { FloatingCartWidget } from './components/FloatingCartWidget';
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const SkillChatModal = lazy(() =>
  import('./components/SkillChatModal').then((m) => ({ default: m.SkillChatModal }))
);
import {
  Sparkles,
  FilterX,
  CheckCircle2,
  UtensilsCrossed,
  Scissors,
  BookOpen,
  Shirt,
  Bike,
  BellRing,
  ShoppingBag,
  Plus,
} from 'lucide-react';

const PROFILE_STORAGE_KEY = 'gpc_student_profile_v1';
const ORDERS_STORAGE_KEY = 'gpc_student_orders_v1';
const CART_STORAGE_KEY = 'gpc_campus_cart_v1';
const AVATAR_OVERRIDES_STORAGE_KEY = 'gpc_avatar_overrides_v1';

function loadSavedAvatarOverrides(): AvatarOverridesMap {
  try {
    const raw = window.localStorage.getItem(AVATAR_OVERRIDES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AvatarOverridesMap;
      if (parsed && typeof parsed === 'object') {
        return parsed;
      }
    }
  } catch {
    // Ignore localStorage parse/access issues
  }
  return {};
}

function loadSavedCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CartItem[];
      if (Array.isArray(parsed)) {
        return filterCartProductsOnly(parsed);
      }
    }
  } catch {
    // Ignore localStorage parse/access issues
  }
  return [];
}

function loadSavedProfile(): StudentProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StudentProfile;
      if (parsed && parsed.email && parsed.isGoogleSignedIn) {
        return { ...CURRENT_STUDENT_PROFILE, ...parsed };
      }
    }
  } catch {
    // Ignore localStorage parse/access issues
  }
  return { ...CURRENT_STUDENT_PROFILE };
}

function loadSavedOrders(): StudentOrder[] {
  try {
    const raw = window.localStorage.getItem(ORDERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return filterRealPersistedOrders(parsed);
    }
  } catch {
    // Ignore localStorage parse/access issues
  }
  return [];
}

function loadSavedMarketListings(): Listing[] {
  try {
    const raw = window.localStorage.getItem(MARKET_LISTINGS_CACHE_KEY);
    if (raw) {
      return filterValidCachedListings(JSON.parse(raw));
    }
  } catch {
    // Ignore localStorage parse/access issues
  }
  return [];
}

function saveMarketListingsCache(items: readonly Listing[]): void {
  try {
    const valid = filterValidCachedListings(items);
    window.localStorage.setItem(MARKET_LISTINGS_CACHE_KEY, JSON.stringify(valid));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const isSuperAdminRoute = pathname === '/bobo' || pathname.startsWith('/bobo/');
  const isSchoolAdminRoute =
    pathname === '/school-admin' || pathname.startsWith('/school-admin/');

  const initialProfile = useMemo(() => loadSavedProfile(), []);
  const initialOrders = useMemo(() => loadSavedOrders(), []);
  const initialMarketListings = useMemo(() => loadSavedMarketListings(), []);
  const initialCachedPortalNews = useMemo(() => loadCachedPortalNews(), []);
  const initialCachedSchoolNews = useMemo(() => loadCachedSchoolNews(), []);

  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute || typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') !== '1';
  });
  const [listings, setListings] = useState<Listing[]>(initialMarketListings);
  const [isMarketLoading, setIsMarketLoading] = useState(initialMarketListings.length === 0);
  const [videos, setVideos] = useState<CampusVideo[]>(() => loadSavedCampusVideos());
  const [videosPage, setVideosPage] = useState(0);
  const [hasMoreVideos, setHasMoreVideos] = useState(false);
  const [isLoadingMoreVideos, setIsLoadingMoreVideos] = useState(false);
  const [orders, setOrders] = useState<StudentOrder[]>(initialOrders);
  const [portalNews, setPortalNews] = useState<PortalNewsArticle[]>(
    () => initialCachedPortalNews?.items ?? []
  );
  const [isPortalNewsLoading, setIsPortalNewsLoading] = useState(
    () => (initialCachedPortalNews?.items.length ?? 0) === 0
  );
  const [portalNewsUpdated, setPortalNewsUpdated] = useState<string | null>(
    () => initialCachedPortalNews?.lastUpdated ?? null
  );
  const [portalNewsError, setPortalNewsError] = useState<string | null>(null);
  const [gozypolyNews, setGozypolyNews] = useState<SchoolNewsItem[]>(
    () => initialCachedSchoolNews?.items ?? []
  );
  const [isGozypolyNewsLoading, setIsGozypolyNewsLoading] = useState(
    () => (initialCachedSchoolNews?.items.length ?? 0) === 0
  );
  const [gozypolyNewsError, setGozypolyNewsError] = useState<string | null>(null);
  const [gozypolyNewsPage, setGozypolyNewsPage] = useState(0);
  const [hasMoreGozypolyNews, setHasMoreGozypolyNews] = useState(false);
  const [isLoadingMoreGozypolyNews, setIsLoadingMoreGozypolyNews] = useState(false);
  const [, setCampusAds] = useState<CampusAd[]>([]);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const autoReleasingOrderIdsRef = useRef<Set<string>>(new Set());
  const [verifyingSquadRef, setVerifyingSquadRef] = useState<string | null>(null);
  const [flashDrops, setFlashDrops] = useState<FlashDrop[]>([]);
  const [profile, setProfile] = useState<StudentProfile>(initialProfile);
  const [sellerAvatarOverrides, setSellerAvatarOverrides] = useState<AvatarOverridesMap>(() =>
    loadSavedAvatarOverrides()
  );
  const [productsPage, setProductsPage] = useState(0);
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState(false);

  // Real Google sign-in + Backend JWT in-memory session (never saved to localStorage/sessionStorage)
  const backendAccessTokenRef = useRef<string | null>(null);
  const hasBackendSessionRef = useRef<boolean>(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalReason, setAuthModalReason] = useState<string | undefined>(undefined);
  const [isRegistrationModalOpen, setIsRegistrationModalOpen] = useState(false);
  const [pendingEmail, setPendingEmail] = useState(initialProfile.email);
  const [checkoutTarget, setCheckoutTarget] = useState<CheckoutTarget | null>(null);

  // Active navigation tab
  const [activeTab, setActiveTab] = useState<NavigationTab>('feed');
  const [returnTab, setReturnTab] = useState<NavigationTab>('feed');
  const [selectedSeller, setSelectedSeller] = useState<SelectedSellerInfo | null>(null);

  // Filter state
  const [selectedCategory, setSelectedCategory] = useState<CampusCategory>('All');
  const [selectedZone, setSelectedZone] = useState<CampusZone>('All Zones');
  const [selectedAvailability, setSelectedAvailability] = useState<AvailabilityStatus | 'All'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [deliveryOnly, setDeliveryOnly] = useState(false);
  const [topHustlersOnly, setTopHustlersOnly] = useState(false);

  // Modal states
  const [isPostChoiceOpen, setIsPostChoiceOpen] = useState(false);
  const [isPostListingOpen, setIsPostListingOpen] = useState(false);
  const [isPostVideoOpen, setIsPostVideoOpen] = useState(false);
  const [isPostFlashDropOpen, setIsPostFlashDropOpen] = useState(false);
  const [isAllFlashDropsOpen, setIsAllFlashDropsOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null);
  const [chatListing, setChatListing] = useState<Listing | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<CampusVideo | null>(null);
  const [openVideoWithComments, setOpenVideoWithComments] = useState(false);
  const [cartItems, setCartItems] = useState<CartItem[]>(() => loadSavedCart());
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);
  const [profileSubPage, setProfileSubPage] = useState<ProfileSubPage>('listings');
  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    loadThemePreference()
  );

  useEffect(() => {
    applyThemeToDocument(themePreference);
    if (
      themePreference !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => applyThemeToDocument('system');
    mq.addEventListener?.('change', handleChange);
    return () => mq.removeEventListener?.('change', handleChange);
  }, [themePreference]);

  const handleChangeThemePreference = (nextPref: ThemePreference) => {
    setThemePreference(nextPref);
    saveThemePreference(nextPref);
    const effective = applyThemeToDocument(nextPref);
    showToast(
      nextPref === 'system'
        ? `Theme set to System (${effective === 'dark' ? 'Dark' : 'Light'})`
        : effective === 'dark'
        ? '🌙 Dark Mode enabled'
        : '☀️ Light Mode enabled'
    );
  };

  // Refs & helpers for phone/browser Back button exact view + scroll restoration
  const listingsRef = useRef<Listing[]>(listings);
  const videosRef = useRef<CampusVideo[]>(videos);
  listingsRef.current = listings;
  videosRef.current = videos;

  const liveFiltersRef = useRef({
    selectedCategory,
    selectedZone,
    selectedAvailability,
    searchQuery,
    deliveryOnly,
    topHustlersOnly,
  });
  liveFiltersRef.current = {
    selectedCategory,
    selectedZone,
    selectedAvailability,
    searchQuery,
    deliveryOnly,
    topHustlersOnly,
  };

  const scrollMemoryRef = useRef<
    Map<string, { scrollY: number; rowScrolls: Record<string, number> }>
  >(new Map());
  const currentSnapshotRef = useRef<HistorySnapshot>(
    createHistorySnapshot({
      activeTab: 'feed',
      profileSubPage: 'listings',
    })
  );
  const pushedHistoryDepthRef = useRef(0);
  const isRestoringScrollRef = useRef(false);
  const restoreTimerRef = useRef<number | null>(null);

  const captureLiveScroll = useCallback(() => {
    const rowScrolls: Record<string, number> = {};
    if (typeof document !== 'undefined') {
      document.querySelectorAll<HTMLElement>('[data-row-scroll]').forEach((el) => {
        const key = el.dataset.rowScroll;
        if (key && el.scrollLeft > 0) {
          rowScrolls[key] = Math.round(el.scrollLeft);
        }
      });
    }
    return {
      scrollY: typeof window !== 'undefined' ? Math.round(window.scrollY) : 0,
      rowScrolls,
    };
  }, []);

  const restoreScrollCoordinates = useCallback(
    (targetY: number, targetRowScrolls: Record<string, number>) => {
      if (typeof window === 'undefined') return;
      isRestoringScrollRef.current = true;
      if (restoreTimerRef.current !== null) {
        window.clearTimeout(restoreTimerRef.current);
      }

      const applyScroll = () => {
        const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        window.scrollTo({ top: clampScrollPosition(targetY, maxY), behavior: 'auto' });
        document.querySelectorAll<HTMLElement>('[data-row-scroll]').forEach((el) => {
          const key = el.dataset.rowScroll;
          if (key) {
            el.scrollTo({ left: targetRowScrolls[key] ?? 0, behavior: 'auto' });
          }
        });
      };

      requestAnimationFrame(() => {
        requestAnimationFrame(applyScroll);
      });
      window.setTimeout(applyScroll, 60);
      restoreTimerRef.current = window.setTimeout(() => {
        applyScroll();
        isRestoringScrollRef.current = false;
        restoreTimerRef.current = null;
      }, 120);
    },
    []
  );

  const applySnapshotToState = useCallback((snapshot: HistorySnapshot) => {
    setActiveTab(snapshot.activeTab);
    setProfileSubPage(snapshot.profileSubPage);
    setSelectedSeller(snapshot.selectedSeller);
    setSelectedCategory(snapshot.selectedCategory);
    setSelectedZone(snapshot.selectedZone);
    setSelectedAvailability(snapshot.selectedAvailability);
    setSearchQuery(snapshot.searchQuery);
    setDeliveryOnly(snapshot.deliveryOnly);
    setTopHustlersOnly(snapshot.topHustlersOnly);
    setSelectedListing(
      snapshot.selectedListingId
        ? listingsRef.current.find((item) => item.id === snapshot.selectedListingId) ?? null
        : null
    );
    setSelectedVideo(
      snapshot.selectedVideoId
        ? videosRef.current.find((item) => item.id === snapshot.selectedVideoId) ?? null
        : null
    );
    setOpenVideoWithComments(snapshot.openVideoWithComments);
    setIsCartDrawerOpen(snapshot.isCartDrawerOpen);
    setIsNotificationsOpen(snapshot.isNotificationsOpen);
    setIsAllFlashDropsOpen(snapshot.isAllFlashDropsOpen);
  }, []);

  const navigateTo = useCallback(
    (
      patch: Partial<Omit<HistorySnapshot, 'entryId'>>,
      options?: { scrollToTop?: boolean; replace?: boolean }
    ) => {
      const liveScroll = captureLiveScroll();
      const prev: HistorySnapshot = {
        ...currentSnapshotRef.current,
        ...liveFiltersRef.current,
      };
      scrollMemoryRef.current.set(prev.entryId, liveScroll);

      if (typeof window !== 'undefined' && !options?.replace) {
        try {
          window.history.replaceState(
            {
              ...prev,
              scrollY: liveScroll.scrollY,
              rowScrolls: liveScroll.rowScrolls,
            },
            ''
          );
        } catch {
          // Ignore restricted history environments
        }
      }

      const nextSnapshot = createHistorySnapshot({
        ...prev,
        ...patch,
        entryId: options?.replace ? prev.entryId : undefined,
        scrollY: options?.scrollToTop ? 0 : liveScroll.scrollY,
        rowScrolls: options?.scrollToTop ? {} : liveScroll.rowScrolls,
      });

      if (areSnapshotsSamePlace(prev, nextSnapshot)) {
        return;
      }

      applySnapshotToState(nextSnapshot);
      currentSnapshotRef.current = nextSnapshot;
      scrollMemoryRef.current.set(nextSnapshot.entryId, {
        scrollY: nextSnapshot.scrollY,
        rowScrolls: nextSnapshot.rowScrolls || {},
      });

      if (typeof window !== 'undefined') {
        try {
          if (options?.replace) {
            window.history.replaceState(nextSnapshot, '');
          } else {
            window.history.pushState(nextSnapshot, '');
            pushedHistoryDepthRef.current += 1;
          }
        } catch {
          // Ignore restricted history environments
        }

        if (options?.scrollToTop) {
          requestAnimationFrame(() => {
            window.scrollTo({ top: 0, behavior: 'auto' });
          });
        }
      }
    },
    [applySnapshotToState, captureLiveScroll]
  );

  const navigateBackOrFallback = useCallback(
    (fallbackPatch: Partial<Omit<HistorySnapshot, 'entryId'>>) => {
      if (typeof window !== 'undefined' && pushedHistoryDepthRef.current > 0) {
        window.history.back();
        return;
      }
      navigateTo(fallbackPatch, { scrollToTop: false });
    },
    [navigateTo]
  );

  useEffect(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute || typeof window === 'undefined') return;

    const previousScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';

    const existingState = window.history.state;
    if (isValidHistorySnapshot(existingState)) {
      currentSnapshotRef.current = existingState;
      applySnapshotToState(existingState);
      restoreScrollCoordinates(existingState.scrollY, existingState.rowScrolls || {});
    } else {
      const initialSnap = currentSnapshotRef.current;
      scrollMemoryRef.current.set(initialSnap.entryId, { scrollY: 0, rowScrolls: {} });
      try {
        window.history.replaceState(initialSnap, '');
      } catch {
        // Ignore restricted history environments
      }
    }

    let scrollFramePending = false;
    const handleAnyScroll = () => {
      if (scrollFramePending || isRestoringScrollRef.current) return;
      scrollFramePending = true;
      requestAnimationFrame(() => {
        scrollFramePending = false;
        if (isRestoringScrollRef.current) return;
        const activeId = currentSnapshotRef.current.entryId;
        scrollMemoryRef.current.set(activeId, captureLiveScroll());
      });
    };

    const handlePopState = (event: PopStateEvent) => {
      if (pushedHistoryDepthRef.current > 0) {
        pushedHistoryDepthRef.current -= 1;
      }
      const target = isValidHistorySnapshot(event.state)
        ? event.state
        : createHistorySnapshot({ activeTab: 'feed' });

      const cachedScroll = scrollMemoryRef.current.get(target.entryId);
      const targetY = cachedScroll ? cachedScroll.scrollY : target.scrollY;
      const targetRows = cachedScroll ? cachedScroll.rowScrolls : target.rowScrolls || {};

      currentSnapshotRef.current = target;
      applySnapshotToState(target);
      restoreScrollCoordinates(targetY, targetRows);
    };

    window.addEventListener('popstate', handlePopState);
    document.addEventListener('scroll', handleAnyScroll, { capture: true, passive: true });

    return () => {
      window.history.scrollRestoration = previousScrollRestoration;
      window.removeEventListener('popstate', handlePopState);
      document.removeEventListener('scroll', handleAnyScroll, true);
    };
  }, [
    isSuperAdminRoute,
    isSchoolAdminRoute,
    applySnapshotToState,
    captureLiveScroll,
    restoreScrollCoordinates,
  ]);

  // Notifications feed
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const addNotification = (title: string, message: string, kind: NotificationKind) => {
    setNotifications((prev) => [
      {
        id: 'notif-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        title,
        message,
        timestamp: 'Just now',
        read: false,
        kind,
      },
      ...prev,
    ]);
  };

  // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  };

  // Persist orders locally so Squad callback redirects restore order state cleanly
  useEffect(() => {
    try {
      window.localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
    } catch {
      // Ignore storage quota errors
    }
  }, [orders]);

  // Persist campus satchel items locally
  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [cartItems]);

  const loadPortalNews = useCallback(async (forceRefresh = false) => {
    setIsPortalNewsLoading(true);
    setPortalNewsError(null);
    try {
      const res = await fetch(
        forceRefresh ? '/api/news/portal?refresh=1' : '/api/news/portal'
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.articles)) {
        const updatedAt = typeof data.lastUpdated === 'string' ? data.lastUpdated : null;
        setPortalNews(data.articles);
        if (updatedAt) {
          setPortalNewsUpdated(updatedAt);
        }
        saveCachedPortalNews(data.articles, updatedAt);
      } else {
        setPortalNewsError(data?.error || 'Could not load curated community news.');
      }
    } catch {
      setPortalNewsError('Unable to reach the Community News Portal service.');
    } finally {
      setIsPortalNewsLoading(false);
    }
  }, []);

  const loadGozypolyNews = useCallback(async () => {
    setIsGozypolyNewsLoading(true);
    setGozypolyNewsError(null);
    try {
      const { from, to } = buildPaginationRange(0, SUPABASE_PAGE_SIZE);
      const { data: rowsData, error } = await supabase
        .from('school_news')
        .select('id, author_id, headline, body, category, video_url, is_pinned, created_at')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        setGozypolyNewsError(error.message || 'Could not load Wordspring Church Admin bulletins.');
        return;
      }

      const newsRows = (rowsData || []) as SupabaseSchoolNewsRow[];
      const authorIds = Array.from(
        new Set(newsRows.map((r) => r.author_id).filter(Boolean))
      );
      let authorMap = new Map<string, PublicProfileRow>();
      if (authorIds.length > 0) {
        const { data: authorsData } = await supabase
          .from('public_profiles')
          .select('id, full_name, avatar_url, avatar_public_id')
          .in('id', authorIds)
          .range(0, SUPABASE_PAGE_SIZE - 1);
        authorMap = new Map(
          ((authorsData || []) as PublicProfileRow[]).map((p) => [p.id, p])
        );
      }

      const mapped = sortGozypolyNews(
        newsRows.map((row) => mapSupabaseSchoolNews(row, authorMap))
      );
      setGozypolyNews(mapped);
      saveCachedSchoolNews(mapped);
      setGozypolyNewsPage(0);
      setHasMoreGozypolyNews(newsRows.length >= SUPABASE_PAGE_SIZE);
    } catch {
      setGozypolyNewsError('Unable to reach Wordspring Church news.');
    } finally {
      setIsGozypolyNewsLoading(false);
    }
  }, []);

  const handleLoadMoreGozypolyNews = useCallback(async () => {
    if (isLoadingMoreGozypolyNews || !hasMoreGozypolyNews) return;
    setIsLoadingMoreGozypolyNews(true);
    try {
      const nextPage = gozypolyNewsPage + 1;
      const { from, to } = buildPaginationRange(nextPage, SUPABASE_PAGE_SIZE);
      const { data: moreRows, error } = await supabase
        .from('school_news')
        .select('id, author_id, headline, body, category, video_url, is_pinned, created_at')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        setGozypolyNewsError(error.message || 'Could not load more Wordspring bulletins.');
        return;
      }

      const newsRows = (moreRows || []) as SupabaseSchoolNewsRow[];
      setGozypolyNewsPage(nextPage);
      setHasMoreGozypolyNews(newsRows.length >= SUPABASE_PAGE_SIZE);

      if (newsRows.length > 0) {
        const authorIds = Array.from(
          new Set(newsRows.map((r) => r.author_id).filter(Boolean))
        );
        let authorMap = new Map<string, PublicProfileRow>();
        if (authorIds.length > 0) {
          const { data: authorsData } = await supabase
            .from('public_profiles')
            .select('id, full_name, avatar_url, avatar_public_id')
            .in('id', authorIds)
            .range(0, SUPABASE_PAGE_SIZE - 1);
          authorMap = new Map(
            ((authorsData || []) as PublicProfileRow[]).map((p) => [p.id, p])
          );
        }
        const mappedMore = newsRows.map((row) => mapSupabaseSchoolNews(row, authorMap));
        setGozypolyNews((prev) => {
          const merged = mergePaginatedSchoolNews(prev, mappedMore);
          saveCachedSchoolNews(merged);
          return merged;
        });
      }
    } finally {
      setIsLoadingMoreGozypolyNews(false);
    }
  }, [gozypolyNewsPage, hasMoreGozypolyNews, isLoadingMoreGozypolyNews]);

  const syncAuthenticatedUser = useCallback(
    async (user: {
      id: string;
      email?: string;
      user_metadata?: Record<string, any>;
    }) => {
      setSentryUserId(user.id);
      const { data: dbProfile } = await supabase
        .from('profiles')
        .select('id, full_name, email, avatar_url, avatar_public_id, role, is_banned, wallet_balance')
        .eq('id', user.id)
        .maybeSingle();

      const meta = user.user_metadata || {};
      const emailLower = (dbProfile?.email || user.email || '').toLowerCase();
      const walletBal = Number(dbProfile?.wallet_balance ?? 0);

      setProfile((prev) => {
        const isSameEmail = prev.email?.toLowerCase() === emailLower;
        const avatarCandidate =
          (meta.hasCustomAvatar && meta.avatar_url) ||
          dbProfile?.avatar_url ||
          meta.avatar_url ||
          (isSameEmail && prev.hasCustomAvatar ? prev.avatarUrl : undefined) ||
          meta.picture ||
          prev.avatarUrl;

        const nextProfile: StudentProfile = {
          ...prev,
          id: user.id,
          email: emailLower,
          name:
            dbProfile?.full_name ||
            meta.full_name ||
            meta.name ||
            (isSameEmail ? prev.name : emailLower.split('@')[0]),
          avatarUrl: avatarCandidate,
          hasCustomAvatar: Boolean(
            dbProfile?.avatar_url || meta.hasCustomAvatar || (isSameEmail && prev.hasCustomAvatar)
          ),
          role: (dbProfile?.role as StudentProfile['role']) || 'student',
          isBanned: Boolean(dbProfile?.is_banned),
          walletBalance: Number.isFinite(walletBal) ? walletBal : 0,
          gender: (meta.gender as StudentProfile['gender']) || prev.gender,
          level: (meta.level as StudentProfile['level']) || prev.level,
          matricNumber: (meta.matricNumber as string) || prev.matricNumber,
          department: (meta.department as string) || prev.department,
          hostelZone: (meta.hostelZone as StudentProfile['hostelZone']) || prev.hostelZone,
          roomNumber: (meta.roomNumber as string) || prev.roomNumber,
          phone: (meta.phone as string) || prev.phone,
          availability: (meta.availability as AvailabilityStatus) || prev.availability,
          isGoogleSignedIn: true,
          registrationCompleted: Boolean(
            meta.registrationCompleted ?? (isSameEmail ? prev.registrationCompleted : false)
          ),
        };
        try {
          window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
        } catch {
          // ignore storage errors
        }
        return nextProfile;
      });
      if (emailLower) {
        setPendingEmail(emailLower);
      }
    },
    []
  );

  // Hydrate Marketplace Products first (instant priority query), then Flash Drops, Videos, Ads, Orders & Notifications in parallel
  const loadCampusFeeds = useCallback(async () => {
    try {
      const { from, to } = buildPaginationRange(0, SUPABASE_PAGE_SIZE);

      // Kick off secondary requests immediately in parallel so they never block Market listings
      const sessionPromise = supabase.auth.getSession();
      const flashDropsPromise = supabase
        .from('flash_drops')
        .select('id, seller_id, title, description, category, price, is_flash_drop, original_price, flash_price, stock_quantity, duration_minutes, expires_at, image_url, zone, is_active, created_at')
        .order('expires_at', { ascending: true })
        .range(from, to);
      const videosPromise = supabase
        .from('videos')
        .select('id, uploader_id, title, caption, video_url, thumbnail_url, like_count, share_count, created_at')
        .order('created_at', { ascending: false })
        .range(from, to);
      const commentsPromise = supabase
        .from('video_comments')
        .select('id, video_id, user_id, content, created_at')
        .order('created_at', { ascending: false })
        .range(from, to);
      const adsPromise = supabase
        .from('ads')
        .select('id, advertiser_id, title, caption, media_type, media_url, target_link, duration_days, amount_paid, status, rejection_reason, starts_at, ends_at, created_at')
        .eq('status', 'approved')
        .order('created_at', { ascending: false })
        .range(from, to);
      const avatarMapPromise = fetch('/api/supabase/avatar-map')
        .then((r) => r.json())
        .then((d) =>
          d?.overrides && typeof d.overrides === 'object' ? (d.overrides as AvatarOverridesMap) : {}
        )
        .catch(() => ({} as AvatarOverridesMap));

      // Priority Stage 1: Fetch public profiles, products, and skills immediately
      const [publicProfilesRes, productsRes, skillsRes] = await Promise.all([
        supabase
          .from('public_profiles')
          .select('id, full_name, avatar_url, avatar_public_id')
          .range(from, to),
        supabase
          .from('products')
          .select('*')
          .eq('is_active', true)
          .eq('is_flash_drop', false)
          .order('created_at', { ascending: false })
          .range(from, to),
        supabase
          .from('skills')
          .select('id, provider_id, title, description, category, rate, zone, is_active, created_at')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .range(from, to),
      ]);

      const profileById = new Map<string, PublicProfileRow>(
        ((publicProfilesRes.data || []) as PublicProfileRow[]).map((p) => [p.id, p])
      );
      const prodRows = (productsRes.data || []) as SupabaseProductRow[];
      const skillRows = (skillsRes.data || []) as SupabaseSkillRow[];

      const missingMarketCreators = collectMissingProfileIds(
        [...prodRows.map((p) => p.seller_id), ...skillRows.map((s) => s.provider_id)],
        profileById
      );
      if (missingMarketCreators.length > 0) {
        const { data: extraMarketProfiles } = await supabase
          .from('public_profiles')
          .select('id, full_name, avatar_url, avatar_public_id')
          .in('id', missingMarketCreators.slice(0, 100));
        ((extraMarketProfiles || []) as PublicProfileRow[]).forEach((p) => {
          profileById.set(p.id, p);
        });
      }

      setProductsPage(0);
      setHasMoreProducts(prodRows.length >= SUPABASE_PAGE_SIZE);

      const priorityListings = buildMarketListingsFromRows({
        prodRows,
        skillRows,
        profileById,
      });
      setListings(priorityListings);
      saveMarketListingsCache(priorityListings);
      setIsMarketLoading(false);

      // Stage 2: Resolve remaining feeds & enrichment without delaying initial market render
      const [
        sessionRes,
        flashDropsRes,
        videosRes,
        commentsRes,
        adsRes,
        sbAvatarOverrides,
      ] = await Promise.all([
        sessionPromise,
        flashDropsPromise,
        videosPromise,
        commentsPromise,
        adsPromise,
        avatarMapPromise,
      ]);

      const uid = sessionRes.data.session?.user?.id || null;
      const adRows = (adsRes.data || []) as SupabaseAdRow[];
      const dropRows = (flashDropsRes.data || []) as SupabaseProductRow[];
      const commentRows = (commentsRes.data || []) as SupabaseVideoCommentRow[];
      const vidRows = (videosRes.data || []) as SupabaseVideoRow[];

      const missingSecondaryCreators = collectMissingProfileIds(
        [
          ...dropRows.map((d) => d.seller_id),
          ...vidRows.map((v) => v.uploader_id),
          ...commentRows.map((c) => c.user_id),
          ...adRows.map((a) => a.advertiser_id),
        ],
        profileById
      );
      if (missingSecondaryCreators.length > 0) {
        const { data: extraProfiles } = await supabase
          .from('public_profiles')
          .select('id, full_name, avatar_url, avatar_public_id')
          .in('id', missingSecondaryCreators.slice(0, 100));
        ((extraProfiles || []) as PublicProfileRow[]).forEach((p) => {
          profileById.set(p.id, p);
        });
      }

      const dbAvatarOverrides: AvatarOverridesMap = { ...sbAvatarOverrides };
      profileById.forEach((pub) => {
        const resolvedUrl = pub.avatar_url || dbAvatarOverrides[`id:${pub.id}`] || null;
        if (resolvedUrl) {
          pub.avatar_url = resolvedUrl;
          dbAvatarOverrides[`id:${pub.id}`] = resolvedUrl;
          if (pub.full_name) {
            dbAvatarOverrides[`name:${pub.full_name.trim().toLowerCase()}`] = resolvedUrl;
          }
        }
      });
      if (Object.keys(dbAvatarOverrides).length > 0) {
        setSellerAvatarOverrides((prev) => {
          const merged = { ...prev, ...dbAvatarOverrides };
          try {
            window.localStorage.setItem(AVATAR_OVERRIDES_STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore storage errors
          }
          return merged;
        });
      }

      const registeredAds = filterByRegisteredCreator(
        adRows,
        (a) => a.advertiser_id,
        profileById
      );
      setCampusAds(registeredAds.map((a) => mapSupabaseAdToCampusAd(a, profileById)));
      const promotedTargets = new Set(
        registeredAds.map((a) => (a.target_link || '').trim()).filter(Boolean)
      );
      if (promotedTargets.size > 0) {
        setListings((prev) => {
          const updated = applyPromotedTargetsToListings(prev, promotedTargets);
          saveMarketListingsCache(updated);
          return updated;
        });
      }

      const registeredDrops = filterByRegisteredCreator(
        dropRows,
        (d) => d.seller_id,
        profileById
      );
      const seenDropIds = new Set<string>();
      setFlashDrops(
        registeredDrops
          .map((d) => mapSupabaseFlashDrop(d, profileById.get(d.seller_id)))
          .filter((d) => {
            if (seenDropIds.has(d.id)) return false;
            seenDropIds.add(d.id);
            return true;
          })
      );

      let likedVideoIds = new Set<string>();
      if (uid) {
        const { data: likesData } = await supabase
          .from('video_likes')
          .select('video_id')
          .eq('user_id', uid)
          .range(from, to);
        likedVideoIds = new Set(
          ((likesData || []) as Array<{ video_id: string }>).map((l) => l.video_id)
        );
      }

      const commentsByVideo = new Map<string, VideoComment[]>();
      filterByRegisteredCreator(commentRows, (c) => c.user_id, profileById).forEach((c) => {
        const mapped = mapSupabaseCommentRow(c, profileById.get(c.user_id));
        const list = commentsByVideo.get(c.video_id) || [];
        list.push(mapped);
        commentsByVideo.set(c.video_id, list);
      });

      const registeredVideos = filterByRegisteredCreator(
        vidRows,
        (v) => v.uploader_id,
        profileById
      );
      const mappedVideos = registeredVideos.map((v) =>
        mapSupabaseVideoToCampusVideo(
          v,
          profileById.get(v.uploader_id),
          likedVideoIds,
          commentsByVideo.get(v.id) || []
        )
      );
      setVideos(mappedVideos);
      saveCampusVideos(mappedVideos);
      setVideosPage(0);
      setHasMoreVideos(vidRows.length >= SUPABASE_PAGE_SIZE);

      if (uid) {
        const [ordersRes, notifRes] = await Promise.all([
          supabase
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, to),
          supabase
            .from('notifications')
            .select('id, user_id, kind, title, message, reference_id, is_read, created_at')
            .eq('user_id', uid)
            .order('created_at', { ascending: false })
            .range(from, to),
        ]);

        const notifRows = (notifRes.data || []) as SupabaseNotificationRow[];
        setNotifications(notifRows.map(mapSupabaseNotification));

        const vendorNoteByOrderId = new Map<string, string>();
        for (const n of notifRows) {
          if (n.kind === 'order' && n.reference_id && n.message && !vendorNoteByOrderId.has(n.reference_id)) {
            vendorNoteByOrderId.set(n.reference_id, n.message);
          }
        }

        const orderRows = (ordersRes.data || []) as SupabaseOrderRow[];
        if (orderRows.length > 0) {
          const missingOrderUsers = collectMissingProfileIds(
            orderRows.flatMap((o) => [o.buyer_id, o.seller_id]),
            profileById
          );
          if (missingOrderUsers.length > 0) {
            const { data: extraOrderUsers } = await supabase
              .from('public_profiles')
              .select('id, full_name, avatar_url, avatar_public_id')
              .in('id', missingOrderUsers.slice(0, 100));
            ((extraOrderUsers || []) as PublicProfileRow[]).forEach((p) => {
              profileById.set(p.id, p);
            });
          }

          const productMap = new Map<string, SupabaseProductRow>(
            [...prodRows, ...dropRows].map((p) => [p.id, p])
          );
          const skillMap = new Map<string, SupabaseSkillRow>(
            skillRows.map((s) => [s.id, s])
          );
          const missingIds = Array.from(
            new Set(
              orderRows
                .map((o) => o.product_id)
                .filter((pid): pid is string => typeof pid === 'string' && pid.length > 0 && !productMap.has(pid))
            )
          );
          if (missingIds.length > 0) {
            const { data: extraProds } = await supabase
              .from('products')
              .select('*')
              .in('id', missingIds)
              .range(0, SUPABASE_PAGE_SIZE - 1);
            ((extraProds || []) as SupabaseProductRow[]).forEach((p) =>
              productMap.set(p.id, p)
            );
          }

          const dbMapped = orderRows.map((o) =>
            mapSupabaseOrderToStudentOrder(o, productMap, profileById, skillMap, vendorNoteByOrderId)
          );
          setOrders(dbMapped);
        } else {
          setOrders([]);
        }
      } else {
        setNotifications([]);
        setOrders([]);
      }
    } catch {
      // Non-blocking feed hydration
    } finally {
      setIsMarketLoading(false);
    }
  }, []);

  const handleLoadMoreProducts = useCallback(async () => {
    if (isLoadingMoreProducts || !hasMoreProducts) return;
    setIsLoadingMoreProducts(true);
    try {
      const nextPage = productsPage + 1;
      const { from, to } = buildPaginationRange(nextPage, SUPABASE_PAGE_SIZE);
      const { data: moreProds } = await supabase
        .from('products')
        .select('id, seller_id, title, description, category, price, is_flash_drop, original_price, flash_price, stock_quantity, duration_minutes, expires_at, image_url, zone, is_active, created_at')
        .eq('is_active', true)
        .eq('is_flash_drop', false)
        .order('created_at', { ascending: false })
        .range(from, to);

      const prodRows = (moreProds || []) as SupabaseProductRow[];
      setProductsPage(nextPage);
      setHasMoreProducts(prodRows.length >= SUPABASE_PAGE_SIZE);

      if (prodRows.length > 0) {
        const sellerIds = Array.from(new Set(prodRows.map((p) => p.seller_id)));
        const { data: sellersData } = await supabase
          .from('public_profiles')
          .select('id, full_name, avatar_url, avatar_public_id')
          .in('id', sellerIds)
          .range(0, SUPABASE_PAGE_SIZE - 1);
        const sellerMap = new Map(
          ((sellersData || []) as PublicProfileRow[]).map((p) => [p.id, p])
        );
        const mappedMore = filterByRegisteredCreator(
          prodRows,
          (p) => p.seller_id,
          sellerMap
        ).map((p) => mapSupabaseProductToListing(p, sellerMap.get(p.seller_id)));
        setListings((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueNew = mappedMore.filter((item) => !existingIds.has(item.id));
          return sortListingsPromotedFirst([...prev, ...uniqueNew]);
        });
      }
    } finally {
      setIsLoadingMoreProducts(false);
    }
  }, [hasMoreProducts, isLoadingMoreProducts, productsPage]);

  const handleLoadMoreVideos = useCallback(async () => {
    if (isLoadingMoreVideos || !hasMoreVideos) return;
    setIsLoadingMoreVideos(true);
    try {
      const nextPage = videosPage + 1;
      const { from, to } = buildPaginationRange(nextPage, SUPABASE_PAGE_SIZE);
      const { data: moreVids } = await supabase
        .from('videos')
        .select('id, uploader_id, title, caption, video_url, thumbnail_url, like_count, share_count, created_at')
        .order('created_at', { ascending: false })
        .range(from, to);

      const vidRows = (moreVids || []) as SupabaseVideoRow[];
      setVideosPage(nextPage);
      setHasMoreVideos(vidRows.length >= SUPABASE_PAGE_SIZE);

      if (vidRows.length > 0) {
        const videoIds = vidRows.map((v) => v.id);
        const [{ data: moreComments }, { data: sessionData }] = await Promise.all([
          supabase
            .from('video_comments')
            .select('id, video_id, user_id, content, created_at')
            .in('video_id', videoIds)
            .order('created_at', { ascending: false })
            .range(0, SUPABASE_PAGE_SIZE * 3 - 1),
          supabase.auth.getSession(),
        ]);

        const commentRows = (moreComments || []) as SupabaseVideoCommentRow[];
        const uploaderAndCommenterIds = Array.from(
          new Set([
            ...vidRows.map((v) => v.uploader_id),
            ...commentRows.map((c) => c.user_id),
          ].filter(Boolean))
        );

        const profileMap = new Map<string, PublicProfileRow>();
        if (uploaderAndCommenterIds.length > 0) {
          const { data: profData } = await supabase
            .from('public_profiles')
            .select('id, full_name, avatar_url, avatar_public_id')
            .in('id', uploaderAndCommenterIds.slice(0, 100));
          ((profData || []) as PublicProfileRow[]).forEach((p) => {
            profileMap.set(p.id, p);
          });
        }

        let likedIds = new Set<string>();
        const uid = sessionData.session?.user?.id;
        if (uid) {
          const { data: likesData } = await supabase
            .from('video_likes')
            .select('video_id')
            .eq('user_id', uid)
            .in('video_id', videoIds);
          likedIds = new Set(
            ((likesData || []) as Array<{ video_id: string }>).map((l) => l.video_id)
          );
        }

        const commentsByVideo = new Map<string, VideoComment[]>();
        filterByRegisteredCreator(commentRows, (c) => c.user_id, profileMap).forEach((c) => {
          const mapped = mapSupabaseCommentRow(c, profileMap.get(c.user_id));
          const list = commentsByVideo.get(c.video_id) || [];
          list.push(mapped);
          commentsByVideo.set(c.video_id, list);
        });

        const mappedMore = filterByRegisteredCreator(
          vidRows,
          (v) => v.uploader_id,
          profileMap
        ).map((v) =>
          mapSupabaseVideoToCampusVideo(
            v,
            profileMap.get(v.uploader_id),
            likedIds,
            commentsByVideo.get(v.id) || []
          )
        );

        setVideos((prev) => {
          const existingIds = new Set(prev.map((item) => item.id));
          const uniqueNew = mappedMore.filter((item) => !existingIds.has(item.id));
          return [...prev, ...uniqueNew];
        });
      }
    } finally {
      setIsLoadingMoreVideos(false);
    }
  }, [hasMoreVideos, isLoadingMoreVideos, videosPage]);

  useEffect(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute) return;

    void loadCampusFeeds();
    void loadPortalNews(false);
    void loadGozypolyNews();
  }, [isSuperAdminRoute, isSchoolAdminRoute, loadPortalNews, loadGozypolyNews, loadCampusFeeds]);

  // Keep Gozypoly School Admin news live when viewing the News section
  useEffect(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute || activeTab !== 'news') return;

    void loadGozypolyNews();
    const schoolNewsChannel = supabase
      .channel('gpc-school-news-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'school_news' },
        () => {
          void loadGozypolyNews();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(schoolNewsChannel);
    };
  }, [activeTab, isSuperAdminRoute, isSchoolAdminRoute, loadGozypolyNews]);

  // Keep buyer & seller orders synchronized live when viewing Orders
  useEffect(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute || activeTab !== 'orders') return;

    void loadCampusFeeds();
    const intervalId = window.setInterval(() => {
      void loadCampusFeeds();
    }, 12000);

    const ordersChannel = supabase
      .channel('gpc-orders-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          void loadCampusFeeds();
        }
      )
      .subscribe();

    return () => {
      window.clearInterval(intervalId);
      void supabase.removeChannel(ordersChannel);
    };
  }, [activeTab, isSuperAdminRoute, isSchoolAdminRoute, loadCampusFeeds]);

  // Sync Supabase Auth + Firebase Google Auth + Backend Session state
  useEffect(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute) return;

    let mounted = true;
    const sessionCheckPromise = fetch('/api/auth/session', {
      credentials: 'include',
    })
      .then((res) => res.json().catch(() => null))
      .then((data: { authenticated?: boolean; user?: BackendAuthUserPayload | null } | null) => {
        if (!mounted) return false;
        if (data?.authenticated && data?.user?.email) {
          hasBackendSessionRef.current = true;
          const verifiedUser = data.user;
          setSentryUserId(verifiedUser.uid || String(verifiedUser.id));
          setProfile((prev) => {
            const nextProfile = buildStudentProfileFromBackendAuth(prev, verifiedUser);
            try {
              window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
            } catch {
              // ignore storage errors
            }
            return nextProfile;
          });
          setPendingEmail(verifiedUser.email.toLowerCase());
          return true;
        }
        return false;
      })
      .catch(() => false);

    supabase.auth.getSession().then(({ data }) => {
      if (mounted && data.session?.user) {
        void syncAuthenticatedUser(data.session.user);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        setSentryUserId(session.user.id);
        void syncAuthenticatedUser(session.user);
        void loadCampusFeeds();
      } else if (event === 'SIGNED_OUT') {
        hasBackendSessionRef.current = false;
        backendAccessTokenRef.current = null;
        setSentryUserId(null);
        setProfile({ ...CURRENT_STUDENT_PROFILE, hasCustomAvatar: false });
        setPendingEmail('');
        setOrders([]);
        setNotifications([]);
        void loadCampusFeeds();
      }
    });

    const unsubscribeFirebase = subscribeToGoogleAuth((firebaseUser) => {
      if (!mounted) return;
      if (!firebaseUser?.email) {
        void Promise.all([supabase.auth.getSession(), sessionCheckPromise]).then(
          ([{ data }, hasBackendCookieSession]) => {
            if (
              !mounted ||
              data.session?.user ||
              hasBackendCookieSession ||
              hasBackendSessionRef.current ||
              backendAccessTokenRef.current
            ) {
              return;
            }
            try {
              window.localStorage.removeItem(PROFILE_STORAGE_KEY);
            } catch {
              // ignore storage errors
            }
            setProfile((prev) =>
              prev.isGoogleSignedIn ? { ...CURRENT_STUDENT_PROFILE, hasCustomAvatar: false } : prev
            );
            setPendingEmail('');
          }
        );
        return;
      }

      supabase.auth.getSession().then(async ({ data }) => {
        if (!mounted) return;
        if (!data.session?.user) {
          try {
            const idToken = await firebaseUser.getIdToken();
            const bridged = await bridgeGoogleTokenToSupabaseSession(idToken);
            if (bridged.bridged && bridged.user) {
              await syncAuthenticatedUser(bridged.user);
              void loadCampusFeeds();
            }
          } catch {
            // Non-blocking session bridge on reload
          }
        }
      });
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
      unsubscribeFirebase();
    };
  }, [isSuperAdminRoute, isSchoolAdminRoute, syncAuthenticatedUser, loadCampusFeeds]);

  const handleGoogleSignedIn = async (googleUser: GoogleSignedInUserPayload) => {
    const emailLower = googleUser.email.toLowerCase();
    const { data: sessionData } = await supabase.auth.getSession();
    const sbUser = sessionData.session?.user;

    let dbProfile: {
      id: string;
      full_name: string | null;
      avatar_url: string | null;
      role: string | null;
      is_banned: boolean | null;
      wallet_balance: number | null;
    } | null = null;

    if (sbUser?.id) {
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, avatar_url, role, is_banned, wallet_balance')
        .eq('id', sbUser.id)
        .maybeSingle();
      dbProfile = data;
    }

    const meta = sbUser?.user_metadata || {};
    let nextProfileState: StudentProfile | null = null;
    setProfile((prev) => {
      const isSameEmail = prev.email?.toLowerCase() === emailLower;
      const resolvedAvatar =
        (meta.hasCustomAvatar && meta.avatar_url) ||
        dbProfile?.avatar_url ||
        meta.avatar_url ||
        (isSameEmail && prev.hasCustomAvatar && prev.avatarUrl) ||
        googleUser.photoURL ||
        prev.avatarUrl;
      const resolvedName =
        dbProfile?.full_name ||
        meta.full_name ||
        meta.name ||
        (isSameEmail && prev.name && prev.name !== 'Guest Student' && prev.name !== 'Guest Member'
          ? prev.name
          : googleUser.displayName || emailLower.split('@')[0]);

      const nextProfile: StudentProfile = {
        ...prev,
        id: sbUser?.id || (prev.id && isUuid(prev.id) ? prev.id : googleUser.uid),
        email: emailLower,
        name: resolvedName,
        avatarUrl: resolvedAvatar,
        hasCustomAvatar: Boolean(
          dbProfile?.avatar_url || meta.hasCustomAvatar || (isSameEmail && prev.hasCustomAvatar)
        ),
        role: (dbProfile?.role as StudentProfile['role']) || 'student',
        isBanned: Boolean(dbProfile?.is_banned),
        walletBalance: Number(dbProfile?.wallet_balance ?? prev.walletBalance ?? 0),
        gender: (meta.gender as StudentProfile['gender']) || prev.gender,
        level: (meta.level as StudentProfile['level']) || prev.level,
        matricNumber: (meta.matricNumber as string) || prev.matricNumber,
        department: (meta.department as string) || prev.department,
        hostelZone: (meta.hostelZone as StudentProfile['hostelZone']) || prev.hostelZone,
        roomNumber: (meta.roomNumber as string) || prev.roomNumber,
        phone: (meta.phone as string) || prev.phone,
        availability: (meta.availability as AvailabilityStatus) || prev.availability,
        isGoogleSignedIn: true,
        registrationCompleted: Boolean(
          meta.registrationCompleted ?? (isSameEmail ? prev.registrationCompleted : false)
        ),
      };
      nextProfileState = nextProfile;
      try {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
      } catch {
        // ignore storage errors
      }
      return nextProfile;
    });

    setPendingEmail(emailLower);

    if (nextProfileState) {
      const builtProfile = nextProfileState as StudentProfile;
      if (builtProfile.avatarUrl) {
        setSellerAvatarOverrides((ovPrev) => {
          const updatedOv = registerAvatarOverride(
            ovPrev,
            {
              userId: builtProfile.id,
              email: builtProfile.email,
              name: builtProfile.name,
            },
            builtProfile.avatarUrl
          );
          try {
            window.localStorage.setItem(AVATAR_OVERRIDES_STORAGE_KEY, JSON.stringify(updatedOv));
          } catch {
            // ignore
          }
          return updatedOv;
        });
      }
      void loadCampusFeeds();
      if (!builtProfile.registrationCompleted) {
        addNotification(
          'Complete Your Member Profile',
          `Signed in as ${emailLower}. Add your Gender, Church Group, and Member ID.`,
          'registration'
        );
        setIsRegistrationModalOpen(true);
      } else {
        showToast(`✅ Welcome back, ${builtProfile.name}!`);
      }
    }
  };

  const handleBackendAuthenticated = async (payload: BackendAuthSuccessPayload) => {
    backendAccessTokenRef.current = payload.accessToken || null;
    hasBackendSessionRef.current = true;
    setSentryUserId(payload.user.uid || String(payload.user.id));

    let builtProfile: StudentProfile | null = null;
    setProfile((prev) => {
      const nextProfile = buildStudentProfileFromBackendAuth(prev, payload.user);
      builtProfile = nextProfile;
      try {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
      } catch {
        // ignore storage errors
      }
      return nextProfile;
    });

    const emailLower = (payload.user.email || '').trim().toLowerCase();
    if (emailLower) {
      setPendingEmail(emailLower);
    }

    const displayName =
      (builtProfile as StudentProfile | null)?.name || payload.user.fullName || 'Member';
    if (payload.isNewRegistration) {
      addNotification(
        'Welcome to Spring Market',
        `Account created for ${displayName} (${emailLower}). Complete your Member Group & ID anytime.`,
        'registration'
      );
      showToast(`✅ Account created! Welcome, ${displayName}!`);
    } else {
      showToast(`✅ Welcome back, ${displayName}!`);
    }
  };

  // Open unified Sign-In Modal (Firebase Google Popup + Email/Password)
  const handleChooseRealGmail = () => {
    setAuthModalReason('Sign in with Google or your Wordspring email to unlock Spring Market Wallet, orders, and posting.');
    setIsAuthModalOpen(true);
  };

  const handleSignOutGoogle = async () => {
    const token = backendAccessTokenRef.current;
    hasBackendSessionRef.current = false;
    backendAccessTokenRef.current = null;
    try {
      await Promise.allSettled([
        signOutGoogle(),
        signOutSupabase(),
        fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-Requested-With': 'XMLHttpRequest',
          },
        }),
      ]);
    } catch {
      // Ignore sign-out errors
    }
    try {
      window.localStorage.removeItem(PROFILE_STORAGE_KEY);
      window.localStorage.removeItem(ORDERS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setSentryUserId(null);
    setProfile({ ...CURRENT_STUDENT_PROFILE, hasCustomAvatar: false });
    setPendingEmail('');
    setOrders([]);
    setNotifications([]);
    if (activeTab === 'profile') {
      navigateTo({ activeTab: 'feed' }, { replace: true });
    }
    showToast('Signed out.');
  };

  const handleDeleteAccount = async () => {
    const sbToken = await getSupabaseAccessToken().catch(() => null);
    const fbToken = sbToken ? null : await getFirebaseIdToken().catch(() => null);
    const authToken = sbToken || fbToken || backendAccessTokenRef.current;

    if (!authToken) {
      throw new Error('Please sign in again before deleting your account.');
    }

    const res = await fetch('/api/account', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
      credentials: 'include',
    });

    const data = (await res.json().catch(() => null)) as
      | { success?: boolean; error?: string }
      | null;

    if (!res.ok || !data?.success) {
      throw new Error(data?.error || 'Could not delete account right now.');
    }

    try {
      await firebaseAuth.currentUser?.delete().catch(() => null);
    } catch {
      // Backend already deleted/locked account
    }

    await Promise.allSettled([signOutGoogle(), signOutSupabase()]);

    try {
      window.localStorage.removeItem(PROFILE_STORAGE_KEY);
      window.localStorage.removeItem(ORDERS_STORAGE_KEY);
      clearOfflineFeedCaches();
    } catch {
      // Ignore storage cleanup errors
    }

    setSentryUserId(null);
    setProfile({ ...CURRENT_STUDENT_PROFILE, hasCustomAvatar: false });
    setPendingEmail('');
    setOrders([]);
    setNotifications([]);
    setCartItems([]);
    void loadCampusFeeds();
    navigateTo({ activeTab: 'feed', profileSubPage: 'listings' }, { replace: true });
    showToast('Account permanently deleted.');
  };

  const handleClearOfflineCache = async () => {
    const cleared = clearOfflineFeedCaches();
    await Promise.allSettled([loadCampusFeeds(), loadPortalNews(true)]);
    showToast('Offline cache cleared & feeds refreshed.');
    return cleared;
  };

  // Shared Guest Mode guard -> opens Member Sign-In Modal cleanly
  const requireVerifiedGoogleSession = () => {
    if (!profile.isGoogleSignedIn) {
      setAuthModalReason('Sign in with your Wordspring account to order items, book services, post, or interact.');
      setIsAuthModalOpen(true);
      return false;
    }
    return true;
  };

  // Update profile avatar from phone photo picker and sync across Supabase + products, flash drops, videos, comments, and storefront
  const handleUpdateAvatar = async (newAvatarUrl: string, publicId?: string) => {
    if (!requireVerifiedGoogleSession() || !newAvatarUrl.trim()) {
      return;
    }

    const token = await getSupabaseAccessToken();
    if (token) {
      try {
        await fetch('/api/supabase/profile/avatar', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ avatarUrl: newAvatarUrl, publicId }),
        });
      } catch {
        // Continue with client Supabase auth metadata update
      }
      void supabase.auth.updateUser({
        data: { avatar_url: newAvatarUrl, hasCustomAvatar: true },
      });
    }

    if (profile.id && isUuid(profile.id) && isTrustedMediaHttpsUrl(newAvatarUrl)) {
      const { error } = await supabase
        .from('profiles')
        .update({
          avatar_url: newAvatarUrl,
          avatar_public_id: publicId || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', profile.id);
      if (error) {
        showToast(error.message || 'Could not save profile photo.');
        return;
      }
    }

    const identity = {
      userId: profile.id,
      email: profile.email,
      name: profile.name,
    };

    setProfile((prev) => {
      const updated: StudentProfile = {
        ...prev,
        avatarUrl: newAvatarUrl,
        hasCustomAvatar: true,
      };
      try {
        window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });

    setSellerAvatarOverrides((prev) => {
      const next = registerAvatarOverride(prev, identity, newAvatarUrl);
      try {
        window.localStorage.setItem(AVATAR_OVERRIDES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });

    setListings((prev) =>
      prev.map((item) =>
        matchesSellerIdentity(
          { userId: item.sellerId, email: item.sellerEmail, name: item.sellerName },
          identity
        )
          ? { ...item, sellerAvatarUrl: newAvatarUrl }
          : item
      )
    );

    setFlashDrops((prev) =>
      prev.map((drop) =>
        matchesSellerIdentity(
          { userId: drop.sellerId, email: drop.sellerEmail, name: drop.sellerName },
          identity
        )
          ? { ...drop, sellerAvatarUrl: newAvatarUrl }
          : drop
      )
    );

    setVideos((prev) =>
      prev.map((video) => {
        const uploaderMatches = matchesSellerIdentity(
          { userId: video.uploaderId, name: video.studentName },
          identity
        );
        const updatedComments = video.comments.map((c) =>
          matchesSellerIdentity({ userId: c.userId, name: c.authorName }, identity)
            ? { ...c, authorAvatarUrl: newAvatarUrl }
            : c
        );
        return uploaderMatches || updatedComments.some((c, i) => c !== video.comments[i])
          ? {
              ...video,
              studentAvatarUrl: uploaderMatches ? newAvatarUrl : video.studentAvatarUrl,
              comments: updatedComments,
            }
          : video;
      })
    );

    setSelectedSeller((prev) =>
      prev &&
      matchesSellerIdentity(
        { email: prev.sellerEmail, name: prev.name },
        identity
      )
        ? { ...prev, avatarUrl: newAvatarUrl }
        : prev
    );

    showToast('📸 Profile photo saved to Supabase & synced everywhere!');
  };

  // Save completed registration details
  const handleCompleteRegistration = async (updatedProfile: StudentProfile) => {
    setProfile(updatedProfile);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(updatedProfile));
    } catch {
      // Ignore storage quota errors
    }
    setIsRegistrationModalOpen(false);

    if (profile.id && isUuid(profile.id)) {
      try {
        await Promise.all([
          supabase
            .from('profiles')
            .update({
              full_name: updatedProfile.name,
              updated_at: new Date().toISOString(),
            })
            .eq('id', profile.id),
          supabase.auth.updateUser({
            data: {
              full_name: updatedProfile.name,
              gender: updatedProfile.gender,
              level: updatedProfile.level,
              matricNumber: updatedProfile.matricNumber,
              department: updatedProfile.department,
              hostelZone: updatedProfile.hostelZone,
              roomNumber: updatedProfile.roomNumber,
              phone: updatedProfile.phone,
              availability: updatedProfile.availability,
              registrationCompleted: true,
            },
          }),
        ]);
      } catch {
        // Non-blocking profile sync
      }
    }

    try {
      const authToken =
        (await getSupabaseAccessToken()) ||
        (await getFirebaseIdToken()) ||
        backendAccessTokenRef.current;
      if (authToken) {
        await fetch('/api/auth/complete-registration', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            email: updatedProfile.email,
            name: updatedProfile.name,
            gender: updatedProfile.gender,
            level: updatedProfile.level,
            registrationNumber: updatedProfile.matricNumber,
            department: updatedProfile.department,
            hostelZone: updatedProfile.hostelZone,
            roomNumber: updatedProfile.roomNumber,
          }),
        });
      }
    } catch {
      // Non-blocking email welcome notification
    }

    const memberGroup = getLevelDisplayLabel(updatedProfile.level);
    addNotification(
      'Member Registration Complete',
      `Welcome ${updatedProfile.name} (${updatedProfile.gender} • ${memberGroup})! Your Wordspring profile is verified.`,
      'registration'
    );
    showToast(
      `✅ Welcome ${updatedProfile.name} (${updatedProfile.gender} • ${memberGroup})! Profile complete.`
    );
  };

  // Add new product/service listing
  const handleAddListing = (newListing: Listing) => {
    setListings((prev) => {
      const next = [newListing, ...prev];
      saveMarketListingsCache(next);
      return next;
    });
    const kind = newListing.listingType === 'skill' ? 'Service' : 'Product';
    addNotification(
      `New ${kind} Published`,
      `"${newListing.title}" is now live in ${newListing.category} for ₦${newListing.price.toLocaleString()}.`,
      'listing'
    );
    showToast(`🎉 ${kind} "${newListing.title}" published to Spring Market!`);
  };

  // Add new community video
  const handleAddVideo = (newVideo: CampusVideo) => {
    setVideos((prev) => [newVideo, ...prev]);
    addNotification(
      'Wordspring Video Shared',
      `"${newVideo.title}" is now live in Wordspring Videos.`,
      'video'
    );
    showToast(`📹 Video "${newVideo.title}" shared to the Wordspring video feed!`);
  };

  // Add new Flash Drop
  const handleAddFlashDrop = (newDrop: FlashDrop) => {
    setFlashDrops((prev) => [newDrop, ...prev]);
    setActiveTab('feed');
    addNotification(
      '🔥 New Flash Drop Live',
      `"${newDrop.title}" at ₦${newDrop.price.toLocaleString()} (${newDrop.minutesLeft} mins left).`,
      'flash_drop'
    );
    showToast(`🔥 Flash Drop "${newDrop.title}" is now live in the Spring Market banner!`);
  };

  // Like / Unlike video toggle (requires Google sign-in; blocks Guest Mode)
  const handleToggleLikeVideo = async (videoId: string) => {
    if (!requireVerifiedGoogleSession()) {
      return;
    }

    const currentlyLiked = videos.find((v) => v.id === videoId)?.isLiked ?? false;
    const nextLiked = !currentlyLiked;

    setVideos((prev) =>
      prev.map((v) =>
        v.id === videoId
          ? {
              ...v,
              isLiked: nextLiked,
              likes: nextLiked ? v.likes + 1 : Math.max(0, v.likes - 1),
            }
          : v
      )
    );

    if (selectedVideo && selectedVideo.id === videoId) {
      setSelectedVideo((prev) =>
        prev
          ? {
              ...prev,
              isLiked: nextLiked,
              likes: nextLiked ? prev.likes + 1 : Math.max(0, prev.likes - 1),
            }
          : null
      );
    }

    if (isUuid(videoId) && profile.id) {
      const { error: likeError } = nextLiked
        ? await supabase
            .from('video_likes')
            .upsert({ user_id: profile.id, video_id: videoId }, { onConflict: 'user_id,video_id' })
        : await supabase
            .from('video_likes')
            .delete()
            .eq('user_id', profile.id)
            .eq('video_id', videoId);

      if (likeError) {
        // Roll back optimistic state on database failure
        setVideos((prev) =>
          prev.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  isLiked: currentlyLiked,
                  likes: currentlyLiked ? v.likes + 1 : Math.max(0, v.likes - 1),
                }
              : v
          )
        );
        if (selectedVideo && selectedVideo.id === videoId) {
          setSelectedVideo((prev) =>
            prev
              ? {
                  ...prev,
                  isLiked: currentlyLiked,
                  likes: currentlyLiked ? prev.likes + 1 : Math.max(0, prev.likes - 1),
                }
              : null
          );
        }
        showToast(likeError.message || 'Could not update video like.');
      }
    }
  };

  // Add comment to a campus video (requires Google sign-in; blocks Guest Mode)
  const handleAddVideoComment = async (videoId: string, text: string) => {
    if (!requireVerifiedGoogleSession()) {
      return;
    }

    const newComment: VideoComment = {
      id: 'c-' + Date.now(),
      userId: profile.id,
      authorName: profile.name,
      authorDepartment: `${profile.department} ${profile.level}`,
      authorAvatarUrl: profile.avatarUrl,
      text,
      timestamp: 'Just now',
    };

    if (isUuid(videoId) && profile.id && isUuid(profile.id)) {
      const { data: inserted, error } = await supabase
        .from('video_comments')
        .insert({
          video_id: videoId,
          user_id: profile.id,
          content: text,
        })
        .select('id, created_at')
        .single();
      if (error) {
        showToast(error.message || 'Could not post comment.');
        return;
      }
      if (inserted?.id) {
        newComment.id = inserted.id;
      }
    }

    setVideos((prev) =>
      prev.map((v) =>
        v.id === videoId ? { ...v, comments: [newComment, ...v.comments] } : v
      )
    );

    if (selectedVideo && selectedVideo.id === videoId) {
      setSelectedVideo((prev) =>
        prev ? { ...prev, comments: [newComment, ...prev.comments] } : null
      );
    }

    showToast('💬 Comment added to Wordspring video!');
  };

  // Atomic video share increment via Supabase RPC
  const handleShareVideo = async (videoId: string) => {
    if (!isUuid(videoId) || !profile.isGoogleSignedIn) {
      return;
    }
    const { data: newCount, error } = await supabase.rpc('increment_video_share', {
      p_video_id: videoId,
    });
    if (!error && typeof newCount === 'number') {
      setVideos((prev) =>
        prev.map((v) => (v.id === videoId ? { ...v, shareCount: newCount } : v))
      );
      if (selectedVideo && selectedVideo.id === videoId) {
        setSelectedVideo((prev) => (prev ? { ...prev, shareCount: newCount } : null));
      }
    }
  };

  // Open website checkout modal for a listing
  const handleStartListingOrder = (listing: Listing, initialQuantity = 1) => {
    setSelectedListing(null);
    if (!profile.isGoogleSignedIn) {
      showToast('📩 Sign in with your Google Account to place an order.');
      void handleChooseRealGmail();
      return;
    }
    if (!profile.registrationCompleted) {
      setPendingEmail(profile.email);
      setIsRegistrationModalOpen(true);
      showToast('⚠️ Please complete your Wordspring member profile before placing an order.');
      return;
    }
    setCheckoutTarget({ kind: 'listing', listing, quantity: initialQuantity });
  };

  // Start real-time in-app chat for service listings (opens Sign-In modal in Guest Mode)
  const handleStartSkillChat = (listing: Listing) => {
    if (!profile.isGoogleSignedIn) {
      setAuthModalReason(
        'Sign in with Google or your Wordspring account to chat and book this service.'
      );
      setIsAuthModalOpen(true);
      return;
    }
    setChatListing(listing);
  };

  // Market Basket cart actions (products only — services open in-app chat instead)
  const handleAddToCart = (listing: Listing) => {
    if (!canAddListingToCart(listing)) {
      handleStartSkillChat(listing);
      return;
    }
    setCartItems((prev) => addItemToCart(prev, listing, 1));
    showToast(`🛒 Added "${listing.title}" to your Market Basket!`);
  };

  const handleUpdateCartQuantity = (listingId: string, nextQuantity: number) => {
    setCartItems((prev) => updateCartItemQuantity(prev, listingId, nextQuantity));
  };

  const handleRemoveCartItem = (listingId: string) => {
    setCartItems((prev) => removeItemFromCart(prev, listingId));
  };

  const handleClearCart = () => {
    setCartItems([]);
    showToast('🧹 Market Basket cleared.');
  };

  const handleCheckoutCartItem = (listing: Listing, quantity: number) => {
    setIsCartDrawerOpen(false);
    handleStartListingOrder(listing, quantity);
  };

  // Open website checkout modal for a Flash Drop
  const handleStartFlashDropOrder = (drop: FlashDrop) => {
    if (!profile.isGoogleSignedIn) {
      showToast('📩 Sign in with your Google Account to claim a Flash Drop.');
      void handleChooseRealGmail();
      return;
    }
    if (!profile.registrationCompleted) {
      setPendingEmail(profile.email);
      setIsRegistrationModalOpen(true);
      showToast('⚠️ Please complete your Wordspring member profile before claiming a Flash Drop.');
      return;
    }
    setCheckoutTarget({ kind: 'flashDrop', drop });
  };

  // Verify a Squad transaction reference with the backend and update matching order
  const handleVerifyOrderPayment = useCallback(
    async (
      transactionRef: string
    ): Promise<{
      verified: boolean;
      paymentStatus: PaymentStatus;
      transactionStatus: string;
      message?: string;
    }> => {
      const cleanRef = transactionRef.trim();
      setVerifyingSquadRef(cleanRef);
      try {
        const authToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
        const res = await fetch(
          `/api/payments/squad/verify/${encodeURIComponent(cleanRef)}`,
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) {
          throw new Error(data?.error || 'Could not verify Squad payment right now.');
        }

        const verified = Boolean(data.verified);
        const paymentStatus: PaymentStatus =
          data.paymentStatus === 'Paid via Squad'
            ? 'Paid via Squad'
            : data.paymentStatus === 'Payment Failed'
            ? 'Payment Failed'
            : 'Awaiting Squad Payment';
        const transactionStatus = String(data.transactionStatus || 'Pending');

        let updatedMatchedOrder: StudentOrder | null = null;
        setOrders((prev) => {
          const result = applySquadVerificationToOrders(
            prev,
            cleanRef,
            paymentStatus,
            verified
          );
          updatedMatchedOrder = result.matchedOrder;
          return result.orders;
        });

        if (updatedMatchedOrder) {
          const matched = updatedMatchedOrder as StudentOrder;
          if (verified) {
            const token = await getSupabaseAccessToken();
            if (token && isUuid(matched.listingId)) {
              void fetch('/api/supabase/orders/record-squad', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({
                  productId: matched.listingId,
                  quantity: matched.quantity,
                  deliveryLocation: matched.deliveryLocation,
                  orderNumber: matched.orderNumber,
                  transactionRef: cleanRef,
                }),
              })
                .then(() => loadCampusFeeds())
                .catch(() => {});
            }

            const notifyToken = token || (await getFirebaseIdToken());
            if (notifyToken) {
              void fetch('/api/orders/notify', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${notifyToken}`,
                },
                body: JSON.stringify({ order: matched }),
              }).catch(() => {});
            }
            addNotification(
              `Squad Payment Verified #${matched.orderNumber}`,
              `₦${(matched.price * matched.quantity).toLocaleString('en-NG')} verified via Squad (${cleanRef}) and sent to ${matched.sellerName}.`,
              'order'
            );
            showToast(`✅ Squad payment verified for Order #${matched.orderNumber}!`);
          } else {
            showToast(`⏳ Squad status for #${matched.orderNumber}: ${transactionStatus}`);
          }
        }

        return {
          verified,
          paymentStatus,
          transactionStatus,
          message: verified
            ? `Squad confirmed payment (${cleanRef}).`
            : `Squad status is "${transactionStatus}". Complete payment on Squad first, then verify again.`,
        };
      } finally {
        setVerifyingSquadRef(null);
      }
    },
    []
  );

  // Handle Squad redirect return (?squad_ref=...) for both Orders and Wallet Top-Up
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('squad_ref') || params.get('reference');
    if (ref && ref.trim()) {
      const cleanRef = ref.trim();
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, document.title, cleanUrl);
      const isOrderRef = orders.some((o) => o.paymentReference === cleanRef);
      if (isOrderRef) {
        setActiveTab('orders');
        void handleVerifyOrderPayment(cleanRef).catch(() => {
          showToast('Returned from Squad — check your order status below.');
        });
      } else {
        setActiveTab('profile');
        setProfileSubPage('wallet');
        showToast('Returned from Squad — refreshing your Spring Market Wallet balance...');
      }
    }
  }, [handleVerifyOrderPayment, orders]);

  // Checkout via Live Squad Payment Gateway OR Spring Market Wallet Escrow
  const handleConfirmWebsiteOrder = async ({
    target,
    quantity,
    deliveryLocation,
    orderNote,
    bookingDate,
    timeSlot,
    idempotencyKey,
    paymentMethod,
  }: {
    target: CheckoutTarget;
    quantity: number;
    deliveryLocation: string;
    orderNote: string;
    bookingDate?: string;
    timeSlot?: string;
    idempotencyKey?: string;
    paymentMethod: CheckoutPaymentMethod;
  }): Promise<EscrowCheckoutConfirmation> => {
    const isFlashDrop = target.kind === 'flashDrop';
    const isSkill = !isFlashDrop && target.listing.listingType === 'skill';
    const itemTitle = isFlashDrop ? target.drop.title : target.listing.title;
    const itemId = isFlashDrop ? target.drop.id : target.listing.id;
    const itemPrice = isFlashDrop ? target.drop.price : target.listing.price;
    const itemCategory = isFlashDrop ? 'Food & Snacks' : target.listing.category;
    const sellerName = isFlashDrop ? target.drop.sellerName : target.listing.sellerName;
    const sellerEmail = isFlashDrop ? target.drop.sellerEmail : target.listing.sellerEmail;
    const sellerPhone = isFlashDrop ? target.drop.whatsappNumber : target.listing.whatsappNumber;
    const sellerId = isFlashDrop ? target.drop.sellerId : target.listing.sellerId;
    const imageUrl = isFlashDrop ? target.drop.imageUrl : target.listing.imageUrl;
    const totalNaira = itemPrice * quantity;
    const requestKey = idempotencyKey || createIdempotencyKey();

    if (paymentMethod === 'wallet' && isUuid(itemId)) {
      if (isSkill) {
        const { data: booking, error } = await supabase.rpc('book_skill_slot', {
          p_skill_id: itemId,
          p_booking_date: bookingDate || new Date().toISOString().slice(0, 10),
          p_time_slot: timeSlot || '11:00 AM - 01:00 PM',
          p_idempotency_key: requestKey,
        });
        if (error) {
          throw new Error(formatFriendlyRpcError(error.message, 'Could not book service slot.'));
        }

        const bookingOrderNumber = `SKB-${String(booking?.id || '').slice(0, 8).toUpperCase() || Date.now()}`;
        const localSkillOrder: StudentOrder = {
          id: booking?.id || `skb-${Date.now()}`,
          buyerId: profile.id,
          sellerId,
          orderNumber: bookingOrderNumber,
          listingId: itemId,
          listingTitle: itemTitle,
          listingType: 'skill',
          category: itemCategory,
          price: itemPrice,
          quantity: 1,
          buyerName: profile.name,
          buyerEmail: profile.email,
          buyerDepartment: `${profile.department} ${profile.level}`,
          buyerGender: profile.gender,
          buyerRegistrationNumber: profile.matricNumber,
          buyerPhone: profile.phone,
          sellerName,
          sellerEmail,
          sellerPhone,
          deliveryLocation,
          orderNote: `Booked: ${bookingDate} (${timeSlot})${orderNote ? ` • ${orderNote}` : ''}`,
          status: 'Order Placed',
          statusNote: `Service slot booked (${bookingDate} • ${timeSlot}). Funds held in Spring Market Escrow.`,
          paymentStatus: 'Paid via Squad',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          imageUrl,
        };
        setOrders((prev) => [localSkillOrder, ...prev]);
        setCartItems((prev) => removeItemFromCart(prev, itemId));
        setProfile((prev) => ({
          ...prev,
          walletBalance: Math.max(0, Number(prev.walletBalance || 0) - itemPrice),
        }));
        showToast(`✅ Service slot booked (#${bookingOrderNumber})! Funds protected in Escrow.`);
        return {
          orderId: localSkillOrder.id,
          orderNumber: bookingOrderNumber,
          totalAmountNaira: itemPrice,
          deliveryLocation,
          isSkill: true,
          bookingDate,
          timeSlot,
          paymentMethod: 'wallet',
          paymentStatus: 'Paid via Squad',
        };
      }

      const { data: createdOrder, error } = await supabase.rpc('checkout_satchel_item', {
        p_product_id: itemId,
        p_quantity: quantity,
        p_delivery_location: deliveryLocation,
        p_idempotency_key: requestKey,
      });
      if (error || !createdOrder) {
        throw new Error(formatFriendlyRpcError(error?.message, 'Escrow checkout failed.'));
      }

      setCartItems((prev) => removeItemFromCart(prev, itemId));
      setProfile((prev) => ({
        ...prev,
        walletBalance: Math.max(0, Number(prev.walletBalance || 0) - Number(createdOrder.total_amount || totalNaira)),
      }));
      await loadCampusFeeds();
      showToast(`🛡️ Order #${createdOrder.order_number} confirmed! Funds locked in Escrow.`);
      return {
        orderId: createdOrder.id,
        orderNumber: createdOrder.order_number,
        totalAmountNaira: Number(createdOrder.total_amount || totalNaira),
        deliveryLocation,
        isSkill: false,
        paymentMethod: 'wallet',
        paymentStatus: 'Paid via Squad',
      };
    }

    // Real Squad Checkout Initiation via Server-Side Proxy (/api/payments/squad/initiate)
    const orderNumber = 'GPC-' + Math.floor(1000 + Math.random() * 9000);
    const initiateToken = (await getSupabaseAccessToken()) || (await getFirebaseIdToken());
    const squadRes = await fetch('/api/payments/squad/initiate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(initiateToken ? { Authorization: `Bearer ${initiateToken}` } : {}),
      },
      body: JSON.stringify({
        email: profile.email,
        amountNaira: totalNaira,
        orderNumber,
        listingId: itemId,
        quantity,
        listingTitle: itemTitle,
        listingType: isSkill ? 'skill' : 'product',
        buyerName: profile.name,
        sellerName,
        deliveryLocation,
        callbackUrl: window.location.origin,
      }),
    });

    const squadData = await squadRes.json().catch(() => null);
    if (!squadRes.ok || !squadData?.success || !squadData?.checkoutUrl) {
      throw new Error(
        squadData?.error || 'Unable to connect to Squad payment gateway. Please try again.'
      );
    }

    const orderId = `ord_${Date.now()}`;
    const transactionRef = String(squadData.transactionRef);
    const checkoutUrl = String(squadData.checkoutUrl);

    const newOrder: StudentOrder = {
      id: orderId,
      buyerId: profile.id,
      sellerId: sellerId || 'campus_vendor',
      orderNumber,
      listingId: itemId,
      listingTitle: itemTitle,
      listingType: isSkill ? 'skill' : 'product',
      category: itemCategory,
      price: itemPrice,
      quantity,
      buyerName: profile.name,
      buyerEmail: profile.email,
      buyerDepartment: `${profile.department} ${profile.level}`,
      buyerGender: profile.gender,
      buyerRegistrationNumber: profile.matricNumber,
      buyerPhone: profile.phone,
      sellerName,
      sellerEmail,
      sellerPhone,
      deliveryLocation,
      orderNote: isSkill && bookingDate
        ? `Booked: ${bookingDate} (${timeSlot})${orderNote ? ` • ${orderNote}` : ''}`
        : orderNote || undefined,
      status: 'Order Placed',
      statusNote: `Squad checkout initialized (${transactionRef}). Complete payment on Squad and tap Verify.`,
      paymentStatus: 'Awaiting Squad Payment',
      paymentReference: transactionRef,
      checkoutUrl,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      imageUrl,
    };

    setOrders((prev) => [newOrder, ...prev]);
    setCartItems((prev) => removeItemFromCart(prev, itemId));

    addNotification(
      `Squad Checkout Ready #${orderNumber}`,
      `Complete ₦${totalNaira.toLocaleString('en-NG')} payment on Squad for "${itemTitle}".`,
      'order'
    );
    showToast(`💳 Order #${orderNumber} placed — view it in My Orders!`);

    return {
      orderId,
      orderNumber,
      totalAmountNaira: totalNaira,
      deliveryLocation,
      isSkill,
      bookingDate,
      timeSlot,
      paymentMethod: 'squad',
      paymentStatus: 'Awaiting Squad Payment',
      checkoutUrl,
      transactionRef,
    };
  };

  // Vendor updates incoming order status & sends message to buyer
  const handleUpdateOrderStatus = async (
    orderId: string,
    newStatus: OrderStatus,
    note?: string
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    const cleanNote = (note || '').trim();

    if (targetOrder?.dbOrderUuid) {
      const rpcNext = getNextVendorRpcStatus(targetOrder.dbStatus);
      if (rpcNext) {
        let resolvedDbStatus: string | null = null;
        let resolvedNote = cleanNote;

        let resolvedDeliveredAt: string | undefined;
        let resolvedAutoReleaseAt: string | undefined;

        const token = await getSupabaseAccessToken();
        let handledByServer = false;

        if (token) {
          try {
            const processRes = await fetch('/api/supabase/orders/vendor-process', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                orderId: targetOrder.dbOrderUuid,
                nextStatus: newStatus,
                note: cleanNote,
              }),
            });
            const processData: any = await processRes.json().catch(() => null);
            if (processRes.ok && processData?.success && processData?.order) {
              handledByServer = true;
              resolvedDbStatus = processData.order.status;
              resolvedNote = processData.vendorNote || cleanNote;
              resolvedDeliveredAt =
                processData.order.delivered_at || processData.deliveredAt || undefined;
              resolvedAutoReleaseAt =
                processData.order.auto_release_at || processData.autoReleaseAt || undefined;
            } else if (processRes.status !== 503 && processData?.error) {
              showToast(formatFriendlyRpcError(processData.error, 'Could not update order status.'));
              return;
            }
          } catch {
            // Fall through to Supabase RPC fallback
          }
        }

        if (!handledByServer) {
          // Fallback to 3-arg RPC (with vendor note), or legacy 2-arg RPC
          let rpcData: any = null;
          let rpcError: any = null;

          const noteRpc = await supabase.rpc('vendor_update_order_status', {
            p_order_id: targetOrder.dbOrderUuid,
            p_new_status: rpcNext.nextDbStatus,
            p_vendor_note: cleanNote || null,
          });

          if (!noteRpc.error) {
            rpcData = noteRpc.data;
          } else if (/could not find the function|in the schema cache/i.test(noteRpc.error.message || '')) {
            const legacyStep = rpcNext.nextDbStatus === 'delivered_by_vendor' ? 'shipped' : rpcNext.nextDbStatus;
            const legacyRpc = await supabase.rpc('vendor_update_order_status', {
              p_order_id: targetOrder.dbOrderUuid,
              p_new_status: legacyStep,
            });
            rpcData = legacyRpc.data;
            rpcError = legacyRpc.error;

            if (!rpcError && legacyStep === 'shipped') {
              const deliveredRes = await supabase.rpc('vendor_update_order_status', {
                p_order_id: targetOrder.dbOrderUuid,
                p_new_status: 'delivered_by_vendor',
              });
              if (!deliveredRes.error && deliveredRes.data) {
                rpcData = deliveredRes.data;
              }
            }
          } else {
            rpcError = noteRpc.error;
          }

          if (rpcError) {
            showToast(formatFriendlyRpcError(rpcError.message, 'Could not update order status.'));
            return;
          }
          resolvedDbStatus = rpcData?.status || rpcNext.nextDbStatus;
          resolvedDeliveredAt = rpcData?.delivered_at || undefined;
          resolvedAutoReleaseAt = rpcData?.auto_release_at || undefined;
        }

        const finalDbStatus = resolvedDbStatus || rpcNext.nextDbStatus;
        const mappedUiStatus = mapSupabaseOrderStatus(finalDbStatus);
        const nowIso = new Date().toISOString();
        const deliveredStamp =
          mappedUiStatus === 'Delivered'
            ? resolvedDeliveredAt || targetOrder.deliveredAt || nowIso
            : targetOrder.deliveredAt;
        const autoReleaseStamp =
          mappedUiStatus === 'Delivered'
            ? resolvedAutoReleaseAt ||
              targetOrder.autoReleaseAt ||
              computeAutoReleaseDeadlineIso(deliveredStamp || nowIso)
            : targetOrder.autoReleaseAt;

        const finalMessage =
          resolvedNote ||
          (mappedUiStatus === 'Delivered'
            ? 'Order delivered — please confirm receipt to release escrow.'
            : 'Order confirmed! Preparing your order now.');

        setOrders((prev) =>
          prev.map((order) =>
            order.id === orderId
              ? {
                  ...order,
                  dbStatus: finalDbStatus,
                  status: mappedUiStatus,
                  statusNote: finalMessage,
                  deliveredAt: deliveredStamp,
                  autoReleaseAt: autoReleaseStamp,
                  updatedAt: nowIso,
                }
              : order
          )
        );

        if (targetOrder.buyerEmail) {
          const statusToken = token || (await getFirebaseIdToken());
          if (statusToken) {
            void fetch('/api/orders/status-notify', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${statusToken}`,
              },
              body: JSON.stringify({
                order: targetOrder,
                newStatus: mappedUiStatus,
                note: finalMessage,
              }),
            }).catch(() => {});
          }
        }

        showToast(
          mappedUiStatus === 'Delivered'
            ? `✅ Order #${targetOrder.orderNumber} marked Delivered! 24h buyer inspection countdown started.`
            : `✅ Order #${targetOrder.orderNumber} confirmed & message sent to buyer!`
        );
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const nextDbStatus =
      newStatus === 'Delivered'
        ? 'delivered_by_vendor'
        : newStatus === 'Confirm and Preparing'
        ? 'preparing'
        : targetOrder?.dbStatus;
    const finalMessage =
      cleanNote ||
      (newStatus === 'Delivered'
        ? 'Order delivered — please confirm receipt to release escrow.'
        : 'Order confirmed! Preparing your order now.');

    setOrders((prev) =>
      prev.map((order) =>
        order.id === orderId
          ? {
              ...order,
              dbStatus: nextDbStatus,
              status: newStatus,
              statusNote: finalMessage,
              deliveredAt:
                newStatus === 'Delivered' ? order.deliveredAt || nowIso : order.deliveredAt,
              autoReleaseAt:
                newStatus === 'Delivered'
                  ? order.autoReleaseAt || computeAutoReleaseDeadlineIso(order.deliveredAt || nowIso)
                  : order.autoReleaseAt,
              updatedAt: nowIso,
            }
          : order
      )
    );
    showToast(
      newStatus === 'Delivered'
        ? '✅ Order marked Delivered! 24h buyer inspection countdown started.'
        : '✅ Order confirmed & message sent to buyer!'
    );
    if (targetOrder) {
      addNotification(
        `Order #${targetOrder.orderNumber} Updated`,
        `${targetOrder.listingTitle} is now "${newStatus}" — ${finalMessage}`,
        'order'
      );
    }
  };

  // Auto-release escrow to seller when 24-hour delivery countdown expires with no Report Issue
  const handleAutoReleaseOrder = useCallback(
    async (order: StudentOrder) => {
      if (autoReleasingOrderIdsRef.current.has(order.id)) return;
      if (!shouldAutoReleaseOrder(order, Date.now())) return;
      autoReleasingOrderIdsRef.current.add(order.id);

      try {
        if (order.dbOrderUuid) {
          const token = await getSupabaseAccessToken();
          if (!token) return;

          const res = await fetch('/api/supabase/orders/auto-release', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ orderId: order.dbOrderUuid }),
          });
          const data: any = await res.json().catch(() => null);
          if (res.ok && data?.success && data?.releasedCount > 0) {
            const releasedRow = Array.isArray(data.releasedOrders) ? data.releasedOrders[0] : null;
            const totalAmt = Number(order.price || 0) * Number(order.quantity || 1);
            const feeAmt = Math.round(totalAmt * 0.05 * 100) / 100;
            const sellerAmt = Math.round((totalAmt - feeAmt) * 100) / 100;
            const payoutAmt = Number(releasedRow?.seller_payout ?? sellerAmt);
            const platformFeeAmt = Number(releasedRow?.platform_fee ?? feeAmt);

            setOrders((prev) =>
              prev.map((o) =>
                o.id === order.id
                  ? {
                      ...o,
                      dbStatus: 'completed',
                      status: 'Delivered',
                      statusNote: `24h timer ended • Escrow auto-released (₦${payoutAmt.toLocaleString('en-NG')} seller, ₦${platformFeeAmt.toLocaleString('en-NG')} platform fee).`,
                      updatedAt: new Date().toISOString(),
                    }
                  : o
              )
            );
            void loadCampusFeeds();
            const { data: sessData } = await supabase.auth.getSession();
            if (sessData.session?.user) {
              void syncAuthenticatedUser(sessData.session.user);
            }
            showToast(`✅ 24h window ended — Escrow auto-released to ${order.sellerName}!`);
          }
        }
      } finally {
        autoReleasingOrderIdsRef.current.delete(order.id);
      }
    },
    [loadCampusFeeds, syncAuthenticatedUser]
  );

  useEffect(() => {
    if (isSuperAdminRoute || isSchoolAdminRoute) return;
    const sweepExpired = () => {
      const now = Date.now();
      for (const order of orders) {
        if (shouldAutoReleaseOrder(order, now)) {
          void handleAutoReleaseOrder(order);
        }
      }
    };
    sweepExpired();
    const timer = window.setInterval(sweepExpired, 30_000);
    return () => window.clearInterval(timer);
  }, [orders, isSuperAdminRoute, isSchoolAdminRoute, handleAutoReleaseOrder]);

  // Buyer confirms delivery -> triggers 95% seller payout / 5% super_admin commission RPC
  const handleConfirmDelivery = async (order: StudentOrder) => {
    setConfirmingOrderId(order.id);
    try {
      if (order.dbOrderUuid) {
        const { data: completedRow, error } = await supabase.rpc('buyer_confirm_delivery', {
          p_order_id: order.dbOrderUuid,
        });
        if (error) {
          showToast(formatFriendlyRpcError(error.message, 'Could not release escrow.'));
          return;
        }
        setOrders((prev) =>
          prev.map((o) =>
            o.id === order.id
              ? {
                  ...o,
                  dbStatus: completedRow?.status || 'completed',
                  status: 'Delivered',
                  statusNote: `Delivered & confirmed • 95% released to ${o.sellerName}, 5% platform fee.`,
                  updatedAt: new Date().toISOString(),
                }
              : o
          )
        );
        void loadCampusFeeds();
        showToast('✅ Delivery confirmed! 95% released to vendor and 5% platform fee settled.');
        return;
      }

      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                dbStatus: 'completed',
                status: 'Delivered',
                statusNote: `Delivered & confirmed • Escrow released to ${o.sellerName}.`,
                updatedAt: new Date().toISOString(),
              }
            : o
        )
      );
      showToast('✅ Delivery confirmed and escrow released!');
    } finally {
      setConfirmingOrderId(null);
    }
  };

  // Buyer files an order dispute with Cloudinary image/video evidence via flag_order_dispute RPC
  const handleSubmitDispute = async (payload: SubmitDisputePayload) => {
    const cloudinaryEvidence = payload.evidenceUrls
      .map((e) => e.url)
      .filter((u) => isTrustedMediaHttpsUrl(u));

    if (payload.dbOrderUuid) {
      const { error } = await supabase.rpc('flag_order_dispute', {
        p_order_id: payload.dbOrderUuid,
        p_reason: `${payload.reason}: ${payload.description}`,
        p_evidence_urls: cloudinaryEvidence,
      });
      if (error) {
        throw new Error(formatFriendlyRpcError(error.message, 'Could not submit order dispute.'));
      }
    }

    const createdDispute: OrderDispute = {
      id: payload.dbOrderUuid || `disp-${Date.now()}`,
      reason: payload.reason,
      description: payload.description,
      evidenceUrls: payload.evidenceUrls,
      status: 'open',
      createdAt: new Date().toISOString(),
    };

    setOrders((prev) =>
      prev.map((order) =>
        order.id === payload.orderId
          ? {
              ...order,
              dbStatus: 'disputed',
              status: 'Disputed',
              statusNote: `Dispute opened: ${payload.reason} — awaiting Church Admin review.`,
              dispute: createdDispute,
              updatedAt: new Date().toISOString(),
            }
          : order
      )
    );

    addNotification(
      'Dispute Submitted to Church Admin',
      `Your dispute ("${payload.reason}") with ${payload.evidenceUrls.length} evidence attachment(s) is under review.`,
      'dispute'
    );
    showToast('⚠️ Dispute & evidence submitted to Church Admin for review.');
  };

  // Member purchases an Ad or First-List Product Boost from Profile
  const handleAdCreated = (ad: CampusAd, boostedListingId?: string) => {
    const isApproved = ad.status === 'approved' || ad.status === 'active';
    if (isApproved) {
      setCampusAds((prev) => [ad, ...prev]);
      if (ad.adType === 'first_list' && boostedListingId) {
        setListings((prev) =>
          sortListingsPromotedFirst(
            prev.map((l) =>
              l.id === boostedListingId || String(l.dbProductId) === boostedListingId
                ? { ...l, isPromoted: true, priorityRank: 100, isTopHustler: true }
                : l
            )
          )
        );
      }
    }
    addNotification(
      isApproved
        ? ad.adType === 'first_list'
          ? 'First-List Boost Active'
          : 'Spring Market Ad Published'
        : 'Ad Submitted for Market Admin Approval',
      isApproved
        ? `Your payment of ₦${ad.amountNaira.toLocaleString('en-NG')} to Market Admin for "${ad.title}" is confirmed.`
        : `Paid ₦${ad.amountNaira.toLocaleString('en-NG')} to Market Admin for "${ad.title}". It will go live once approved (100% refunded if rejected).`,
      'listing'
    );
    showToast(
      isApproved
        ? ad.adType === 'first_list'
          ? `🚀 "${ad.title}" boosted to #1 in Spring Market!`
          : `📢 Ad "${ad.title}" published to Wordspring Updates!`
        : `⏳ "${ad.title}" paid & sent to Market Admin for approval!`
    );
  };

  // Open a seller's public profile page (showing their products + videos)
  const handleOpenSellerProfileFromListing = (listing: Listing) => {
    setReturnTab(activeTab === 'seller' ? returnTab : activeTab);
    const sellerInfo: SelectedSellerInfo = {
      name: listing.sellerName,
      department: listing.department,
      level: listing.level,
      avatarUrl: listing.sellerAvatarUrl,
      locationDetails: listing.locationDetails,
      zone: listing.zone,
      whatsappNumber: listing.whatsappNumber,
      sellerEmail: listing.sellerEmail,
      availability: listing.availability,
    };
    navigateTo(
      {
        activeTab: 'seller',
        selectedSeller: sellerInfo,
        selectedListingId: null,
        selectedVideoId: null,
      },
      { scrollToTop: true }
    );
  };

  const handleOpenSellerProfileFromVideo = (video: CampusVideo) => {
    const matchingListing = listings.find(
      (l) => l.sellerName.toLowerCase() === video.studentName.toLowerCase()
    );
    setReturnTab(activeTab === 'seller' ? returnTab : activeTab);
    const sellerInfo: SelectedSellerInfo = {
      name: video.studentName,
      department: video.department,
      level: video.level,
      avatarUrl: video.studentAvatarUrl || matchingListing?.sellerAvatarUrl,
      locationDetails: matchingListing?.locationDetails || 'Wordspring Church',
      zone: matchingListing?.zone,
      whatsappNumber: matchingListing?.whatsappNumber,
      sellerEmail: matchingListing?.sellerEmail,
      availability: matchingListing?.availability || 'Free Now',
    };
    navigateTo(
      {
        activeTab: 'seller',
        selectedSeller: sellerInfo,
        selectedListingId: null,
        selectedVideoId: null,
      },
      { scrollToTop: true }
    );
  };

  // Synchronize latest custom avatars across all listings, flash drops, videos, comments & storefronts
  const syncedListings = useMemo(
    () => applyAvatarOverridesToListings(listings, sellerAvatarOverrides, profile),
    [listings, sellerAvatarOverrides, profile]
  );

  const syncedFlashDrops = useMemo(
    () => applyAvatarOverridesToFlashDrops(flashDrops, sellerAvatarOverrides, profile),
    [flashDrops, sellerAvatarOverrides, profile]
  );

  const syncedVideos = useMemo(
    () => applyAvatarOverridesToVideos(videos, sellerAvatarOverrides, profile),
    [videos, sellerAvatarOverrides, profile]
  );

  // Prefetch the Videos view chunk and warm up the first video's opening bytes in cache
  // so clicking the Videos tab starts playback immediately with zero delay.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadTikTokVideoFeedChunk();
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  const firstPrewarmVideoUrl = syncedVideos[0]?.videoUrl
    ? optimizeCloudinaryVideoUrl(syncedVideos[0].videoUrl)
    : '';

  useEffect(() => {
    if (!firstPrewarmVideoUrl || typeof document === 'undefined' || activeTab === 'videos') {
      return;
    }
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (navConn?.saveData) return;

    const preloader = document.createElement('video');
    preloader.preload = 'auto';
    preloader.muted = true;
    preloader.playsInline = true;
    preloader.src = firstPrewarmVideoUrl;
    preloader.load();

    return () => {
      preloader.removeAttribute('src');
      preloader.load();
    };
  }, [firstPrewarmVideoUrl, activeTab]);

  const syncedSelectedListing = useMemo(() => {
    if (!selectedListing) return null;
    const resolved = resolveAvatarForEntity(
      {
        userId: selectedListing.sellerId,
        email: selectedListing.sellerEmail,
        name: selectedListing.sellerName,
      },
      selectedListing.sellerAvatarUrl,
      sellerAvatarOverrides,
      profile
    );
    return resolved !== selectedListing.sellerAvatarUrl
      ? { ...selectedListing, sellerAvatarUrl: resolved }
      : selectedListing;
  }, [selectedListing, sellerAvatarOverrides, profile]);

  const syncedChatListing = useMemo(() => {
    if (!chatListing) return null;
    const resolved = resolveAvatarForEntity(
      {
        userId: chatListing.sellerId,
        email: chatListing.sellerEmail,
        name: chatListing.sellerName,
      },
      chatListing.sellerAvatarUrl,
      sellerAvatarOverrides,
      profile
    );
    return resolved !== chatListing.sellerAvatarUrl
      ? { ...chatListing, sellerAvatarUrl: resolved }
      : chatListing;
  }, [chatListing, sellerAvatarOverrides, profile]);

  const syncedSelectedVideo = useMemo(() => {
    if (!selectedVideo) return null;
    return applyAvatarOverridesToVideos([selectedVideo], sellerAvatarOverrides, profile)[0];
  }, [selectedVideo, sellerAvatarOverrides, profile]);

  const syncedSelectedSeller = useMemo(() => {
    if (!selectedSeller) return null;
    const resolved = resolveAvatarForEntity(
      { email: selectedSeller.sellerEmail, name: selectedSeller.name },
      selectedSeller.avatarUrl,
      sellerAvatarOverrides,
      profile
    );
    return resolved !== selectedSeller.avatarUrl
      ? { ...selectedSeller, avatarUrl: resolved }
      : selectedSeller;
  }, [selectedSeller, sellerAvatarOverrides, profile]);

  // Split orders into "My Orders" vs "Incoming Store Orders" and compute accurate active count
  const { myPurchases, incomingStoreOrders, activeOrdersCount } = useMemo(
    () => getUserOrderBuckets(orders, profile),
    [orders, profile]
  );

  // Seller profile filtered listings & videos
  const sellerListings = useMemo(() => {
    if (!syncedSelectedSeller) return [];
    const target = syncedSelectedSeller.name.toLowerCase();
    return syncedListings.filter((l) => l.sellerName.toLowerCase() === target);
  }, [syncedListings, syncedSelectedSeller]);

  const sellerVideos = useMemo(() => {
    if (!syncedSelectedSeller) return [];
    const target = syncedSelectedSeller.name.toLowerCase();
    return syncedVideos.filter((v) => v.studentName.toLowerCase() === target);
  }, [syncedVideos, syncedSelectedSeller]);

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<CampusCategory, number> = {
      All: syncedListings.length,
      'Food & Snacks': 0,
      'Hair & Beauty': 0,
      'Academic & Tech': 0,
      'Fashion & Thrift': 0,
      'Errands & Laundry': 0,
    };

    syncedListings.forEach((item) => {
      if (counts[item.category] !== undefined) {
        counts[item.category]++;
      }
    });

    return counts;
  }, [syncedListings]);

  // Compute filtered listings (Supa Admin-promoted First-List products always sort first)
  const filteredListings = useMemo(() => {
    return sortListingsPromotedFirst(
      filterListings(syncedListings, {
        category: selectedCategory,
        zone: selectedZone,
        availability: selectedAvailability,
        searchQuery,
        deliveryOnly,
        topHustlersOnly,
      })
    );
  }, [
    syncedListings,
    selectedCategory,
    selectedZone,
    selectedAvailability,
    searchQuery,
    deliveryOnly,
    topHustlersOnly,
  ]);

  const hasActiveFilters =
    selectedCategory !== 'All' ||
    selectedZone !== 'All Zones' ||
    selectedAvailability !== 'All' ||
    searchQuery.trim() !== '' ||
    deliveryOnly ||
    topHustlersOnly;

  const handleResetFilters = () => {
    navigateTo(
      {
        selectedCategory: 'All',
        selectedZone: 'All Zones',
        selectedAvailability: 'All',
        searchQuery: '',
        deliveryOnly: false,
        topHustlersOnly: false,
      },
      { scrollToTop: true }
    );
  };

  // Grouped category subsets for independent horizontal rows (promoted items first)
  const foodListings = useMemo(
    () => sortListingsPromotedFirst(syncedListings.filter((l) => l.category === 'Food & Snacks')),
    [syncedListings]
  );
  const hairListings = useMemo(
    () => sortListingsPromotedFirst(syncedListings.filter((l) => l.category === 'Hair & Beauty')),
    [syncedListings]
  );
  const academicListings = useMemo(
    () => sortListingsPromotedFirst(syncedListings.filter((l) => l.category === 'Academic & Tech')),
    [syncedListings]
  );
  const fashionListings = useMemo(
    () => sortListingsPromotedFirst(syncedListings.filter((l) => l.category === 'Fashion & Thrift')),
    [syncedListings]
  );
  const errandListings = useMemo(
    () => sortListingsPromotedFirst(syncedListings.filter((l) => l.category === 'Errands & Laundry')),
    [syncedListings]
  );
  const trendingListings = useMemo(
    () =>
      sortListingsPromotedFirst(
        syncedListings.filter((l) => l.isPromoted || l.isTopHustler || l.rating >= 4.8)
      ),
    [syncedListings]
  );

  const schoolVideos = useMemo(
    () => syncedVideos.filter((v) => Boolean(v.isSchoolOfficial)),
    [syncedVideos]
  );

  // Student's own listings and videos for profile
  const myListings = useMemo(
    () =>
      syncedListings.filter(
        (l) =>
          (profile.id && l.sellerId === profile.id) ||
          l.sellerName.toLowerCase() === profile.name.toLowerCase() ||
          (l.sellerEmail && l.sellerEmail.toLowerCase() === profile.email.toLowerCase())
      ),
    [syncedListings, profile.id, profile.name, profile.email]
  );
  const myVideos = useMemo(
    () =>
      syncedVideos.filter(
        (v) =>
          (profile.id && v.uploaderId === profile.id) ||
          v.studentName.toLowerCase() === profile.name.toLowerCase()
      ),
    [syncedVideos, profile.id, profile.name]
  );

  const isVideoPage = activeTab === 'videos';

  if (isSuperAdminRoute) {
    return (
      <Suspense fallback={<RouteViewSkeleton />}>
        <AdminPortal />
      </Suspense>
    );
  }

  if (isSchoolAdminRoute) {
    return (
      <Suspense fallback={<RouteViewSkeleton />}>
        <SchoolAdminPortal />
      </Suspense>
    );
  }

  return (
      <div
        className={`min-h-screen flex flex-col bg-[#F4F6FB] dark:bg-[#060A24] text-[#0B1340] dark:text-slate-100 antialiased selection:bg-[#0B1340] selection:text-[#6BE33A] transition-colors ${
          isVideoPage ? 'pb-16 md:pb-0' : 'pb-20 md:pb-12'
        }`}
      >
      {showIntro && <IntroSplash onComplete={() => setShowIntro(false)} />}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-18 right-4 z-50 bg-[#0B1340] text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold animate-fade-in border border-[#4CC417]/40">
          <CheckCircle2 className="w-4 h-4 text-[#4CC417] flex-shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <OfflineIndicator />

      {/* Clean, Well-Arranged Responsive Header */}
      <Header
        activeTab={activeTab}
        onGoHome={() =>
          navigateTo(
            {
              activeTab: 'feed',
              selectedListingId: null,
              selectedVideoId: null,
              isCartDrawerOpen: false,
            },
            { scrollToTop: true }
          )
        }
        onOpenPostChoice={() => {
          if (requireVerifiedGoogleSession()) {
            setIsPostChoiceOpen(true);
          }
        }}
        unreadNotificationsCount={unreadNotificationsCount}
        onOpenNotifications={() => navigateTo({ isNotificationsOpen: true })}
        onOpenProfile={() => {
          if (!profile.isGoogleSignedIn) {
            void handleChooseRealGmail();
            return;
          }
          navigateTo({ activeTab: 'profile', profileSubPage: 'listings' }, { scrollToTop: true });
        }}
        onOpenWallet={() =>
          navigateTo(
            {
              activeTab: 'profile',
              profileSubPage: 'wallet',
              selectedListingId: null,
              selectedVideoId: null,
              isCartDrawerOpen: false,
              isNotificationsOpen: false,
              isAllFlashDropsOpen: false,
            },
            { scrollToTop: true }
          )
        }
        onOpenVideos={() => navigateTo({ activeTab: 'videos' }, { scrollToTop: true })}
        onOpenNews={() => navigateTo({ activeTab: 'news' }, { scrollToTop: true })}
        onOpenOrders={() => navigateTo({ activeTab: 'orders' }, { scrollToTop: true })}
        onOpenGmailPrompt={() => {
          void handleChooseRealGmail();
        }}
        profile={profile}
      />

      {/* Non-blocking Incomplete Registration Banner for Partially Registered Gmail Users */}
      {profile.isGoogleSignedIn && !profile.registrationCompleted && activeTab !== 'videos' && (
        <div className="bg-[#ECFBE5] dark:bg-[#0E1747] border-b border-[#B9EAA5] dark:border-[#1E2E7A] px-3.5 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#0B1340] dark:text-slate-100 min-w-0 flex-1">
              <BellRing className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
              <span className="truncate">
                Signed in as <strong>{profile.email}</strong> • Add Gender, Church Group &amp; Member ID
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPendingEmail(profile.email);
                setIsRegistrationModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-[#0B1340] hover:bg-[#14205C] text-white font-bold text-[11px] transition flex-shrink-0 cursor-pointer"
            >
              Complete Now
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area based on Active Tab */}
      {activeTab === 'orders' ? (
        <Suspense fallback={<RouteViewSkeleton />}>
          <OrdersView
            myPurchases={myPurchases}
            incomingStoreOrders={incomingStoreOrders}
            onBackToMarket={() => navigateTo({ activeTab: 'feed' }, { scrollToTop: true })}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onConfirmDelivery={handleConfirmDelivery}
            onSubmitDispute={handleSubmitDispute}
            onAutoReleaseOrder={handleAutoReleaseOrder}
            confirmingOrderId={confirmingOrderId}
          />
        </Suspense>
      ) : activeTab === 'news' ? (
        <Suspense fallback={<NewsFeedSkeleton />}>
          <NewsView
            portalNews={portalNews}
            isPortalLoading={isPortalNewsLoading}
            portalLastUpdated={portalNewsUpdated}
            portalError={portalNewsError}
            onRefreshPortalNews={() => void loadPortalNews(true)}
            gozypolyNews={gozypolyNews}
            isGozypolyLoading={isGozypolyNewsLoading}
            gozypolyError={gozypolyNewsError}
            hasMoreGozypoly={hasMoreGozypolyNews}
            isLoadingMoreGozypoly={isLoadingMoreGozypolyNews}
            onRefreshGozypolyNews={() => void loadGozypolyNews()}
            onLoadMoreGozypoly={() => void handleLoadMoreGozypolyNews()}
            onBackToMarket={() => navigateTo({ activeTab: 'feed' }, { scrollToTop: true })}
            onOpenProfileAds={() =>
              navigateTo({ activeTab: 'profile', profileSubPage: 'services' }, { scrollToTop: true })
            }
          />
        </Suspense>
      ) : activeTab === 'profile' ? (
        <Suspense fallback={<RouteViewSkeleton />}>
          <ProfileView
            profile={profile}
            activePage={profileSubPage}
            onChangePage={(page) => navigateTo({ activeTab: 'profile', profileSubPage: page })}
            onUpdateAvatar={handleUpdateAvatar}
            onBalanceSynced={(balanceNaira) =>
              setProfile((prev) =>
                prev.walletBalance === balanceNaira ? prev : { ...prev, walletBalance: balanceNaira }
              )
            }
            onUpdateAvailability={(newStatus) => {
              if (!requireVerifiedGoogleSession()) {
                return;
              }
              const updated = { ...profile, availability: newStatus };
              setProfile(updated);
              try {
                window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(updated));
              } catch {
                // ignore
              }
              if (profile.id && isUuid(profile.id)) {
                void supabase.auth.updateUser({ data: { availability: newStatus } });
              }
              showToast(`Status updated to: ${getAvailabilityDisplayLabel(newStatus)}`);
            }}
            myListings={myListings}
            myVideos={myVideos}
            onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
            onSelectVideo={(v, showComments = false) =>
              navigateTo({ selectedVideoId: v.id, openVideoWithComments: showComments })
            }
            onOpenPostChoice={() => {
              if (requireVerifiedGoogleSession()) {
                setIsPostChoiceOpen(true);
              }
            }}
            onSignInGoogle={handleChooseRealGmail}
            onBackendAuthenticated={handleBackendAuthenticated}
            onOpenCompleteRegistration={() => {
              setPendingEmail(profile.email);
              setIsRegistrationModalOpen(true);
            }}
            onSignOutGoogle={handleSignOutGoogle}
            onDeleteAccount={handleDeleteAccount}
            onClearOfflineCache={handleClearOfflineCache}
            themePreference={themePreference}
            onChangeThemePreference={handleChangeThemePreference}
            onAdCreated={handleAdCreated}
          />
        </Suspense>
      ) : activeTab === 'seller' && syncedSelectedSeller ? (
        <Suspense fallback={<RouteViewSkeleton />}>
          <SellerProfileView
            seller={syncedSelectedSeller}
            listings={sellerListings}
            videos={sellerVideos}
            onBack={() =>
              navigateBackOrFallback({ activeTab: returnTab === 'seller' ? 'feed' : returnTab })
            }
            onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
            onSelectVideo={(v) =>
              navigateTo({ selectedVideoId: v.id, openVideoWithComments: false })
            }
            onPlaceOrder={handleStartListingOrder}
            onAddToCart={handleAddToCart}
            onChatSeller={handleStartSkillChat}
          />
        </Suspense>
      ) : activeTab === 'videos' ? (
        /* Full-Screen TikTok-Style Vertical Snap Video Feed (No Header Block) */
        <Suspense fallback={<RouteViewSkeleton />}>
          <TikTokVideoFeed
            videos={syncedVideos}
            currentUser={profile}
            onToggleLike={handleToggleLikeVideo}
            onAddComment={handleAddVideoComment}
            onSelectStudentProfile={handleOpenSellerProfileFromVideo}
            onShareVideo={handleShareVideo}
            hasMoreVideos={hasMoreVideos}
            isLoadingMoreVideos={isLoadingMoreVideos}
            onLoadMoreVideos={() => void handleLoadMoreVideos()}
          />
        </Suspense>
      ) : (
        /* Market Feed View */
        <main className="flex-1 w-full flex flex-col">
          {/* Red & White Flash Hostel Drops Banner at Top of Market Page */}
          <FlashDropBanner
            drops={syncedFlashDrops}
            onOpenAllFlashDrops={() => navigateTo({ isAllFlashDropsOpen: true })}
            onClaimFlashDrop={handleStartFlashDropOrder}
          />

          <div className="w-full max-w-7xl mx-auto flex-1 flex flex-col">
            {/* Horizontal Category Filter Pills */}
            <CategoryPills
              selectedCategory={selectedCategory}
              onSelectCategory={(cat) => navigateTo({ selectedCategory: cat })}
              categoryCounts={categoryCounts}
            />

            {/* Search & Filter Bar */}
            <FilterBar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              selectedZone={selectedZone}
              onZoneChange={setSelectedZone}
              selectedAvailability={selectedAvailability}
              onAvailabilityChange={setSelectedAvailability}
              deliveryOnly={deliveryOnly}
              onDeliveryOnlyChange={setDeliveryOnly}
              topHustlersOnly={topHustlersOnly}
              onTopHustlersOnlyChange={setTopHustlersOnly}
              totalResults={filteredListings.length}
              onResetFilters={handleResetFilters}
              hasActiveFilters={hasActiveFilters}
            />

            {/* Content Area: If filter or search is active, show filtered grid; Otherwise show independent horizontal scrolling rows */}
            <div className="flex-1 px-3.5 sm:px-6 lg:px-8 py-4">
              {hasActiveFilters ? (
                /* Filtered Results View */
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h2 className="font-heading font-extrabold text-base text-slate-900 dark:text-slate-100">
                        Search &amp; Filter Results ({filteredListings.length})
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Showing Wordspring listings matching your criteria
                      </p>
                    </div>
                    <button
                      onClick={handleResetFilters}
                      className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline"
                    >
                      Reset Filters
                    </button>
                  </div>

                  {filteredListings.length > 0 ? (
                    <div className="flex flex-wrap gap-3 sm:gap-4">
                      {filteredListings.map((item) => (
                        <ListingCard
                          key={item.id}
                          listing={item}
                          onSelect={(l) => navigateTo({ selectedListingId: l.id })}
                          onSelectSeller={handleOpenSellerProfileFromListing}
                          onPlaceOrder={handleStartListingOrder}
                          onAddToCart={handleAddToCart}
                          onChatSeller={handleStartSkillChat}
                          compact={true}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 text-center max-w-md mx-auto my-8">
                      <FilterX className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                      <h3 className="font-bold text-sm text-slate-800 dark:text-slate-100">No Listings Found</h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
                        Try resetting your search query or location filter.
                      </p>
                      <button
                        onClick={handleResetFilters}
                        className="px-4 py-2 bg-[#0B1340] hover:bg-[#14205C] text-white text-xs font-bold rounded-xl cursor-pointer"
                      >
                        Clear Filters
                      </button>
                    </div>
                  )}
                </div>
              ) : syncedListings.length === 0 && isMarketLoading ? (
                <MarketFeedSkeleton />
              ) : syncedListings.length === 0 ? (
                <div className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] p-8 sm:p-10 text-center max-w-md mx-auto my-8 shadow-2xs">
                  <div className="w-12 h-12 rounded-2xl bg-[#ECFBE5] dark:bg-[#14205C] text-[#2A7D0E] dark:text-[#6BE33A] flex items-center justify-center mx-auto mb-3">
                    <ShoppingBag className="w-6 h-6" />
                  </div>
                  <h2 className="font-heading font-extrabold text-base text-[#0B1340] dark:text-white">
                    No Registered Member Listings Yet
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-300 mt-1.5 mb-5 leading-relaxed">
                    Only real products and services posted by registered Wordspring members appear here.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (requireVerifiedGoogleSession()) {
                        setIsPostChoiceOpen(true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0B1340] hover:bg-[#14205C] text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-[#4CC417]" />
                    <span>Post Item or Service</span>
                  </button>
                </div>
              ) : (
                /* Independent Horizontal Category Rows */
                <div className="space-y-2">
                  {/* 1. Featured Wordspring Sellers & Offerings */}
                  <HorizontalCategoryRow
                    title="🔥 Featured in Spring Market"
                    subtitle="Top-rated services & Wordspring favorites"
                    listings={trendingListings}
                    onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
                    onSelectSeller={handleOpenSellerProfileFromListing}
                    onPlaceOrder={handleStartListingOrder}
                    onAddToCart={handleAddToCart}
                    onChatSeller={handleStartSkillChat}
                    icon={<Sparkles className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />}
                  />

                  {/* 2. Food & Snacks */}
                  <HorizontalCategoryRow
                    title="Food & Snacks"
                    category="Food & Snacks"
                    subtitle="Fresh pastries, meals, zobo & chilled drinks for Sunday or home delivery"
                    listings={foodListings}
                    onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
                    onSelectSeller={handleOpenSellerProfileFromListing}
                    onPlaceOrder={handleStartListingOrder}
                    onAddToCart={handleAddToCart}
                    onChatSeller={handleStartSkillChat}
                    onViewCategory={(cat) => navigateTo({ selectedCategory: cat }, { scrollToTop: true })}
                    icon={<UtensilsCrossed className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />}
                  />

                  {/* 3. Hair & Beauty */}
                  <HorizontalCategoryRow
                    title="Hair & Beauty"
                    category="Hair & Beauty"
                    subtitle="Knotless braids, wig revamping, skincare & clean grooming"
                    listings={hairListings}
                    onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
                    onSelectSeller={handleOpenSellerProfileFromListing}
                    onPlaceOrder={handleStartListingOrder}
                    onAddToCart={handleAddToCart}
                    onChatSeller={handleStartSkillChat}
                    onViewCategory={(cat) => navigateTo({ selectedCategory: cat }, { scrollToTop: true })}
                    icon={<Scissors className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />}
                  />

                  {/* 4. Books, Media & Tech */}
                  <HorizontalCategoryRow
                    title="Books, Media & Tech"
                    category="Academic & Tech"
                    subtitle="Christian books, study guides, printing, design & tech support"
                    listings={academicListings}
                    onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
                    onSelectSeller={handleOpenSellerProfileFromListing}
                    onPlaceOrder={handleStartListingOrder}
                    onAddToCart={handleAddToCart}
                    onChatSeller={handleStartSkillChat}
                    onViewCategory={(cat) => navigateTo({ selectedCategory: cat }, { scrollToTop: true })}
                    icon={<BookOpen className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />}
                  />

                  {/* 5. Apparel & Thrift */}
                  <HorizontalCategoryRow
                    title="Apparel & Thrift"
                    category="Fashion & Thrift"
                    subtitle="Sunday wear, native attire, quality thrift & clean footwear"
                    listings={fashionListings}
                    onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
                    onSelectSeller={handleOpenSellerProfileFromListing}
                    onPlaceOrder={handleStartListingOrder}
                    onAddToCart={handleAddToCart}
                    onChatSeller={handleStartSkillChat}
                    onViewCategory={(cat) => navigateTo({ selectedCategory: cat }, { scrollToTop: true })}
                    icon={<Shirt className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />}
                  />

                  {/* 6. Errands & Home Care */}
                  <HorizontalCategoryRow
                    title="Errands & Home Care"
                    category="Errands & Laundry"
                    subtitle="Laundry care, steam ironing, home assistance & town errand runs"
                    listings={errandListings}
                    onSelectListing={(l) => navigateTo({ selectedListingId: l.id })}
                    onSelectSeller={handleOpenSellerProfileFromListing}
                    onPlaceOrder={handleStartListingOrder}
                    onAddToCart={handleAddToCart}
                    onChatSeller={handleStartSkillChat}
                    onViewCategory={(cat) => navigateTo({ selectedCategory: cat }, { scrollToTop: true })}
                    icon={<Bike className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />}
                  />

                  {hasMoreProducts && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        disabled={isLoadingMoreProducts}
                        onClick={() => void handleLoadMoreProducts()}
                        className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs transition cursor-pointer disabled:opacity-60"
                      >
                        {isLoadingMoreProducts ? 'Loading more items...' : 'Load More Market Listings'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      {/* Footer in Wordspring Church Logo Midnight Navy (#0B1340) — hidden on full-screen video feed */}
      {!isVideoPage && (
        <footer className="mt-auto bg-[#0B1340] text-slate-300 text-xs border-t border-[#1D2B6F]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="flex flex-col md:flex-row items-center justify-between gap-3 text-center md:text-left">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#080E30] flex items-center justify-center overflow-hidden shadow-xs border border-[#4CC417]/40">
                  <img
                    src={SCHOOL_LOGO_SRC}
                    alt="Wordspring Church Logo"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <span className="font-heading font-black text-white text-sm">
                  Spring <span className="text-[#4CC417]">Market</span>
                </span>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-300 font-medium">
                <a href="/school-admin" className="hover:text-[#6BE33A] transition-colors">
                  Wordspring Sanctuary
                </a>
                <span aria-hidden="true" className="text-[#4CC417]">•</span>
                <a href="/bobo" className="hover:text-[#6BE33A] transition-colors">
                  Church Courtyard
                </a>
                <span aria-hidden="true" className="text-[#4CC417]">•</span>
                <span>Home Cells &amp; Environs</span>
              </div>
            </div>
          </div>
        </footer>
      )}

      {/* Responsive Bottom Mobile Navigation */}
      <BottomNav
        activeTab={activeTab === 'seller' ? 'feed' : activeTab}
        onSelectTab={(tab) => navigateTo({ activeTab: tab }, { scrollToTop: true })}
        onOpenPostChoice={() => {
          if (requireVerifiedGoogleSession()) {
            setIsPostChoiceOpen(true);
          }
        }}
        activeOrdersCount={activeOrdersCount}
        newsCount={portalNews.length + gozypolyNews.length}
      />

      {/* Lazy-Loaded Modals & Drawers */}
      <Suspense fallback={null}>
        {isPostChoiceOpen && (
          <PostChoiceModal
            isOpen={isPostChoiceOpen}
            onClose={() => setIsPostChoiceOpen(false)}
            onChoosePostItem={() => setIsPostListingOpen(true)}
            onChoosePostFlashDrop={() => setIsPostFlashDropOpen(true)}
            onChoosePostVideo={() => setIsPostVideoOpen(true)}
          />
        )}

        {isPostListingOpen && (
          <PostListingModal
            isOpen={isPostListingOpen}
            onClose={() => setIsPostListingOpen(false)}
            onAddListing={handleAddListing}
            profile={profile}
          />
        )}

        {isPostFlashDropOpen && (
          <PostFlashDropModal
            isOpen={isPostFlashDropOpen}
            onClose={() => setIsPostFlashDropOpen(false)}
            onAddFlashDrop={handleAddFlashDrop}
            profile={profile}
          />
        )}

        {isAllFlashDropsOpen && (
          <FlashDropsModal
            isOpen={isAllFlashDropsOpen}
            onClose={() =>
              currentSnapshotRef.current.isAllFlashDropsOpen
                ? navigateBackOrFallback({ isAllFlashDropsOpen: false })
                : setIsAllFlashDropsOpen(false)
            }
            drops={syncedFlashDrops}
            onOpenPostFlashDrop={() => setIsPostFlashDropOpen(true)}
            onClaimFlashDrop={handleStartFlashDropOrder}
          />
        )}

        {isPostVideoOpen && (
          <PostVideoModal
            isOpen={isPostVideoOpen}
            onClose={() => setIsPostVideoOpen(false)}
            onAddVideo={handleAddVideo}
            profile={profile}
          />
        )}

        {syncedSelectedListing && (
          <ListingDetailModal
            listing={syncedSelectedListing}
            onClose={() =>
              currentSnapshotRef.current.selectedListingId
                ? navigateBackOrFallback({ selectedListingId: null })
                : setSelectedListing(null)
            }
            onPlaceOrder={handleStartListingOrder}
            onAddToCart={handleAddToCart}
            onChatSeller={handleStartSkillChat}
            onSelectSeller={handleOpenSellerProfileFromListing}
          />
        )}

        {checkoutTarget && (
          <OrderCheckoutModal
            target={checkoutTarget}
            profile={profile}
            onClose={() => setCheckoutTarget(null)}
            onConfirmOrder={handleConfirmWebsiteOrder}
            onVerifySquadPayment={handleVerifyOrderPayment}
            onOpenOrdersTab={() => navigateTo({ activeTab: 'orders' }, { scrollToTop: true })}
            onOpenWallet={() => {
              setCheckoutTarget(null);
              navigateTo({ activeTab: 'profile', profileSubPage: 'wallet' }, { scrollToTop: true });
            }}
          />
        )}

        {isNotificationsOpen && (
          <NotificationsModal
            isOpen={isNotificationsOpen}
            onClose={() =>
              currentSnapshotRef.current.isNotificationsOpen
                ? navigateBackOrFallback({ isNotificationsOpen: false })
                : setIsNotificationsOpen(false)
            }
            notifications={notifications}
            onMarkAllRead={() => {
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
              if (profile.id && isUuid(profile.id)) {
                void supabase
                  .from('notifications')
                  .update({ is_read: true })
                  .eq('user_id', profile.id)
                  .eq('is_read', false);
              }
            }}
            onSelectNotification={(notif) => {
              setNotifications((prev) =>
                prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n))
              );
              if (profile.id && isUuid(notif.id)) {
                void supabase
                  .from('notifications')
                  .update({ is_read: true })
                  .eq('id', notif.id);
              }
              if (notif.kind === 'order' || notif.kind === 'dispute' || notif.kind === 'skill_booking') {
                navigateTo({ activeTab: 'orders', isNotificationsOpen: false }, { scrollToTop: true });
              } else if (notif.kind === 'video' || notif.kind === 'comment') {
                navigateTo({ activeTab: 'videos', isNotificationsOpen: false }, { scrollToTop: true });
              } else if (notif.kind === 'news') {
                navigateTo({ activeTab: 'news', isNotificationsOpen: false }, { scrollToTop: true });
              } else if (notif.kind === 'wallet' || notif.kind === 'ad' || notif.kind === 'commission') {
                navigateTo(
                  { activeTab: 'profile', profileSubPage: 'wallet', isNotificationsOpen: false },
                  { scrollToTop: true }
                );
              } else if (notif.kind === 'flash_drop') {
                navigateTo(
                  { activeTab: 'feed', isNotificationsOpen: false, isAllFlashDropsOpen: true },
                  { scrollToTop: true }
                );
              } else if (notif.kind === 'registration') {
                setIsNotificationsOpen(false);
                if (profile.isGoogleSignedIn && !profile.registrationCompleted) {
                  setPendingEmail(profile.email);
                  setIsRegistrationModalOpen(true);
                } else {
                  navigateTo({ activeTab: 'profile', isNotificationsOpen: false }, { scrollToTop: true });
                }
              } else {
                navigateTo({ activeTab: 'feed', isNotificationsOpen: false }, { scrollToTop: true });
              }
            }}
          />
        )}

        {isAuthModalOpen && (
          <StudentAuthModal
            isOpen={isAuthModalOpen}
            reason={authModalReason}
            onGoogleSignedIn={handleGoogleSignedIn}
            onBackendAuthenticated={handleBackendAuthenticated}
            onClose={() => setIsAuthModalOpen(false)}
          />
        )}

        {isRegistrationModalOpen && (
          <CompleteRegistrationModal
            isOpen={isRegistrationModalOpen}
            email={pendingEmail || profile.email}
            initialProfile={profile}
            onComplete={(updated) =>
              handleCompleteRegistration({ ...updated, isGoogleSignedIn: true })
            }
            onSwitchEmail={handleChooseRealGmail}
            onClose={() => setIsRegistrationModalOpen(false)}
          />
        )}

        {syncedSelectedVideo && (
          <VideoPlayerModal
            video={syncedSelectedVideo}
            currentUser={profile}
            initialShowComments={openVideoWithComments}
            onClose={() => {
              if (currentSnapshotRef.current.selectedVideoId) {
                navigateBackOrFallback({ selectedVideoId: null, openVideoWithComments: false });
              } else {
                setSelectedVideo(null);
                setOpenVideoWithComments(false);
              }
            }}
            onToggleLike={handleToggleLikeVideo}
            onAddComment={handleAddVideoComment}
            onShareVideo={handleShareVideo}
          />
        )}

        {isCartDrawerOpen && (
          <CartDrawer
            isOpen={isCartDrawerOpen}
            items={cartItems}
            onClose={() =>
              currentSnapshotRef.current.isCartDrawerOpen
                ? navigateBackOrFallback({ isCartDrawerOpen: false })
                : setIsCartDrawerOpen(false)
            }
            onUpdateQuantity={handleUpdateCartQuantity}
            onRemoveItem={handleRemoveCartItem}
            onClearCart={handleClearCart}
            onCheckoutItem={handleCheckoutCartItem}
          />
        )}

        {syncedChatListing && (
          <SkillChatModal
            listing={syncedChatListing}
            profile={profile}
            onClose={() => setChatListing(null)}
            onBookSkill={handleStartListingOrder}
            onOpenWallet={() =>
              navigateTo({ activeTab: 'profile', profileSubPage: 'wallet' }, { scrollToTop: true })
            }
            onOpenOrders={() =>
              navigateTo({ activeTab: 'orders' }, { scrollToTop: true })
            }
            onOfferPaid={({ orderId, orderNumber, amountPaid, newBalance, listing, offer }) => {
              setProfile((prev) => ({
                ...prev,
                walletBalance:
                  typeof newBalance === 'number'
                    ? newBalance
                    : Math.max(0, Number(prev.walletBalance || 0) - amountPaid),
              }));

              if (!orderId || !isUuid(orderId)) {
                const localOrder: StudentOrder = {
                  id: orderId || `ord_offer_${Date.now()}`,
                  buyerId: profile.id,
                  sellerId: listing.sellerId,
                  orderNumber: orderNumber || `SKO-${Math.floor(1000 + Math.random() * 9000)}`,
                  listingId: listing.id,
                  listingTitle: listing.title,
                  listingType: 'skill',
                  category: listing.category,
                  price: amountPaid,
                  quantity: 1,
                  buyerName: profile.name,
                  buyerEmail: profile.email,
                  buyerDepartment: `${profile.department} ${profile.level}`,
                  buyerGender: profile.gender,
                  buyerRegistrationNumber: profile.matricNumber,
                  buyerPhone: profile.phone,
                  sellerName: listing.sellerName,
                  sellerEmail: listing.sellerEmail,
                  sellerPhone: listing.whatsappNumber,
                  deliveryLocation: `Service Offer: ${offer.description}`,
                  status: 'Order Placed',
                  statusNote: 'Booking Offer paid into Spring Market Escrow — confirm delivery to release 95% to provider.',
                  paymentStatus: 'Paid via Squad',
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                  imageUrl: listing.imageUrl,
                };
                setOrders((prev) => [localOrder, ...prev]);
              } else {
                void loadCampusFeeds();
              }

              showToast(`🛡️ Booking Offer #${orderNumber || ''} paid into 5% Spring Market Escrow!`);
            }}
          />
        )}
      </Suspense>

      {/* Creative Draggable Floating Campus Satchel Cart (only on Market & Seller Storefront) */}
      {shouldShowFloatingCart(activeTab) && (
        <FloatingCartWidget
          items={cartItems}
          onOpenCart={() => navigateTo({ isCartDrawerOpen: true })}
        />
      )}
    </div>
  );
}
