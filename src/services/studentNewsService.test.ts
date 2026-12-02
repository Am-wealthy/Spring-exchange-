import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areArticlesSyndicatedDuplicates,
  buildBatchChiefNewsEditorPrompt,
  buildChiefNewsEditorPrompt,
  classifyArticleWithRules,
  classifyGeminiError,
  getCuratedStudentNewsFeed,
  getGeminiEditorCooldownStatus,
  normalizeChiefEditorDecision,
  parseRssFeedItems,
  resetStudentNewsServiceStateForTest,
  type IncomingNewsArticle,
} from './studentNewsService.ts';

test('Chief Church News Editor excludes football, celebrity gossip, secular campus news, and climate fluff', () => {
  assert.equal(
    classifyArticleWithRules({
      title: 'Super Eagles defeat opponents in AFCON qualifier match',
      description: 'Nigerian football fans celebrate goal scorer in Lagos stadium.',
    }).relevant,
    false
  );

  assert.equal(
    classifyArticleWithRules({
      title: 'BBNaija star signs Nollywood endorsement deal',
      description: 'Celebrity gossip and red carpet fashion highlights.',
    }).relevant,
    false
  );

  assert.equal(
    classifyArticleWithRules({
      title: 'ASUU and NELFUND review secular university student loan timetable',
      description: 'JAMB UTME and NYSC orientation camp guidelines updated for campuses.',
    }).relevant,
    false
  );

  assert.equal(
    classifyArticleWithRules({
      title: 'Super El Nino could kill 870,000 people around the world, warn climate scientists',
      description: 'Global ocean temperatures rise in Pacific report.',
    }).relevant,
    false
  );

  assert.equal(
    classifyArticleWithRules({
      title: 'Interior Ministry Races To Fast-Track Five Bills, Vendor Deals Before Year-End',
      description: 'Federal ministry officials review procurement and policy updates.',
    }).relevant,
    false
  );

  assert.equal(
    classifyArticleWithRules({
      title: 'Call For Applications: UNECA Senior Fellowship Program for African Researchers',
      description: 'Economic policy fellowship opens applications for fellows.',
    }).relevant,
    false
  );

  assert.equal(
    classifyArticleWithRules({
      title: 'Soil Values, agric ministry to tackle soil compaction at World Soil Day event',
      description: 'Agricultural ministry collaborates with soil scientists.',
    }).relevant,
    false
  );
});

test('Chief Church News Editor classifies Missions & Grants, Conferences & Revival, Sermons & Faith, and Church News', () => {
  const missionGrant = classifyArticleWithRules({
    title: 'Wordspring Missions Opens 2026 Church Outreach & Seminary Scholarship Grant Portal',
    description:
      'Christian youth and volunteer workers can apply online for church outreach missions and theological grant support.',
  });
  assert.equal(missionGrant.relevant, true);
  assert.equal(missionGrant.tab, 'Missions & Grants');
  assert.equal(missionGrant.card_style, 'banner');
  assert.equal(missionGrant.badge, 'APPLY NOW');
  assert.equal(missionGrant.action_text, 'Apply Now');
  assert.ok((missionGrant.headline || '').length <= 85);

  const revival = classifyArticleWithRules({
    title: 'Wordspring Global Assembly Announces Annual Praise Night & Gospel Revival Crusade',
    description:
      'Pastors and choir fellowships gather this Friday for worship night, prayer summit, and revival services. Registration is open for families.',
  });
  assert.equal(revival.relevant, true);
  assert.equal(revival.tab, 'Conferences & Revival');
  assert.equal(revival.card_style, 'banner');
  assert.equal(revival.action_text, 'Apply Now');

  const sermon = classifyArticleWithRules({
    title: 'Sunday Sermon Reflection: Walking in Grace and Faithful Discipleship',
    description:
      'Pastor shares devotional bible study insights on prayer, fasting, and Christian testimony for believers.',
  });
  assert.equal(sermon.relevant, true);
  assert.equal(sermon.tab, 'Sermons & Faith');
  assert.equal(sermon.action_text, 'Read Full News');

  const breakingChurch = classifyArticleWithRules({
    title: 'Lagos Cathedral Dedication & Synod Communique Released by Diocesan Pastors',
    description:
      'Church leaders issue an urgent pastoral communique following the diocesan synod and sanctuary dedication.',
  });
  assert.equal(breakingChurch.relevant, true);
  assert.equal(breakingChurch.tab, 'Church News');
  assert.equal(breakingChurch.card_style, 'banner');
  assert.equal(breakingChurch.badge, 'BREAKING');
  assert.equal(breakingChurch.action_text, 'Read Full News');
});

