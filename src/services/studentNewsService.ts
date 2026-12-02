import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type StudentNewsTab =
  | 'For You'
  | 'Church News'
  | 'Conferences & Revival'
  | 'Missions & Grants'
  | 'Sermons & Faith';

export type StudentNewsCardStyle = 'banner' | 'compact';

export type StudentNewsBadge =
  | 'BREAKING'
  | 'APPLY NOW'
  | 'OUTREACH'
  | 'CHURCH'
  | 'UPDATE';

export type StudentNewsActionText = 'Apply Now' | 'Read Full News';

export interface IncomingNewsArticle {
  id: string;
  title: string;
  description: string;
  content?: string;
  url: string;
  imageUrl: string | null;
  sourceName: string;
  publishedAt: string;
  provider: 'newsdata' | 'gnews' | 'worldnews' | 'rss';
}

export interface ChiefEditorAnalysisResult {
  relevant: boolean;
  tab?: StudentNewsTab;
  card_style?: StudentNewsCardStyle;
  badge?: StudentNewsBadge;
  headline?: string;
  summary?: string;
  action_text?: StudentNewsActionText;
  read_time?: string;
}

export interface CuratedStudentNewsArticle {
  id: string;
  url: string;
  imageUrl: string | null;
  sourceName: string;
  publishedAt: string;
  provider: 'newsdata' | 'gnews' | 'worldnews' | 'rss';
  analyzedBy: 'gemini' | 'editor-rules';
  relevant: true;
  tab: StudentNewsTab;
  card_style: StudentNewsCardStyle;
  badge: StudentNewsBadge;
  headline: string;
  summary: string;
  action_text: StudentNewsActionText;
  read_time: string;
  originalTitle: string;
}

export interface StudentNewsFeedResponse {
  articles: CuratedStudentNewsArticle[];
  lastUpdated: string;
  totalFetched: number;
  totalRelevant: number;
  analyzerMode: 'gemini' | 'editor-rules' | 'mixed';
  sourcesStatus: {
    newsdata: number;
    gnews: number;
    worldnews: number;
    rss?: number;
  };
}

const VALID_TABS: readonly StudentNewsTab[] = [
  'For You',
  'Church News',
  'Conferences & Revival',
  'Missions & Grants',
  'Sermons & Faith',
];

const VALID_BADGES: readonly StudentNewsBadge[] = [
  'BREAKING',
  'APPLY NOW',
  'OUTREACH',
  'CHURCH',
  'UPDATE',
];

export function isUsableApiKey(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (
    upper.startsWith('MY_') ||
    upper === 'YOUR_GEMINI_API_KEY' ||
    upper.includes('PLACEHOLDER')
  ) {
    return false;
  }
  return true;
}

export function buildChiefNewsEditorPrompt(article: {
  title: string;
  description: string;
}): string {
  return `You are the Chief Church News Editor for Wordspring Global Assembly's Spring Market community portal.
Analyze the incoming news article and determine if it is strictly about church, Christian ministry, faith, gospel, or church-led community news.

INCLUSION CRITERIA:
- INCLUDE ONLY: Christian churches, church assemblies, Wordspring or partner ministries, worship services, revivals, crusades, conventions, sermons, Bible/discipleship teachings, pastors/clergy updates, Christian youth/family fellowships, gospel music ministry, church-led charity/welfare/missions, and Christian outreach or church grants.
- EXCLUDE EVERYTHING ELSE: Secular politics, elections, football/sports, celebrity gossip, secular university/ASUU/JAMB/NYSC/NELFUND stories, business/crypto, weather/climate, and unrelated crime.

ARTICLE TO ANALYZE:
Title: ${article.title}
Description: ${article.description}

OUTPUT FORMAT (Return ONLY valid JSON):
If not church/Christian related, return: {"relevant": false}

If church/Christian related, return:
{
  "relevant": true,
  "tab": "For You" | "Church News" | "Conferences & Revival" | "Missions & Grants" | "Sermons & Faith",
  "card_style": "banner" (use for major church conferences, revivals, breaking church notices, or mission outreaches) OR "compact" (use for standard daily church updates),
  "badge": "BREAKING" | "APPLY NOW" | "OUTREACH" | "CHURCH" | "UPDATE",
  "headline": "Clear, uplifting church news headline (max 85 characters)",
  "summary": "Clear 2-sentence summary explaining the church news, program, or ministry update.",
  "action_text": "Apply Now" (if church grant/missions volunteer/registration) OR "Read Full News" (if news),
  "read_time": "2 min read"
}`;
}

