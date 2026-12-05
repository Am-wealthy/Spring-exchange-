import React, { useMemo, useState } from 'react';
import {
  Newspaper,
  Megaphone,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  X,
  GraduationCap,
  Award,
  BookOpen,
  ShieldCheck,
  Pin,
  Video,
} from 'lucide-react';
import { PortalNewsArticle, SchoolNewsItem, StudentNewsTab } from '../types';
import {
  SUPABASE_PAGE_SIZE,
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
} from '../utils/cloudinaryMedia';
import {
  DEFAULT_NEWS_DIVISION,
  GOZYPOLY_NEWS_CATEGORIES,
  GozypolyNewsCategory,
  NEWS_DIVISIONS,
  NewsDivision,
  filterGozypolyNewsByCategory,
  getGozypolyCategoryCounts,
  getNewsCategoryDisplayLabel,
} from '../utils/newsSections';

interface NewsViewProps {
  portalNews: PortalNewsArticle[];
  isPortalLoading?: boolean;
  portalLastUpdated?: string | null;
  portalError?: string | null;
  onRefreshPortalNews?: () => void;
  gozypolyNews: SchoolNewsItem[];
  isGozypolyLoading?: boolean;
  gozypolyError?: string | null;
  hasMoreGozypoly?: boolean;
  isLoadingMoreGozypoly?: boolean;
  onRefreshGozypolyNews?: () => void;
  onLoadMoreGozypoly?: () => void;
  onBackToMarket: () => void;
  onOpenProfileAds: () => void;
}

const PHOENIX_TABS: readonly StudentNewsTab[] = [
  'For You',
  'Church News',
  'Conferences & Revival',
  'Missions & Grants',
  'Sermons & Faith',
];

function formatRelativeDate(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Today';
  const diffHours = Math.max(0, Math.floor((Date.now() - ts) / (1000 * 60 * 60)));
  if (diffHours < 1) return 'Just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  return new Date(iso).toLocaleDateString('en-NG', {
    month: 'short',
    day: 'numeric',
  });
}

function getBadgeTone(badge: PortalNewsArticle['badge']): string {
  switch (badge) {
    case 'BREAKING':
      return 'text-red-700 bg-red-50';
    case 'APPLY NOW':
      return 'text-[#2A7D0E] bg-[#ECFBE5]';
    case 'OUTREACH':
      return 'text-[#0B1340] bg-[#ECFBE5]';
    case 'CHURCH':
      return 'text-[#0B1340] bg-[#EEF2FB]';
    default:
      return 'text-slate-700 bg-slate-100';
  }
}

function getGozypolyCategoryTone(category: string): string {
  switch (category.trim().toLowerCase()) {
    case 'academics':
      return 'bg-[#EEF2FB] text-[#0B1340] border-[#C6D2EC]';
    case 'hostel notice':
      return 'bg-[#ECFBE5] text-[#2A7D0E] border-[#B9EAA5]';
    case 'sug / campus event':
      return 'bg-[#EEF2FB] text-[#14205C] border-[#B7C6EA]';
    case 'announcement':
    default:
      return 'bg-[#ECFBE5] text-[#2A7D0E] border-[#B9EAA5]';
  }
}