test('normalizeChiefEditorDecision enforces church-only filter, schema limits, deduplication, and clean summaries', () => {
  const prompt = buildChiefNewsEditorPrompt({
    title: 'Parish pastors host worship and prayer vigil',
    description: 'Church congregation gathers for revival.',
  });
  assert.equal(prompt.includes('Wordspring Global Assembly'), true);
  assert.equal(prompt.includes('Christian ministry'), true);

  // Even if model claims relevant: true, non-church news must be rejected
  const rejectedSecular = normalizeChiefEditorDecision(
    {
      relevant: true,
      tab: 'Church News',
      badge: 'BREAKING',
      headline: 'Premier League club appoints new football coach',
      summary: 'Football fans react to new tactical appointment.',
    },
    {
      title: 'Premier League club appoints new football coach',
      description: 'Goal scorer celebrates football match win in stadium.',
    }
  );
  assert.equal(rejectedSecular.relevant, false);

  const normalized = normalizeChiefEditorDecision(
    {
      relevant: true,
      tab: 'Missions & Grants',
      card_style: 'compact',
      badge: 'UPDATE',
      headline:
        '2026 Gospel Missions & Christian Youth Outreach Grant: Eligibility and How to Apply Online',
      summary:
        'First sentence explains church outreach eligibility. Second sentence gives mission registration deadline.',
      action_text: 'Read Full News',
      read_time: '3 min read',
    },
    {
      title: '2026 Gospel Missions & Christian Youth Outreach Grant: Apply Online',
      description: 'Church volunteers and seminary applicants across parishes can apply now.',
    }
  );

  assert.equal(normalized.relevant, true);
  assert.equal(normalized.tab, 'Missions & Grants');
  assert.equal(normalized.card_style, 'banner');
  assert.equal(normalized.badge, 'APPLY NOW');
  assert.equal(normalized.action_text, 'Apply Now');
  assert.ok((normalized.headline?.length || 0) <= 85);

  const wireArticle = classifyArticleWithRules({
    title: 'Church Ordination Service: New Pastors Commissioned at Cathedral Dedication',
    description:
      'Over 40 pastors were ordained during the cathedral dedication service to expand gospel fellowship across community par',
  });
  assert.equal(wireArticle.relevant, true);
  assert.equal(wireArticle.card_style, 'banner');
  assert.equal(wireArticle.badge, 'BREAKING');
  assert.equal(wireArticle.summary?.includes('community par.'), false);

  assert.equal(
    areArticlesSyndicatedDuplicates(
      {
        title: 'Wordspring Global Assembly dedicates new worship sanctuary in Lagos',
        description:
          'Thousands of believers and pastors attended the Sunday dedication worship service.',
      },
      {
        title: 'Wordspring Global Assembly Dedicates New Worship Sanctuary',
        description:
          'Thousands of church believers and pastors gathered for the Sunday dedication service.',
      }
    ),
    true
  );
});

test('Gemini batch prompt, 429 quota circuit breaker, and concurrent request coalescing prevent quota exhaustion', async () => {
  resetStudentNewsServiceStateForTest();

  const quotaError = new Error(
    '{"error":{"code":429,"message":"You exceeded your current quota","status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"84650s"}]}}'
  );
  const classified = classifyGeminiError(quotaError);
  assert.equal(classified.isQuotaOrRateLimit, true);
  assert.equal(classified.isTransient, false);
  assert.equal(classified.cooldownMs, 84650 * 1000);

  const batchPrompt = buildBatchChiefNewsEditorPrompt([
    {
      index: 0,
      title: 'Christian ministry hosts annual youth revival conference',
      description: 'Pastors lead worship and Bible study.',
    },
    { index: 1, title: 'Premier League highlights', description: 'Arsenal wins match.' },
  ]);
  assert.equal(
    batchPrompt.includes('[0] Title: Christian ministry hosts annual youth revival conference'),
    true
  );
  assert.equal(batchPrompt.includes('[1] Title: Premier League highlights'), true);

  const sampleArticles: IncomingNewsArticle[] = [
    {
      id: 'a1',
      title: 'Christian Fellowship Opens Missions & Community Welfare Grant Portal',
      description:
        'Church outreach volunteers and ministry workers can apply for food bank and missions relief.',
      url: 'https://example.org/church-missions-grant',
      imageUrl: null,
      sourceName: 'Church News Wire',
      publishedAt: '2026-11-14T08:00:00.000Z',
      provider: 'newsdata',
    },
    {
      id: 'a2',
      title: 'Champions League quarterfinal draw announced',
      description: 'European football clubs learn next opponents.',
      url: 'https://example.com/football',
      imageUrl: null,
      sourceName: 'Sports Wire',
      publishedAt: '2026-11-14T07:00:00.000Z',
      provider: 'gnews',
    },
  ];

  let geminiAttempts = 0;
  let fetchAttempts = 0;

  const deps = {
    geminiApiKey: 'test-gemini-key',
    fetchArticles: async () => {
      fetchAttempts += 1;
      return {
        ndArticles: [sampleArticles[0]],
        gnArticles: [sampleArticles[1]],
        wnArticles: [],
      };
    },
    analyzeBatch: async () => {
      geminiAttempts += 1;
      throw quotaError;
    },
  };

  // Concurrent calls coalesce into one fetch + one Gemini batch attempt
  const [feedA, feedB] = await Promise.all([
    getCuratedStudentNewsFeed({ deps }),
    getCuratedStudentNewsFeed({ deps }),
  ]);

  assert.equal(fetchAttempts, 1);
  assert.equal(geminiAttempts, 1);
  assert.equal(feedA.analyzerMode, 'editor-rules');
  assert.equal(feedA.totalRelevant, 1);
  assert.equal(feedB.totalRelevant, 1);
  assert.equal(getGeminiEditorCooldownStatus().inCooldown, true);

  // Even a forced refresh while in cooldown skips Gemini completely and uses rules fallback cleanly
  const refreshed = await getCuratedStudentNewsFeed({ forceRefresh: true, deps });
  assert.equal(fetchAttempts, 2);
  assert.equal(geminiAttempts, 1);
  assert.equal(refreshed.analyzerMode, 'editor-rules');
  assert.equal(refreshed.articles.length, 1);

  resetStudentNewsServiceStateForTest();
});