export function stripInvisibleAndCleanWhitespace(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncateHeadline(raw: string, maxLen = 85): string {
  const clean = stripInvisibleAndCleanWhitespace(raw);
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

export function formatTwoSentenceSummary(
  description: string,
  fallbackTitle: string,
  fullContent?: string
): string {
  const cleanSource = (raw: string) =>
    raw
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s*The post\s+.+?\s+appeared first on\s+.+$/i, '')
      .replace(/\[…\]|\[\.\.\.\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  let clean = cleanSource(description);
  const cleanedFull = fullContent ? cleanSource(fullContent) : '';
  if (
    cleanedFull.length > clean.length + 25 &&
    !cleanedFull.toLowerCase().includes('only available in paid plans')
  ) {
    clean = cleanedFull;
  }

  if (!clean) {
    const cleanTitle = fallbackTitle.trim();
    const punctuatedTitle = /[.!?…]$/.test(cleanTitle) ? cleanTitle : `${cleanTitle}.`;
    return `${punctuatedTitle} Open the full report for verified church and ministry details.`;
  }

  // If the wire truncated mid-word or mid-sentence without terminal punctuation, strip incomplete trailing token
  if (!/[.!?…]$/.test(clean) && clean.length > 60) {
    const trimmedTrailingWord = clean.replace(/\s+\S*$/, '').trim();
    if (trimmedTrailingWord.length > 40) {
      clean = `${trimmedTrailingWord}…`;
    }
  }

  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);
  if (sentences.length >= 2) {
    const combinedTwo = `${sentences[0]} ${sentences[1]}`;
    if (combinedTwo.length <= 300) return combinedTwo;
    const clipped = combinedTwo.slice(0, 297).replace(/\s+\S*$/, '').trim();
    return /[.!?…]$/.test(clipped) ? clipped : `${clipped}…`;
  }
  const first = (sentences[0] || clean.slice(0, 220)).replace(/\.{2,}$/, '.');
  const punctuated = /[.!?…]$/.test(first) ? first : `${first}.`;
  const isOpportunity = /\b(grant|outreach|mission|volunteer|register|registration|apply|fellowship)\b/i.test(
    `${fallbackTitle} ${clean}`
  );
  return isOpportunity
    ? `${punctuated} Tap Apply Now for full participation and ministry registration details.`
    : `${punctuated} Open to read the complete church and ministry report.`;
}

export function estimateReadTime(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.min(6, Math.ceil(words / 180) + 1));
  return `${minutes} min read`;
}

const CHURCH_CORE_SIGNALS =
  /\b(church|churches|christian|christianity|christ\b|jesus|gospel|pastor|pastors|reverend|bishop|apostle|evangelist|deacon|wordspring|parish|cathedral|chapel|congregation|sermon|devotional|worship|praise night|revival|crusade|bible|scripture|prayer|fasting|tithe|missions|missionary|evangelism|discipleship|choir|diocese|synod|rccg|winners chapel|living faith|mountain of fire|mfm|dunamis|redeemed christian|christ embassy|pentecostal|anglican|anglicanism|catholic|baptist|methodist|presbyterian|ecwa|christian association|can\b|believers|kingdom of god|holy spirit|sunday service|communion|baptism|altar|pulpit|(?:christian|church|gospel|bible|prayer|worship|faith|youth|campus|women(?:'s)?|men(?:'s)?|music|pastoral|evangelistic|deliverance|healing|teaching|wordspring)\s+(?:ministry|ministries|fellowship)|(?:fellowship\s+of\s+(?:christian|believers|churches)))\b/i;

const CHURCH_CONFERENCE_SIGNALS =
  /\b(revival|crusade|convention|conference|camp meeting|worship night|praise night|vigil|retreat|holy ghost service|shiloh|experience lagos|youth camp|faith summit|prayer summit|anniversary service|harvest thanksgiving)\b/i;

const CHURCH_MISSIONS_GRANTS_SIGNALS =
  /\b(mission|missions|missionary|outreach|charity|welfare|food bank|relief|humanitarian|christian grant|church scholarship|seminary scholarship|theological grant|volunteer|evangelism|orphanage|widows|medical mission)\b/i;

const CHURCH_SERMON_FAITH_SIGNALS =
  /\b(sermon|devotional|bible study|scripture|teaching|preaching|homily|sunday school|discipleship|testimony|prayer guide|fasting|holy communion|faith lesson)\b/i;

const NON_CHURCH_EXCLUDE_PATTERNS: RegExp[] = [
  /\b(super eagles|afcon|premier league|champions league|chelsea|arsenal|manchester|la liga|fifa|world cup|nba|tennis|boxing|football match|goal scorer|coach sacked)\b/i,
  /\b(bbnaija|big brother naija|nollywood|celebrity|wizkid|davido|burna boy|tiwa savage|red carpet|divorce|baby mama|reality tv|hollywood|oscars)\b/i,
  /\b(super el nino|climate scientists|wildfire|tsunami|crypto|bitcoin|stock market|forex)\b/i,
  /\b(asuu|nasu|ssanu|asup|nelfund|student loan|jamb|utme|post-utme|nysc|corps member|orientation camp|nursery school|kindergarten|bece|jss\s*\d)\b/i,
  /\b(kidnapped businessman|armed robbery gang|efcc arraigns governor|senate plenary|national assembly passes bill|pdp crisis|apc chairmanship|party primaries|governorship)\b/i,
  /\b(interior ministry|agric ministry|agriculture ministry|ministry of (?:interior|finance|health|education|defence|defense|works|foreign|justice|information|power|transport|aviation|environment|youth|sports|labour|labor|trade|industry|petroleum|communications|science|technology|housing|water|lands|agriculture)|federal ministry|state ministry|prime minister|cabinet minister|senior fellowship|research fellowship|postdoctoral fellowship|uneca|confers fellowship|command and control centre|vendor deals)\b/i,
];

const STRONG_CHURCH_OVERRIDE_SIGNALS =
  /\b(church|churches|pastor|pastors|christian|christianity|gospel|parish|cathedral|chapel|wordspring|diocese|synod|revival|crusade|sermon|bible|anglican|catholic|baptist|methodist|pentecostal|rccg|dunamis)\b/i;

export function isChurchRelatedText(text: string): boolean {
  const normalized = (text || '').trim();
  if (!normalized) return false;
  if (
    NON_CHURCH_EXCLUDE_PATTERNS.some((rx) => rx.test(normalized)) &&
    !STRONG_CHURCH_OVERRIDE_SIGNALS.test(normalized)
  ) {
    return false;
  }
  return CHURCH_CORE_SIGNALS.test(normalized);
}

/**
 * Validates and normalizes JSON returned by Gemini (or rule classifier),
 * guaranteeing only church/Christian-relevant items enter the feed.
 */
export function normalizeChiefEditorDecision(
  rawJson: unknown,
  article: { title: string; description: string; content?: string }
): ChiefEditorAnalysisResult {
  if (!rawJson || typeof rawJson !== 'object') {
    return { relevant: false };
  }
  const obj = rawJson as Record<string, unknown>;
  if (obj.relevant !== true) {
    return { relevant: false };
  }

  const combinedText = `${article.title} ${article.description}`.toLowerCase();
  if (!isChurchRelatedText(combinedText)) {
    return { relevant: false };
  }

  const tab = VALID_TABS.includes(obj.tab as StudentNewsTab)
    ? (obj.tab as StudentNewsTab)
    : 'For You';

  const isMajorChurchEvent =
    tab === 'Conferences & Revival' ||
    tab === 'Missions & Grants' ||
    CHURCH_CONFERENCE_SIGNALS.test(combinedText);
  const isUrgentChurchNotice =
    /\b(breaking|urgent|alert|dedication|anniversary|convocation|ordination|synod|consecration)\b/i.test(
      combinedText
    );

  const card_style: StudentNewsCardStyle =
    obj.card_style === 'banner' || isMajorChurchEvent || isUrgentChurchNotice
      ? 'banner'
      : 'compact';
  let badge = VALID_BADGES.includes(obj.badge as StudentNewsBadge)
    ? (obj.badge as StudentNewsBadge)
    : 'CHURCH';
  let action_text: StudentNewsActionText =
    obj.action_text === 'Apply Now' ? 'Apply Now' : 'Read Full News';

  if (tab === 'Missions & Grants') {
    action_text = /\b(apply|register|volunteer|portal|grant|scholarship)\b/i.test(combinedText)
      ? 'Apply Now'
      : 'Read Full News';
    if (badge === 'UPDATE' || badge === 'CHURCH') {
      badge = action_text === 'Apply Now' ? 'APPLY NOW' : 'OUTREACH';
    }
  } else if (isUrgentChurchNotice && badge !== 'BREAKING') {
    badge = 'BREAKING';
  }

  const rawHeadline =
    typeof obj.headline === 'string' && obj.headline.trim()
      ? obj.headline
      : article.title;
  const headline = truncateHeadline(rawHeadline, 85);

  const rawSummary =
    typeof obj.summary === 'string' && obj.summary.trim().length > 20
      ? obj.summary.replace(/\s+/g, ' ').trim()
      : formatTwoSentenceSummary(article.description, article.title, article.content);

  const read_time =
    typeof obj.read_time === 'string' && /^\d+\s*min read$/i.test(obj.read_time.trim())
      ? obj.read_time.trim().toLowerCase()
      : estimateReadTime(`${article.title} ${article.description} ${article.content || ''}`);

  return {
    relevant: true,
    tab,
    card_style,
    badge,
    headline,
    summary: rawSummary,
    action_text,
    read_time,
  };
}

/**
 * Deterministic Church & Ministry News Editor classifier used as high-precision filter
 * and offline/fallback analyzer so only church-related articles are admitted.
 */
export function classifyArticleWithRules(article: {
  title: string;
  description: string;
  content?: string;
}): ChiefEditorAnalysisResult {
  const title = (article.title || '').trim();
  const description = (article.description || '').trim();
  const combined = `${title} ${description}`.toLowerCase();

  if (!isChurchRelatedText(combined)) {
    return { relevant: false };
  }

  // Exclude purely electoral stories that merely mention a church visit in passing
  const isPureElectoralPolitics =
    /\b(2027 candidates|endorse.*president|governorship|senatorial|party primaries|defection|ballot|apc|pdp|lp candidate)\b/i.test(
      combined
    ) && !/\b(sermon|worship|revival|crusade|synod|missions|outreach|pastoral|ordination|fellowship)\b/i.test(combined);

  if (isPureElectoralPolitics) {
    return { relevant: false };
  }

  const isBreakingOrMajor =
    /\b(breaking|urgent|dedication|ordination|consecration|synod|communique|vigil|revival|crusade|convention|outreach|anniversary|statement)\b/i.test(
      combined
    );

  let tab: StudentNewsTab = 'Church News';
  let badge: StudentNewsBadge = isBreakingOrMajor ? 'BREAKING' : 'CHURCH';
  let card_style: StudentNewsCardStyle = isBreakingOrMajor ? 'banner' : 'compact';
  let action_text: StudentNewsActionText = 'Read Full News';

  if (CHURCH_MISSIONS_GRANTS_SIGNALS.test(combined)) {
    tab = 'Missions & Grants';
    const hasApplySignal = /\b(apply|open|deadline|portal|register|volunteer|scholarship|grant)\b/i.test(
      combined
    );
    badge = hasApplySignal ? 'APPLY NOW' : 'OUTREACH';
    card_style = 'banner';
    action_text = hasApplySignal ? 'Apply Now' : 'Read Full News';
  } else if (CHURCH_CONFERENCE_SIGNALS.test(combined)) {
    tab = 'Conferences & Revival';
    badge = /\b(register|registration|tickets|join|open)\b/i.test(combined)
      ? 'APPLY NOW'
      : isBreakingOrMajor
        ? 'BREAKING'
        : 'CHURCH';
    card_style = 'banner';
    action_text = /\b(register|registration|apply)\b/i.test(combined)
      ? 'Apply Now'
      : 'Read Full News';
  } else if (CHURCH_SERMON_FAITH_SIGNALS.test(combined)) {
    tab = 'Sermons & Faith';
    badge = isBreakingOrMajor ? 'BREAKING' : 'UPDATE';
    card_style = isBreakingOrMajor ? 'banner' : 'compact';
    action_text = 'Read Full News';
  } else {
    tab = 'Church News';
    badge = isBreakingOrMajor ? 'BREAKING' : 'CHURCH';
    card_style = isBreakingOrMajor ? 'banner' : 'compact';
    action_text = 'Read Full News';
  }

  return {
    relevant: true,
    tab,
    card_style,
    badge,
    headline: truncateHeadline(title, 85),
    summary: formatTwoSentenceSummary(description, title, article.content),
    action_text,
    read_time: estimateReadTime(`${title} ${description} ${article.content || ''}`),
  };
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'to', 'at', 'on', 'for', 'and', 'or', 'how', 'as', 'by', 'is',
  'are', 'was', 'were', 'with', 'from', 'that', 'this', 'my', 'i', 'out', 'over', 'into',
]);

function extractContentTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

export function areArticlesSyndicatedDuplicates(
  a: { title: string; description?: string },
  b: { title: string; description?: string }
): boolean {
  const titleTokensA = extractContentTokens(a.title);
  const titleTokensB = extractContentTokens(b.title);
  if (titleTokensA.length > 0 && titleTokensB.length > 0) {
    const titleSetB = new Set(titleTokensB);
    const titleOverlap = titleTokensA.filter((t) => titleSetB.has(t)).length;
    const minTitleLen = Math.min(titleTokensA.length, titleTokensB.length);
    if (
      (titleOverlap >= 4 && titleOverlap / minTitleLen >= 0.5) ||
      (titleOverlap >= 3 && minTitleLen <= 6 && titleOverlap / minTitleLen >= 0.5)
    ) {
      return true;
    }
  }

  const bodyTokensA = Array.from(
    new Set(extractContentTokens(`${a.title} ${a.description || ''}`))
  );
  const bodyTokensB = new Set(extractContentTokens(`${b.title} ${b.description || ''}`));
  const sharedBodyTokens = bodyTokensA.filter((t) => bodyTokensB.has(t));
  if (sharedBodyTokens.length >= 6) {
    return true;
  }

  return false;
}

function getArticleDedupKey(title: string, url: string): string {
  const cleanUrl = url.split('?')[0].trim().toLowerCase();
  const normTitle = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 70);
  return `${cleanUrl}::${normTitle}`;
}

function getTitleSimilarityKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .slice(0, 7)
    .join(' ');
}

function extractArticleId(url: string, title: string): string {
  return crypto
    .createHash('sha1')
    .update(`${url}|${title}`)
    .digest('hex')
    .slice(0, 14);
}

async function fetchNewsDataArticles(apiKey: string): Promise<IncomingNewsArticle[]> {
  const urls = [
    `https://newsdata.io/api/1/latest?apikey=${encodeURIComponent(apiKey)}&country=ng&q=${encodeURIComponent(
      'church OR Christian OR gospel OR pastor OR "Christian ministry" OR "Christian fellowship"'
    )}&language=en`,
    `https://newsdata.io/api/1/latest?apikey=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(
      '"Christian ministry" OR "church conference" OR "gospel revival" OR "Christian outreach"'
    )}&language=en`,
  ];

  const responses = await Promise.allSettled(
    urls.map(async (u) => {
      const res = await fetch(u, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return [];
      const data: any = await res.json().catch(() => null);
      return Array.isArray(data?.results) ? data.results : [];
    })
  );

  const items: IncomingNewsArticle[] = [];
  for (const r of responses) {
    if (r.status !== 'fulfilled') continue;
    for (const raw of r.value) {
      const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
      const link = typeof raw?.link === 'string' ? raw.link.trim() : '';
      if (!title || !link) continue;
      items.push({
        id: extractArticleId(link, title),
        title,
        description:
          (typeof raw?.description === 'string' && raw.description.trim()) ||
          (typeof raw?.content === 'string' && raw.content.trim()) ||
          title,
        content: typeof raw?.content === 'string' ? raw.content : undefined,
        url: link,
        imageUrl: typeof raw?.image_url === 'string' && raw.image_url.startsWith('http')
          ? raw.image_url
          : null,
        sourceName:
          typeof raw?.source_name === 'string' && raw.source_name.trim()
            ? raw.source_name.trim()
            : typeof raw?.source_id === 'string' && raw.source_id.trim()
              ? raw.source_id.trim()
              : 'Church News Wire',
        publishedAt: raw?.pubDate ? new Date(raw.pubDate).toISOString() : new Date().toISOString(),
        provider: 'newsdata',
      });
    }
  }
  return items;
}

async function fetchGNewsArticles(apiKey: string): Promise<IncomingNewsArticle[]> {
  const query = '(church OR Christian OR Christianity OR gospel OR pastor) AND (faith OR worship OR sermon OR conference OR revival OR outreach)';
  const endpoint = `https://gnews.io/api/v4/search?q=${encodeURIComponent(
    query
  )}&lang=en&max=10&apikey=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const data: any = await res.json().catch(() => null);
    if (!Array.isArray(data?.articles)) return [];
    return data.articles
      .filter((raw: any) => raw?.title && raw?.url)
      .map((raw: any) => ({
        id: extractArticleId(String(raw.url), String(raw.title)),
        title: String(raw.title).trim(),
        description: String(raw.description || raw.content || raw.title).trim(),
        content: typeof raw.content === 'string' ? raw.content : undefined,
        url: String(raw.url).trim(),
        imageUrl:
          typeof raw.image === 'string' && raw.image.startsWith('http') ? raw.image : null,
        sourceName: String(raw.source?.name || 'GNews').trim(),
        publishedAt: raw.publishedAt ? new Date(raw.publishedAt).toISOString() : new Date().toISOString(),
        provider: 'gnews' as const,
      }));
  } catch {
    return [];
  }
}

async function fetchWorldNewsArticles(apiKey: string): Promise<IncomingNewsArticle[]> {
  const endpoints = [
    `https://api.worldnewsapi.com/search-news?text=${encodeURIComponent(
      'Nigeria church OR Christian ministry OR gospel revival OR pastor'
    )}&language=en&number=10`,
    `https://api.worldnewsapi.com/search-news?text=${encodeURIComponent(
      'Christian fellowship OR church conference OR gospel outreach OR missions'
    )}&language=en&number=10`,
  ];

  const responses = await Promise.allSettled(
    endpoints.map(async (endpoint) => {
      const res = await fetch(endpoint, {
        headers: { 'x-api-key': apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const data: any = await res.json().catch(() => null);
      return Array.isArray(data?.news) ? data.news : [];
    })
  );

  const items: IncomingNewsArticle[] = [];
  for (const r of responses) {
    if (r.status !== 'fulfilled') continue;
    for (const raw of r.value) {
      const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
      const url = typeof raw?.url === 'string' ? raw.url.trim() : '';
      if (!title || !url) continue;
      let hostLabel = 'WorldNews';
      try {
        hostLabel = new URL(url).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      const rawText = typeof raw?.text === 'string' ? raw.text.trim() : '';
      const summaryText =
        (typeof raw?.summary === 'string' && raw.summary.trim()) ||
        rawText.slice(0, 380) ||
        title;
      items.push({
        id: extractArticleId(url, title),
        title,
        description: summaryText,
        content: rawText || undefined,
        url,
        imageUrl: typeof raw?.image === 'string' && raw.image.startsWith('http') ? raw.image : null,
        sourceName: hostLabel,
        publishedAt: raw?.publish_date
          ? new Date(raw.publish_date).toISOString()
          : new Date().toISOString(),
        provider: 'worldnews',
      });
    }
  }
  return items;
}

function decodeXmlEntities(raw: string): string {
  return stripInvisibleAndCleanWhitespace(
    raw
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner: string) => inner)
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&#(\d+);/g, (_, dec: string) => {
        const code = Number(dec);
        return Number.isFinite(code) ? String.fromCharCode(code) : '';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCharCode(code) : '';
      })
  );
}

function extractXmlTag(block: string, tag: string): string {
  const rx = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(rx);
  return match?.[1] ? decodeXmlEntities(match[1]) : '';
}

function normalizeTextForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRssFeedItems(
  xml: string,
  defaultSourceName = 'Church News Wire'
): IncomingNewsArticle[] {
  const itemBlocks = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const parsed: IncomingNewsArticle[] = [];

  for (const block of itemBlocks) {
    let title = extractXmlTag(block, 'title');
    const url = extractXmlTag(block, 'link');
    if (!title || !url || !url.startsWith('http')) continue;

    const sourceTag = extractXmlTag(block, 'source');
    const sourceName = sourceTag || defaultSourceName;

    if (sourceTag && title.endsWith(` - ${sourceTag}`)) {
      title = title.slice(0, -(` - ${sourceTag}`.length)).trim();
    } else if (sourceTag && title.endsWith(` | ${sourceTag}`)) {
      title = title.slice(0, -(` | ${sourceTag}`.length)).trim();
    }

    const rawDescHtml = extractXmlTag(block, 'description');
    const mediaTagImg =
      block.match(/<media:content[^>]+url=["']([^"']+)["']/i)?.[1] ||
      block.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]+type=["']image\//i)?.[1] ||
      rawDescHtml.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] ||
      null;
    const imageUrl = mediaTagImg && mediaTagImg.startsWith('http') ? mediaTagImg : null;

    let cleanDesc = stripInvisibleAndCleanWhitespace(rawDescHtml.replace(/<[^>]*>/g, ' '));
    const normTitle = normalizeTextForComparison(title);
    const normDesc = normalizeTextForComparison(cleanDesc);
    // Google News RSS descriptions often repeat only the headline + source name
    if (
      !cleanDesc ||
      normDesc === normTitle ||
      (normTitle.length > 20 &&
        normDesc.startsWith(normTitle.slice(0, Math.min(40, normTitle.length))) &&
        cleanDesc.length < title.length + sourceName.length + 25)
    ) {
      cleanDesc = '';
    }

    const pubDateRaw = extractXmlTag(block, 'pubDate');
    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : new Date();
    const publishedAt = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    parsed.push({
      id: extractArticleId(url, title),
      title,
      description: cleanDesc,
      url,
      imageUrl,
      sourceName,
      publishedAt,
      provider: 'rss',
    });
  }

  return parsed;
}

async function fetchNigeriaStudentRssArticles(): Promise<IncomingNewsArticle[]> {
  const feeds: Array<{ url: string; source: string }> = [
    {
      url: 'https://news.google.com/rss/search?q=Nigeria+church+OR+Christian+OR+gospel+OR+pastor+OR+%22Christian+ministry%22&hl=en-NG&gl=NG&ceid=NG:en',
      source: 'Church News Wire',
    },
    {
      url: 'https://news.google.com/rss/search?q=%22Christian+fellowship%22+OR+%22church+conference%22+OR+worship+church+OR+revival+OR+crusade&hl=en-NG&gl=NG&ceid=NG:en',
      source: 'Christian Ministry Wire',
    },
    {
      url: 'https://news.google.com/rss/search?q=%22church+outreach%22+OR+%22Christian+charity%22+OR+%22church+missions%22+OR+%22gospel+sermon%22&hl=en-NG&gl=NG&ceid=NG:en',
      source: 'Faith & Missions Wire',
    },
  ];

  const responses = await Promise.allSettled(
    feeds.map(async (feed) => {
      const res = await fetch(feed.url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; SpringMarketPortal/1.0)',
          Accept: 'application/rss+xml, application/xml, text/xml',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return [];
      const xml = await res.text();
      return parseRssFeedItems(xml, feed.source).slice(0, 20);
    })
  );

  const items: IncomingNewsArticle[] = [];
  for (const r of responses) {
    if (r.status === 'fulfilled') {
      items.push(...r.value);
    }
  }
  return items;
}

export interface GeminiBatchDecisionItem extends ChiefEditorAnalysisResult {
  index: number;
}

export function buildBatchChiefNewsEditorPrompt(
  articles: Array<{ index: number; title: string; description: string }>
): string {
  const serialized = articles
    .map((a) => {
      const cleanDesc = (a.description || '').replace(/\s+/g, ' ').trim().slice(0, 320);
      return `[${a.index}] Title: ${a.title}\nDescription: ${cleanDesc}`;
    })
    .join('\n\n');

  return `You are the Chief Church News Editor for Wordspring Global Assembly's Spring Market community portal.