const NewsThumbnail: React.FC<{
  imageUrl: string | null;
  alt: string;
  className?: string;
  tab: StudentNewsTab;
}> = ({ imageUrl, alt, className = '', tab }) => {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const optimizedUrl = imageUrl
    ? optimizeCloudinaryImageUrl(imageUrl, { width: 800 })
    : '';

  if (!optimizedUrl || failed) {
    const FallbackIcon =
      tab === 'Missions & Grants'
        ? Award
        : tab === 'Conferences & Revival'
          ? GraduationCap
          : tab === 'Sermons & Faith'
            ? BookOpen
            : Newspaper;
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#0B1340] via-[#101C59] to-[#080E30] text-slate-200 ${className}`}
      >
        <FallbackIcon className="w-8 h-8 text-[#6BE33A]" />
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-200">
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-slate-200 animate-pulse"
        />
      )}
      <img
        src={optimizedUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`${className} transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  );
};

export const NewsView: React.FC<NewsViewProps> = ({
  portalNews,
  isPortalLoading = false,
  portalLastUpdated,
  portalError,
  onRefreshPortalNews,
  gozypolyNews,
  isGozypolyLoading = false,
  gozypolyError,
  hasMoreGozypoly = false,
  isLoadingMoreGozypoly = false,
  onRefreshGozypolyNews,
  onLoadMoreGozypoly,
  onBackToMarket,
  onOpenProfileAds,
}) => {
  const [activeDivision, setActiveDivision] = useState<NewsDivision>(DEFAULT_NEWS_DIVISION);
  const [activeFeedTab, setActiveFeedTab] = useState<StudentNewsTab>('For You');
  const [selectedArticle, setSelectedArticle] = useState<PortalNewsArticle | null>(null);
  const [compactVisibleCount, setCompactVisibleCount] = useState(SUPABASE_PAGE_SIZE);

  const [activeGozypolyCategory, setActiveGozypolyCategory] =
    useState<GozypolyNewsCategory>('All');
  const [selectedBulletin, setSelectedBulletin] = useState<SchoolNewsItem | null>(null);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = window.localStorage.getItem('gpc_read_news_v1');
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
    } catch {
      return new Set();
    }
  });

  const markReadOptimistic = (id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      try {
        window.localStorage.setItem('gpc_read_news_v1', JSON.stringify(Array.from(next).slice(-120)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const openArticle = (article: PortalNewsArticle) => {
    markReadOptimistic(String(article.id));
    setSelectedArticle(article);
  };

  const openBulletin = (bulletin: SchoolNewsItem) => {
    markReadOptimistic(String(bulletin.id));
    setSelectedBulletin(bulletin);
  };

  const visibleArticles = useMemo(() => {
    if (activeFeedTab === 'For You') return portalNews;
    return portalNews.filter((item) => item.tab === activeFeedTab);
  }, [portalNews, activeFeedTab]);

  const tabCounts = useMemo(() => {
    const counts: Record<StudentNewsTab, number> = {
      'For You': portalNews.length,
      'Church News': 0,
      'Conferences & Revival': 0,
      'Missions & Grants': 0,
      'Sermons & Faith': 0,
    };
    for (const item of portalNews) {
      if (item.tab in counts) {
        counts[item.tab]++;
      }
    }
    return counts;
  }, [portalNews]);

  const { bannerArticles, compactArticles } = useMemo(() => {
    const rawBanners = visibleArticles.filter((a) => a.card_style === 'banner');
    const prioritizedBanners = [...rawBanners].sort(
      (a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl))
    );
    const featured = prioritizedBanners.slice(0, 2);
    const featuredIds = new Set(featured.map((a) => a.id));
    const rest = visibleArticles.filter((a) => !featuredIds.has(a.id));
    return { bannerArticles: featured, compactArticles: rest };
  }, [visibleArticles]);

  const gozypolyCategoryCounts = useMemo(
    () => getGozypolyCategoryCounts(gozypolyNews),
    [gozypolyNews]
  );

  const visibleGozypolyNews = useMemo(
    () => filterGozypolyNewsByCategory(gozypolyNews, activeGozypolyCategory),
    [gozypolyNews, activeGozypolyCategory]
  );

  const isRefreshingActive =
    activeDivision === 'educational' ? isPortalLoading : isGozypolyLoading;

  const handleRefreshActive = () => {
    if (activeDivision === 'educational') {
      onRefreshPortalNews?.();
    } else {
      onRefreshGozypolyNews?.();
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-20 sm:pb-8 w-full flex-1 space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#1E2E7A]">
        <div>
          <h1 className="font-heading font-extrabold text-xl sm:text-2xl text-[#0B1340] dark:text-white tracking-tight">
            {activeDivision === 'gozypoly'
              ? 'Wordspring Official News'
              : 'Christian & Church News'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
            {activeDivision === 'gozypoly'
              ? 'Verified Wordspring Church bulletins published strictly by Church Admin'
              : 'Curated Christian church news, revivals, missions, sermons & fellowship updates'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {(activeDivision === 'educational' ? onRefreshPortalNews : onRefreshGozypolyNews) && (
            <button
              type="button"
              onClick={handleRefreshActive}
              disabled={isRefreshingActive}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0B1340] hover:bg-[#EEF2FB] dark:hover:bg-[#14205C] text-[#0B1340] dark:text-slate-100 border border-slate-300 dark:border-[#24347D] font-semibold text-xs transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingActive ? 'animate-spin' : ''}`} />
              <span>{isRefreshingActive ? 'Refreshing...' : 'Refresh Feed'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenProfileAds}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ECFBE5] dark:bg-[#102916] hover:bg-[#DCF7CF] dark:hover:bg-[#16381E] text-[#2A7D0E] dark:text-[#6BE33A] border border-[#B9EAA5] dark:border-[#2E6B1E] font-semibold text-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Megaphone className="w-3.5 h-3.5 text-[#2A7D0E] dark:text-[#4CC417]" />
            <span>Advertise Here</span>
          </button>
          <button
            type="button"
            onClick={onBackToMarket}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B1340] hover:bg-[#14205C] text-white font-semibold text-xs shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Spring Market</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#4CC417]" />
          </button>
        </div>
      </div>

      {/* Primary Two-Division News Switcher: 01 Wordspring News first, 02 Christian & Church News second */}
      <div
        role="tablist"
        aria-label="News sections"
        data-testid="news-division-switcher"
        className="grid grid-cols-1 sm:grid-cols-2 gap-3"
      >
        {NEWS_DIVISIONS.map((division) => {
          const isSelected = activeDivision === division.id;
          const count =
            division.id === 'educational' ? portalNews.length : gozypolyNews.length;
          const isGozypoly = division.id === 'gozypoly';
          return (
            <button
              key={division.id}
              id={`news-tab-${division.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`news-panel-${division.id}`}
              data-testid={`news-division-${division.id}`}
              onClick={() => setActiveDivision(division.id)}
              className={`text-left p-3.5 sm:p-4 rounded-2xl border transition cursor-pointer flex items-start justify-between gap-3 ${
                isSelected
                  ? 'bg-[#0B1340] text-white border-[#4CC417] shadow-sm'
                  : 'bg-white dark:bg-[#0B1340]/70 text-[#0B1340] dark:text-slate-100 border-slate-200 dark:border-[#1E2E7A] hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/50 hover:bg-[#EEF2FB]/60 dark:hover:bg-[#14205C]'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center justify-center px-2 py-0.5 rounded-md text-[11px] font-extrabold tracking-wider tabular-nums ${
                      isSelected
                        ? 'bg-[#4CC417] text-[#0B1340]'
                        : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A]'
                    }`}
                  >
                    {division.orderLabel}
                  </span>
                  <span className="font-heading font-extrabold text-sm sm:text-base">
                    {division.label}
                  </span>
                  {isGozypoly && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                        isSelected
                          ? 'bg-[#14205C] text-[#6BE33A] border border-[#4CC417]/30'
                          : 'bg-[#ECFBE5] dark:bg-[#102916] text-[#2A7D0E] dark:text-[#6BE33A]'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>Church Admin Only</span>
                    </span>
                  )}
                </div>
                <p
                  className={`text-xs leading-snug ${
                    isSelected ? 'text-slate-200' : 'text-slate-500 dark:text-slate-300'
                  }`}
                >
                  {division.description}
                </p>
              </div>

              <span
                className={`px-2.5 py-1 rounded-xl text-xs font-extrabold tabular-nums shrink-0 ${
                  isSelected
                    ? 'bg-[#14205C] text-[#6BE33A]'
                    : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-slate-200'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* SECTION 02: CHRISTIAN & CHURCH NEWS */}
      {activeDivision === 'educational' ? (
        <div
          id="news-panel-educational"
          role="tabpanel"
          aria-labelledby="news-tab-educational"
          data-testid="educational-news-panel"
          className="space-y-5"
        >
          {/* Horizontal 5-Tab Bar */}
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-[#1E2E7A]">
            <div
              role="tablist"
              aria-label="Christian and church news categories"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2"
            >
              {PHOENIX_TABS.map((tab) => {
                const isActive = activeFeedTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setActiveFeedTab(tab);
                      setCompactVisibleCount(SUPABASE_PAGE_SIZE);
                    }}
                    className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      isActive
                        ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
                        : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-slate-200 hover:bg-[#E1E9F8] dark:hover:bg-[#1B2B78]'
                    }`}
                  >
                    {tab} ({tabCounts[tab]})
                  </button>
                );
              })}
            </div>

            {portalLastUpdated && (
              <span className="hidden lg:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 tabular-nums pb-2">
                Updated {formatRelativeDate(portalLastUpdated)}
              </span>
            )}
          </div>

          <section
            aria-label={`${activeFeedTab} Church News Feed`}
            className="space-y-5"
          >
            {portalError && (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-800 flex items-center justify-between gap-3">
                <span>{portalError}</span>
                {onRefreshPortalNews && (
                  <button
                    type="button"
                    onClick={onRefreshPortalNews}
                    className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {isPortalLoading && portalNews.length === 0 ? (
              <div className="space-y-4">
                <div className="h-44 rounded-3xl bg-slate-200/80 dark:bg-slate-800 animate-pulse" />
                <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 animate-pulse" />
                <div className="h-28 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80 animate-pulse" />
              </div>
            ) : visibleArticles.length === 0 ? (
              <div className="p-8 text-center rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <Newspaper className="w-9 h-9 text-slate-400 mx-auto" />
                <h2 className="font-heading font-bold text-base text-slate-900 dark:text-slate-100">
                  No {activeFeedTab} church stories in this refresh
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                  Switch back to &ldquo;For You&rdquo; to view all curated Christian church, revival, mission, and faith stories, or refresh the news wires.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {activeFeedTab !== 'For You' && (
                    <button
                      type="button"
                      onClick={() => setActiveFeedTab('For You')}
                      className="px-4 py-2 rounded-xl bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] text-xs font-bold cursor-pointer"
                    >
                      View For You Feed
                    </button>
                  )}
                  {onRefreshPortalNews && (
                    <button
                      type="button"
                      onClick={onRefreshPortalNews}
                      className="px-4 py-2 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#E1E9F8] dark:hover:bg-[#1B2B78] text-[#0B1340] dark:text-slate-100 text-xs font-bold cursor-pointer"
                    >
                      Refresh Wires
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Featured Banner Stories */}
                {bannerArticles.map((article) => (
                  <article
                    key={article.id}
                    className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden shadow-2xs transition hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/60"
                  >
                    {article.imageUrl ? (
                      <button
                        type="button"
                        onClick={() => openArticle(article)}
                        className="block w-full text-left cursor-pointer group"
                      >
                        <div className="relative aspect-16/9 max-h-80 w-full bg-[#080E30] overflow-hidden">
                          <NewsThumbnail
                            imageUrl={article.imageUrl}
                            alt={article.headline}
                            tab={article.tab}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/15" />

                          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 space-y-2 text-white">
                            <div className="flex items-center gap-2 text-xs font-bold tracking-wide">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold uppercase tracking-wider ${
                                  article.badge === 'BREAKING'
                                    ? 'bg-red-600 text-white'
                                    : article.badge === 'APPLY NOW'
                                      ? 'bg-[#4CC417] text-[#0B1340]'
                                      : article.badge === 'OUTREACH'
                                        ? 'bg-[#4CC417] text-[#0B1340]'
                                        : 'bg-[#0B1340]/80 text-[#6BE33A] border border-[#4CC417]/30 backdrop-blur-xs'
                                }`}
                              >
                                {article.badge}
                              </span>
                              <span className="text-slate-200 font-medium">{article.tab}</span>
                              {readIds.has(article.id) && (
                                <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-bold text-[#6BE33A]">
                                  Read
                                </span>
                              )}
                            </div>

                            <h2 className="font-heading font-extrabold text-lg sm:text-xl leading-snug text-white text-balance">
                              {article.headline}
                            </h2>
                          </div>
                        </div>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openArticle(article)}
                        className="block w-full text-left cursor-pointer group px-5 pt-5 sm:px-6 sm:pt-6 pb-2 bg-gradient-to-br from-[#F4F6FB] via-white to-[#ECFBE5]/50 dark:from-[#0B1340] dark:via-[#0B1340] dark:to-[#14205C]"
                      >
                        <div className="flex items-center gap-2 text-xs font-bold tracking-wide mb-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold uppercase tracking-wider ${getBadgeTone(
                              article.badge
                            )}`}
                          >
                            {article.badge}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300 font-semibold">{article.tab}</span>
                          {readIds.has(article.id) && (
                            <span className="px-1.5 py-0.5 rounded bg-[#ECFBE5] dark:bg-[#102916] text-[10px] font-bold text-[#2A7D0E] dark:text-[#6BE33A]">
                              Read
                            </span>
                          )}
                        </div>

                        <h2 className="font-heading font-extrabold text-lg sm:text-xl leading-snug text-[#0B1340] dark:text-white group-hover:text-[#2A7D0E] dark:group-hover:text-[#6BE33A] transition-colors text-balance">
                          {article.headline}
                        </h2>
                      </button>
                    )}

                    <div
                      className={`px-5 pb-5 sm:px-6 sm:pb-6 ${article.imageUrl ? 'pt-5 sm:pt-6' : 'pt-2'} space-y-3`}
                    >
                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{article.summary}</p>

                      <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-[#0B1340] dark:text-slate-200">{article.sourceName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatRelativeDate(article.publishedAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{article.read_time}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => openArticle(article)}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                            article.action_text === 'Apply Now'
                              ? 'bg-[#4CC417] hover:bg-[#41AA13] text-[#0B1340] font-extrabold'
                              : 'bg-[#0B1340] hover:bg-[#14205C] text-white'
                          }`}
                        >
                          <span>{article.action_text}</span>
                          <ArrowRight className={`w-3.5 h-3.5 ${article.action_text === 'Apply Now' ? 'text-[#0B1340]' : 'text-[#4CC417]'}`} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}

                {/* Compact Daily Updates (Paginated in chunks of 12) */}
                {compactArticles.length > 0 && (
                  <div className="space-y-4">
                    <div className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] divide-y divide-slate-100 dark:divide-[#1E2E7A] overflow-hidden">
                      {compactArticles.slice(0, compactVisibleCount).map((article) => (
                        <article
                          key={article.id}
                          className="p-4 sm:p-5 hover:bg-[#F4F6FB] dark:hover:bg-[#14205C] transition"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-bold text-[10px] tracking-wide uppercase ${getBadgeTone(
                                    article.badge
                                  )}`}
                                >
                                  {article.badge}
                                </span>
                                <span className="font-medium text-[#0B1340] dark:text-slate-200">{article.tab}</span>
                                <span aria-hidden="true">·</span>
                                <span>{article.sourceName}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{article.read_time}</span>
                                {readIds.has(article.id) && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#ECFBE5] dark:bg-[#102916] text-[10px] font-bold text-[#2A7D0E] dark:text-[#6BE33A]">
                                    Read
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => openArticle(article)}
                                className="text-left block w-full cursor-pointer group"
                              >
                                <h3 className="font-heading font-bold text-sm sm:text-base text-[#0B1340] dark:text-white group-hover:text-[#2A7D0E] dark:group-hover:text-[#6BE33A] transition-colors leading-snug">
                                  {article.headline}
                                </h3>
                              </button>

                              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                                {article.summary}
                              </p>

                              <div className="flex items-center justify-between gap-3 pt-1">
                                <span className="text-xs text-slate-400 tabular-nums">
                                  {formatRelativeDate(article.publishedAt)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openArticle(article)}
                                  className={`inline-flex items-center gap-1 text-xs font-bold cursor-pointer whitespace-nowrap ${
                                    article.action_text === 'Apply Now'
                                      ? 'text-[#2A7D0E] dark:text-[#6BE33A] hover:underline'
                                      : 'text-[#0B1340] dark:text-[#6BE33A] hover:text-[#2A7D0E]'
                                  }`}
                                >
                                  <span>{article.action_text}</span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => openArticle(article)}
                              aria-label={`Open ${article.headline}`}
                              className="w-24 h-20 sm:w-32 sm:h-24 rounded-2xl overflow-hidden bg-[#0B1340] shrink-0 cursor-pointer border border-slate-200 dark:border-[#1E2E7A]"
                            >
                              <NewsThumbnail
                                imageUrl={article.imageUrl}
                                alt={article.headline}
                                tab={article.tab}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>

                    {compactArticles.length > compactVisibleCount && (
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() =>
                            setCompactVisibleCount((c) => c + SUPABASE_PAGE_SIZE)
                          }
                          className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs transition cursor-pointer"
                        >
                          Load More Stories ({compactArticles.length - compactVisibleCount} remaining)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* SECTION 02: GOZYPOLY NEWS (SCHOOL ADMIN ONLY) */
        <div
          id="news-panel-gozypoly"
          role="tabpanel"
          aria-labelledby="news-tab-gozypoly"
          data-testid="gozypoly-news-panel"
          className="space-y-5"
        >
          {/* Official Church Admin Notice Banner */}
          <div className="rounded-2xl bg-[#EEF2FB] dark:bg-[#0B1340] border border-[#C6D2EC] dark:border-[#1E2E7A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#0B1340] dark:bg-[#14205C] text-[#4CC417] flex items-center justify-center shrink-0 border border-[#4CC417]/30">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white">
                  Official Wordspring News (Church Admin Only)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Every bulletin in this section is uploaded directly by verified Wordspring Church Administration accounts. Member posts and external ads do not appear here.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#14205C] border border-[#B9EAA5] dark:border-[#4CC417]/40 text-[11px] font-extrabold text-[#2A7D0E] dark:text-[#6BE33A] whitespace-nowrap shrink-0">
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Wordspring Verified</span>
            </span>
          </div>

          {/* Wordspring News Category Filter Tabs */}
          <div className="border-b border-slate-200 dark:border-[#1E2E7A]">
            <div
              role="tablist"
              aria-label="Wordspring news categories"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2"
            >
              {GOZYPOLY_NEWS_CATEGORIES.map((category) => {
                const isActive = activeGozypolyCategory === category;
                const count = gozypolyCategoryCounts[category] || 0;
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveGozypolyCategory(category)}
                    className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      isActive
                        ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
                        : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-slate-200 hover:bg-[#E1E9F8] dark:hover:bg-[#1B2B78]'
                    }`}
                  >
                    {getNewsCategoryDisplayLabel(category)} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {gozypolyError && (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-medium text-red-800 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{gozypolyError}</span>
              {onRefreshGozypolyNews && (
                <button
                  type="button"
                  onClick={onRefreshGozypolyNews}
                  className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-bold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {isGozypolyLoading && gozypolyNews.length === 0 ? (
            <div className="space-y-4">
              <div className="h-36 rounded-3xl bg-slate-200/80 dark:bg-[#14205C]/70 animate-pulse" />
              <div className="h-32 rounded-2xl bg-slate-200/70 dark:bg-[#14205C]/50 animate-pulse" />
            </div>
          ) : visibleGozypolyNews.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-white dark:bg-[#0B1340] border border-slate-200 dark:border-[#1E2E7A] space-y-3">
              <GraduationCap className="w-10 h-10 text-[#2A7D0E] dark:text-[#4CC417] mx-auto" />
              <h2 className="font-heading font-bold text-base text-[#0B1340] dark:text-white">
                {activeGozypolyCategory === 'All'
                  ? 'No Wordspring Church Admin news published yet'
                  : `No ${getNewsCategoryDisplayLabel(activeGozypolyCategory)} bulletins yet`}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                Official church announcements, sermon schedules, cell directives, and upcoming programs uploaded by Church Admin will appear here immediately.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                {activeGozypolyCategory !== 'All' && (
                  <button
                    type="button"
                    onClick={() => setActiveGozypolyCategory('All')}
                    className="px-4 py-2 rounded-xl bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] text-xs font-bold cursor-pointer"
                  >
                    View All Bulletins
                  </button>
                )}
                {onRefreshGozypolyNews && (
                  <button
                    type="button"
                    onClick={onRefreshGozypolyNews}
                    className="px-4 py-2 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#E1E9F8] dark:hover:bg-[#1B2B78] text-[#0B1340] dark:text-slate-100 text-xs font-bold cursor-pointer"
                  >
                    Check Again
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleGozypolyNews.map((item) => {
                const optimizedVideo = item.mediaUrl
                  ? optimizeCloudinaryVideoUrl(item.mediaUrl)
                  : '';
                const videoPoster = item.mediaUrl
                  ? getCloudinaryVideoPosterUrl(item.mediaUrl)
                  : undefined;

                return (
                  <article
                    key={item.id}
                    className={`bg-white dark:bg-[#0B1340] rounded-3xl border overflow-hidden shadow-2xs transition ${
                      item.isPinned
                        ? 'border-[#4CC417] ring-1 ring-[#4CC417]/35'
                        : 'border-slate-200 dark:border-[#1E2E7A] hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/50'
                    }`}
                  >
                    <div className="p-5 sm:p-6 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.isPinned && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B1340] text-[#6BE33A] text-[10px] font-extrabold uppercase tracking-wider">
                              <Pin className="w-3 h-3 text-[#4CC417]" />
                              <span>Pinned Notice</span>
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wider ${getGozypolyCategoryTone(
                              item.category
                            )}`}
                          >
                            {getNewsCategoryDisplayLabel(item.category)}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ECFBE5] dark:bg-[#102916] text-[#2A7D0E] dark:text-[#6BE33A] text-[10px] font-bold">
                            <ShieldCheck className="w-3 h-3" />
                            <span>Church Admin</span>
                          </span>
                          {readIds.has(String(item.id)) && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#14205C] text-[10px] font-bold text-slate-600 dark:text-slate-300">
                              Read
                            </span>
                          )}
                        </div>

                        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatRelativeDate(item.publishedAt)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openBulletin(item)}
                        className="text-left block w-full cursor-pointer group"
                      >
                        <h3 className="font-heading font-extrabold text-base sm:text-lg text-[#0B1340] dark:text-white group-hover:text-[#2A7D0E] dark:group-hover:text-[#6BE33A] transition-colors leading-snug">
                          {item.title}
                        </h3>
                      </button>

                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line line-clamp-4">
                        {item.body}
                      </p>

                      {optimizedVideo && (
                        <div className="rounded-2xl overflow-hidden bg-[#060A24] border border-slate-200 dark:border-[#1E2E7A]">
                          <div className="px-3 py-1.5 bg-[#0B1340] text-slate-200 text-[11px] font-semibold flex items-center gap-1.5">
                            <Video className="w-3.5 h-3.5 text-[#4CC417]" />
                            <span>Official Church Video Attachment</span>
                          </div>
                          <video
                            src={optimizedVideo}
                            poster={videoPoster}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full max-h-80 object-contain bg-black"
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          Uploaded by{' '}
                          <strong className="text-[#0B1340] dark:text-slate-200">
                            {item.authorName || 'Church Administration'}
                          </strong>
                        </span>

                        <button
                          type="button"
                          onClick={() => openBulletin(item)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B1340] hover:bg-[#14205C] text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <span>Read Full Bulletin</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#4CC417]" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}

              {hasMoreGozypoly && onLoadMoreGozypoly && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={isLoadingMoreGozypoly}
                    onClick={onLoadMoreGozypoly}
                    className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 shadow-2xs transition cursor-pointer disabled:opacity-60"
                  >
                    {isLoadingMoreGozypoly ? 'Loading more bulletins...' : 'Load More Wordspring News'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Educational Article Reader & Action Modal */}
      {selectedArticle && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="news-reader-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedArticle(null)}
        >
          <div
            className="bg-white dark:bg-[#0B1340] w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-slate-200 dark:border-[#1E2E7A] max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E2E7A] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded font-extrabold text-[10px] uppercase tracking-wider shrink-0 ${getBadgeTone(
                    selectedArticle.badge
                  )}`}
                >
                  {selectedArticle.badge}
                </span>
                <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">{selectedArticle.tab}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums shrink-0">{selectedArticle.read_time}</span>
              </div>
              <button
                type="button"
                aria-label="Close article reader"
                onClick={() => setSelectedArticle(null)}
                className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-[#14205C] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              {selectedArticle.imageUrl && (
                <div className="aspect-16/9 rounded-2xl overflow-hidden bg-[#060A24] border border-slate-200 dark:border-[#24368A]">
                  <NewsThumbnail
                    imageUrl={selectedArticle.imageUrl}
                    alt={selectedArticle.headline}
                    tab={selectedArticle.tab}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <h2
                id="news-reader-title"
                className="font-heading font-extrabold text-lg sm:text-xl text-slate-900 dark:text-slate-100 leading-snug"
              >
                {selectedArticle.headline}
              </h2>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{selectedArticle.sourceName}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {new Date(selectedArticle.publishedAt).toLocaleString('en-NG', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{selectedArticle.summary}</p>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-[#1E2E7A] bg-[#F4F6FB] dark:bg-[#080E30] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedArticle(null)}
                className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-[#1D2B6F] cursor-pointer"
              >
                Close
              </button>
              <a
                href={selectedArticle.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold transition ${
                  selectedArticle.action_text === 'Apply Now'
                    ? 'bg-[#4CC417] hover:bg-[#41AA13] text-[#0B1340] font-extrabold'
                    : 'bg-[#0B1340] hover:bg-[#14205C] text-white'
                }`}
              >
                <span>
                  {selectedArticle.action_text === 'Apply Now'
                    ? 'Apply Now on Portal'
                    : 'Read Full News'}
                </span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Gozypoly School Admin Bulletin Reader Modal */}
      {selectedBulletin && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gozypoly-bulletin-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedBulletin(null)}
        >
          <div
            className="bg-white dark:bg-[#0B1340] w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-slate-200 dark:border-[#1E2E7A] max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1E2E7A] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0 flex-wrap">
                {selectedBulletin.isPinned && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] font-extrabold text-[10px] uppercase tracking-wider shrink-0">
                    <Pin className="w-3 h-3" />
                    <span>Pinned</span>
                  </span>
                )}
                <span
                  className={`px-2 py-0.5 rounded border font-extrabold text-[10px] uppercase tracking-wider shrink-0 ${getGozypolyCategoryTone(
                    selectedBulletin.category
                  )}`}
                >
                  {getNewsCategoryDisplayLabel(selectedBulletin.category)}
                </span>
                <span className="inline-flex items-center gap-1 text-[#2A7D0E] dark:text-[#6BE33A] font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Church Admin</span>
                </span>
              </div>
              <button
                type="button"
                aria-label="Close bulletin reader"
                onClick={() => setSelectedBulletin(null)}
                className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 dark:hover:bg-[#14205C] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              <h2
                id="gozypoly-bulletin-title"
                className="font-heading font-extrabold text-lg sm:text-xl text-[#0B1340] dark:text-white leading-snug"
              >
                {selectedBulletin.title}
              </h2>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {selectedBulletin.authorName || 'Church Administration'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {new Date(selectedBulletin.publishedAt).toLocaleString('en-NG', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
              </div>

              {selectedBulletin.mediaUrl && (
                <div className="rounded-2xl overflow-hidden bg-[#060A24] border border-slate-200 dark:border-[#24368A]">
                  <video
                    src={optimizeCloudinaryVideoUrl(selectedBulletin.mediaUrl)}
                    poster={getCloudinaryVideoPosterUrl(selectedBulletin.mediaUrl)}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-80 object-contain bg-black"
                  />
                </div>
              )}

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {selectedBulletin.body}
              </p>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 dark:border-[#1E2E7A] bg-[#F4F6FB] dark:bg-[#080E30] flex items-center justify-end">
              <button
                type="button"
                onClick={() => setSelectedBulletin(null)}
                className="px-5 py-2.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] text-white text-xs font-bold cursor-pointer"
              >
                Done Reading
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