test('parseRssFeedItems cleans invisible Unicode, extracts images, and admits only church articles in getCuratedStudentNewsFeed', async () => {
  resetStudentNewsServiceStateForTest();

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0">
    <channel>
      <item>
        <title>Wordspring\u200B\u200C Global Assembly Hosts Annual Gospel Worship & Revival Night - Church Wire</title>
        <link>https://churchwire.org/wordspring-revival</link>
        <source url="https://churchwire.org">Church Wire</source>
        <pubDate>Fri, 13 Nov 2026 10:00:00 GMT</pubDate>
        <description>&lt;a href="https://churchwire.org/wordspring-revival"&gt;Wordspring Global Assembly Hosts Annual Gospel Worship & Revival Night&lt;/a&gt; Church Wire</description>
      </item>
      <item>
        <title><![CDATA[Christian Charity Deploys Medical Missions Team Across Rural Parishes]]></title>
        <link>https://faithnews.org/medical-missions</link>
        <pubDate>Mon, 09 Nov 2026 16:23:44 +0000</pubDate>
        <description><![CDATA[<img src="https://faithnews.org/missions.jpg" /><p>Church pastors and Christian medical volunteers launched free community clinic outreach for families.</p>]]></description>
      </item>
      <item>
        <title><![CDATA[JAMB Releases Secular University UTME Cutoff Timetable]]></title>
        <link>https://dailypost.ng/jamb-2027-steps</link>
        <pubDate>Mon, 09 Nov 2026 15:00:00 +0000</pubDate>
        <description><![CDATA[<p>JAMB advised UTME and polytechnic candidates on secular university registration.</p>]]></description>
      </item>
    </channel>
  </rss>`;

  const parsed = parseRssFeedItems(rssXml, 'Christian Ministry Wire');
  assert.equal(parsed.length, 3);
  assert.equal(
    parsed[0].title,
    'Wordspring Global Assembly Hosts Annual Gospel Worship & Revival Night'
  );
  assert.equal(parsed[0].sourceName, 'Church Wire');
  assert.equal(parsed[0].description, '');
  assert.equal(parsed[0].provider, 'rss');
  assert.equal(parsed[1].imageUrl, 'https://faithnews.org/missions.jpg');
  assert.equal(parsed[1].sourceName, 'Christian Ministry Wire');

  const feed = await getCuratedStudentNewsFeed({
    deps: {
      fetchArticles: async () => ({
        ndArticles: [],
        gnArticles: [],
        wnArticles: [],
        rssArticles: parsed,
      }),
    },
  });
  assert.equal(feed.totalRelevant, 2);
  assert.equal(feed.sourcesStatus.rss, 3);
  assert.equal(
    feed.articles.some((a) => a.originalTitle.includes('JAMB')),
    false
  );

  resetStudentNewsServiceStateForTest();
});

test('Gemini 403 permission issue enters cooldown cleanly and serves deterministic church news', async () => {
  resetStudentNewsServiceStateForTest();

  const permissionErr = Object.assign(new Error('PERMISSION_DENIED: caller lacks permission'), {
    status: 403,
  });
  const classified = classifyGeminiError(permissionErr);
  assert.equal(classified.isAuthOrConfigError, true);
  assert.equal(classified.cooldownMs, 30 * 60 * 1000);

  const feed = await getCuratedStudentNewsFeed({
    deps: {
      geminiApiKey: 'test-restricted-key',
      fetchArticles: async () => ({
        ndArticles: [
          {
            id: 'n1',
            title: 'Christian Pastors Call National Day of Prayer and Revival Across Churches',
            description:
              'Church assemblies unite for scripture reading, worship service, and community prayer fellowship.',
            url: 'https://example.org/national-prayer-revival',
            imageUrl: null,
            sourceName: 'Church News Wire',
            publishedAt: '2026-11-14T09:00:00.000Z',
            provider: 'newsdata',
          },
        ],
        gnArticles: [],
        wnArticles: [],
      }),
      analyzeBatch: async () => {
        throw permissionErr;
      },
    },
  });

  assert.equal(feed.analyzerMode, 'editor-rules');
  assert.equal(feed.articles.length, 1);
  assert.equal(getGeminiEditorCooldownStatus().inCooldown, true);

  resetStudentNewsServiceStateForTest();
});