Analyze each numbered incoming news article below and determine if it is strictly about church, Christian ministry, faith, gospel, or church-led community news.

INCLUSION CRITERIA:
- INCLUDE ONLY: Christian churches, church assemblies, Wordspring or partner ministries, worship services, revivals, crusades, conventions, sermons, Bible/discipleship teachings, pastors/clergy updates, Christian youth/family fellowships, gospel music ministry, church-led charity/welfare/missions, and Christian outreach or church grants.
- EXCLUDE EVERYTHING ELSE: Secular politics, elections, football/sports, celebrity gossip, secular university/ASUU/JAMB/NYSC/NELFUND stories, business/crypto, weather/climate, and unrelated crime.

ARTICLES TO ANALYZE:
${serialized}

OUTPUT FORMAT (Return ONLY a valid JSON array with one entry per article index):
For non-church or irrelevant articles: {"index": <number>, "relevant": false}
For church-related articles:
{
  "index": <number>,
  "relevant": true,
  "tab": "For You" | "Church News" | "Conferences & Revival" | "Missions & Grants" | "Sermons & Faith",
  "card_style": "banner" (use for major church conferences, revivals, breaking church notices, or mission outreaches) OR "compact" (use for standard daily church updates),
  "badge": "BREAKING" | "APPLY NOW" | "OUTREACH" | "CHURCH" | "UPDATE",
  "headline": "Clear, uplifting church news headline (max 85 characters)",
  "summary": "Clear 2-sentence summary explaining the church news, program, or ministry update.",
  "action_text": "Apply Now" (if church grant/missions volunteer/registration) OR "Read Full News" (if news),
  "read_time": "2 min read"
}`;
}

export interface GeminiErrorClassification {
  isQuotaOrRateLimit: boolean;
  isAuthOrConfigError: boolean;
  isTransient: boolean;
  cooldownMs: number;
}

export function classifyGeminiError(err: unknown): GeminiErrorClassification {
  const anyErr = err as { status?: number; statusCode?: number; message?: string; details?: unknown } | null;
  const rawMessage = typeof anyErr?.message === 'string' ? anyErr.message : String(err ?? '');
  const upper = rawMessage.toUpperCase();
  const status = Number(anyErr?.status ?? anyErr?.statusCode ?? 0);

  const isQuotaOrRateLimit =
    status === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('"CODE":429') ||
    upper.includes('QUOTA EXCEEDED') ||
    upper.includes('RATE LIMIT');

  const isAuthOrConfigError =
    status === 400 ||
    status === 401 ||
    status === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('NOT_FOUND');

  // Parse RetryInfo retryDelay such as "84650s" or "60s"
  let parsedDelayMs = 0;
  const delayMatch = rawMessage.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (delayMatch?.[1]) {
    const seconds = Number(delayMatch[1]);
    if (Number.isFinite(seconds) && seconds > 0) {
      // Cap cooldown to 24h max, min 60s
      parsedDelayMs = Math.min(24 * 60 * 60 * 1000, Math.max(60 * 1000, seconds * 1000));
    }
  }

  if (isQuotaOrRateLimit) {
    return {
      isQuotaOrRateLimit: true,
      isAuthOrConfigError: false,
      isTransient: false,
      cooldownMs: parsedDelayMs || 30 * 60 * 1000,
    };
  }

  if (isAuthOrConfigError) {
    return {
      isQuotaOrRateLimit: false,
      isAuthOrConfigError: true,
      isTransient: false,
      cooldownMs: 30 * 60 * 1000,
    };
  }

  const isTransient =
    status >= 500 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('ECONNRESET') ||
    upper.includes('FETCH FAILED');

  return {
    isQuotaOrRateLimit: false,
    isAuthOrConfigError: false,
    isTransient,
    cooldownMs: 2 * 60 * 1000,
  };
}

async function analyzeBatchWithGeminiChiefEditor(
  ai: GoogleGenAI,
  articles: IncomingNewsArticle[]
): Promise<Map<number, ChiefEditorAnalysisResult>> {
  if (articles.length === 0) return new Map();

  const indexed = articles.map((article, index) => ({
    index,
    title: article.title,
    description: article.description,
  }));

  const prompt = buildBatchChiefNewsEditorPrompt(indexed);

  const callModel = (useLiteFallback = false) =>
    ai.models.generateContent({
      model: useLiteFallback ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen',
      contents: prompt,
      config: useLiteFallback
        ? {
            responseMimeType: 'application/json',
          }
        : {
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  index: { type: Type.INTEGER },
                  relevant: { type: Type.BOOLEAN },
                  tab: {
                    type: Type.STRING,
                    enum: ['For You', 'Church News', 'Conferences & Revival', 'Missions & Grants', 'Sermons & Faith'],
                  },
                  card_style: { type: Type.STRING, enum: ['banner', 'compact'] },
                  badge: {
                    type: Type.STRING,
                    enum: ['BREAKING', 'APPLY NOW', 'OUTREACH', 'CHURCH', 'UPDATE'],
                  },
                  headline: { type: Type.STRING },
                  summary: { type: Type.STRING },
                  action_text: { type: Type.STRING, enum: ['Apply Now', 'Read Full News'] },
                  read_time: { type: Type.STRING },
                },
                required: ['index', 'relevant'],
              },
            },
          },
    });

  let response;
  try {
    response = await callModel(false);
  } catch (err) {
    const info = classifyGeminiError(err);
    const anyErr = err as { status?: number; statusCode?: number; message?: string } | null;
    const msgUpper = String(anyErr?.message ?? err ?? '').toUpperCase();
    const status = Number(anyErr?.status ?? anyErr?.statusCode ?? 0);
    const isModelOrSchemaFallback =
      (status === 404 ||
        msgUpper.includes('NOT_FOUND') ||
        (status === 400 && !msgUpper.includes('API_KEY_INVALID'))) &&
      !msgUpper.includes('PERMISSION_DENIED');

    if (isModelOrSchemaFallback) {
      response = await callModel(true);
    } else if (info.isTransient) {
      // Single exponential-backoff retry on transient 5xx/network errors only
      await new Promise((resolve) => setTimeout(resolve, 600));
      response = await callModel(false);
    } else {
      throw err;
    }
  }

  const rawText = (response.text ?? '[]')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed: unknown = JSON.parse(rawText || '[]');
  const results = new Map<number, ChiefEditorAnalysisResult>();

  if (!Array.isArray(parsed)) {
    return results;
  }

  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const idx = Number((item as Record<string, unknown>).index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= articles.length) continue;
    results.set(idx, normalizeChiefEditorDecision(item, articles[idx]));
  }

  return results;
}

// Persistent server-side cache (30 minutes TTL), Gemini decision memo & quota circuit breaker
const CACHE_TTL_MS = 30 * 60 * 1000;
let cachedFeed: { data: StudentNewsFeedResponse; expiresAt: number } | null = null;
let inFlightFeedPromise: Promise<StudentNewsFeedResponse> | null = null;
let geminiCooldownUntil = 0;
let hasLoggedGeminiCooldown = false;

const geminiArticleMemo = new Map<string, ChiefEditorAnalysisResult>();

export function getGeminiEditorCooldownStatus() {
  const remainingMs = Math.max(0, geminiCooldownUntil - Date.now());
  return {
    inCooldown: remainingMs > 0,
    cooldownUntil: geminiCooldownUntil,
    remainingMs,
  };
}

export function resetStudentNewsServiceStateForTest() {
  cachedFeed = null;
  inFlightFeedPromise = null;
  geminiCooldownUntil = 0;
  hasLoggedGeminiCooldown = false;
  geminiArticleMemo.clear();
}

export interface CuratedFeedDeps {
  fetchArticles?: () => Promise<{
    ndArticles: IncomingNewsArticle[];
    gnArticles: IncomingNewsArticle[];
    wnArticles: IncomingNewsArticle[];
    rssArticles?: IncomingNewsArticle[];
  }>;
  analyzeBatch?: (articles: IncomingNewsArticle[]) => Promise<Map<number, ChiefEditorAnalysisResult>>;
  geminiApiKey?: string;
}

/**
 * Fetches live articles from NewsData.io, GNews, WorldNews API, and public Nigerian Education RSS feeds,
 * passes uncached candidates in a SINGLE batch through the Gemini AI Chief News Editor
 * (with automatic quota circuit breaker + deterministic rules fallback),
 * deduplicates, and returns curated Nigerian University Student news cards.
 */
export async function getCuratedStudentNewsFeed(options?: {
  forceRefresh?: boolean;
  deps?: CuratedFeedDeps;
}): Promise<StudentNewsFeedResponse> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedFeed && cachedFeed.expiresAt > now) {
    return cachedFeed.data;
  }

  if (inFlightFeedPromise) {
    return inFlightFeedPromise;
  }

  inFlightFeedPromise = (async () => {
    try {
      const newsdataKey = process.env.NEWSDATA_API_KEY;
      const gnewsKey = process.env.GNEWS_API_KEY;
      const worldnewsKey = process.env.WORLDNEWS_API_KEY;
      const geminiKey = options?.deps?.geminiApiKey ?? process.env.GEMINI_API_KEY;

      const { ndArticles, gnArticles, wnArticles, rssArticles = [] } = options?.deps?.fetchArticles
        ? await options.deps.fetchArticles()
        : await (async () => {
            const [nd, gn, wn] = await Promise.all([
              isUsableApiKey(newsdataKey) ? fetchNewsDataArticles(newsdataKey) : Promise.resolve([]),
              isUsableApiKey(gnewsKey) ? fetchGNewsArticles(gnewsKey) : Promise.resolve([]),
              isUsableApiKey(worldnewsKey) ? fetchWorldNewsArticles(worldnewsKey) : Promise.resolve([]),
            ]);
            const paidCount = nd.length + gn.length + wn.length;
            const rss = paidCount < 10 ? await fetchNigeriaStudentRssArticles() : [];
            return { ndArticles: nd, gnArticles: gn, wnArticles: wn, rssArticles: rss };
          })();

      const rawAll = [...ndArticles, ...gnArticles, ...wnArticles, ...rssArticles];

      // Deduplicate by exact URL/title and syndicated near-duplicate headlines (prefer articles with images)
      const sortedRaw = [...rawAll].sort((a, b) => {
        const imgScore = Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl));
        if (imgScore !== 0) return imgScore;
        return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      });

      const seenKeys = new Set<string>();
      const seenTitlePrefixes = new Set<string>();
      const deduped: IncomingNewsArticle[] = [];

      for (const item of sortedRaw) {
        const key = getArticleDedupKey(item.title, item.url);
        const titlePrefix = getTitleSimilarityKey(item.title);
        const hasSyndicatedMatch = deduped.some((existing) =>
          areArticlesSyndicatedDuplicates(existing, item)
        );
        if (
          seenKeys.has(key) ||
          (titlePrefix.length > 20 && seenTitlePrefixes.has(titlePrefix)) ||
          hasSyndicatedMatch
        ) {
          continue;
        }
        seenKeys.add(key);
        if (titlePrefix.length > 20) seenTitlePrefixes.add(titlePrefix);
        deduped.push(item);
      }

      // Sort newest first
      deduped.sort(
        (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      );

      // Analyze top 20 unique articles in ONE batch call so free-tier quota (20 req/day) is preserved
      const candidates = deduped.slice(0, 20);
      const uncachedForGemini: IncomingNewsArticle[] = [];

      for (const article of candidates) {
        const memoKey = getArticleDedupKey(article.title, article.url);
        if (!geminiArticleMemo.has(memoKey)) {
          uncachedForGemini.push(article);
        }
      }

      const geminiAvailable =
        (Boolean(options?.deps?.analyzeBatch) || isUsableApiKey(geminiKey)) &&
        Date.now() >= geminiCooldownUntil;

      if (geminiAvailable && uncachedForGemini.length > 0) {
        try {
          const batchResults = options?.deps?.analyzeBatch
            ? await options.deps.analyzeBatch(uncachedForGemini)
            : await analyzeBatchWithGeminiChiefEditor(
                new GoogleGenAI({
                  apiKey: geminiKey!,
                  httpOptions: {
                    headers: {
                      'User-Agent': 'aistudio-build',
                    },
                  },
                }),
                uncachedForGemini
              );

          hasLoggedGeminiCooldown = false;
          for (let idx = 0; idx < uncachedForGemini.length; idx++) {
            const decision = batchResults.get(idx);
            if (decision) {
              const memoKey = getArticleDedupKey(
                uncachedForGemini[idx].title,
                uncachedForGemini[idx].url
              );
              geminiArticleMemo.set(memoKey, decision);
            }
          }
        } catch (err) {
          const errInfo = classifyGeminiError(err);
          geminiCooldownUntil = Date.now() + errInfo.cooldownMs;
          if (!hasLoggedGeminiCooldown) {
            hasLoggedGeminiCooldown = true;
            const mins = Math.max(1, Math.round(errInfo.cooldownMs / 60000));
            const reason = errInfo.isQuotaOrRateLimit
              ? 'daily/rate quota reached'
              : errInfo.isAuthOrConfigError
                ? 'API key permissions or model access unavailable'
                : 'service temporarily unavailable';
            console.info(
              `[StudentNews] Gemini Chief News Editor paused for ~${mins}m (${reason}); deterministic rule classifier active.`
            );
          }
        }
      }

      const curated: CuratedStudentNewsArticle[] = [];
      let usedGeminiCount = 0;
      let usedRulesCount = 0;

      for (const article of candidates) {
        const memoKey = getArticleDedupKey(article.title, article.url);
        const geminiDecision = geminiArticleMemo.get(memoKey);
        const result = geminiDecision ?? classifyArticleWithRules(article);
        const analyzedBy: 'gemini' | 'editor-rules' = geminiDecision ? 'gemini' : 'editor-rules';

        // Strict church-only safety net even if a cached/model decision passed
        if (!result.relevant || !isChurchRelatedText(`${article.title} ${article.description}`)) {
          continue;
        }
        if (analyzedBy === 'gemini') usedGeminiCount++;
        else usedRulesCount++;

        curated.push({
          id: article.id,
          url: article.url,
          imageUrl: article.imageUrl,
          sourceName: article.sourceName,
          publishedAt: article.publishedAt,
          provider: article.provider,
          analyzedBy,
          relevant: true,
          tab: result.tab || 'Church News',
          card_style: result.card_style || 'compact',
          badge: result.badge || 'CHURCH',
          headline: result.headline || truncateHeadline(article.title, 85),
          summary:
            result.summary ||
            formatTwoSentenceSummary(article.description, article.title),
          action_text: result.action_text || 'Read Full News',
          read_time:
            result.read_time ||
            estimateReadTime(`${article.title} ${article.description}`),
          originalTitle: article.title,
        });
      }

      // Put banner stories near the top cleanly, keeping recency order within style tiers
      curated.sort((a, b) => {
        const aTime = new Date(a.publishedAt).getTime();
        const bTime = new Date(b.publishedAt).getTime();
        if (a.card_style !== b.card_style) {
          return a.card_style === 'banner' ? -1 : 1;
        }
        return bTime - aTime;
      });

      const analyzerMode: StudentNewsFeedResponse['analyzerMode'] =
        usedGeminiCount > 0 && usedRulesCount > 0
          ? 'mixed'
          : usedGeminiCount > 0
            ? 'gemini'
            : 'editor-rules';

      const feedData: StudentNewsFeedResponse = {
        articles: curated,
        lastUpdated: new Date().toISOString(),
        totalFetched: deduped.length,
        totalRelevant: curated.length,
        analyzerMode,
        sourcesStatus: {
          newsdata: ndArticles.length,
          gnews: gnArticles.length,
          worldnews: wnArticles.length,
          rss: rssArticles.length,
        },
      };

      cachedFeed = {
        data: feedData,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };

      return feedData;
    } finally {
      inFlightFeedPromise = null;
    }
  })();

  return inFlightFeedPromise;
}
