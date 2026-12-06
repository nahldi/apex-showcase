#!/usr/bin/env node
                                                                                
                                                                              
                                                                        
  
                        
                                                                                   
                                                                             
                                                                    
                                                                       
                                                       
                                                                                
                                                                                
                                                                              
                                                                              
                                                                          
                                     
                                                                        
                                     

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
let checks = 0;
const fail = (m) => { console.error('  FAIL:', m); failures++; };
const ok = (m) => { console.log('  ok:', m); };
const expect = (cond, m) => { checks++; cond ? ok(m) : fail(m); };

const tmp = mkdtempSync(join(tmpdir(), 'apex-xnative-'));

try {
                                                                              
                                          
                                                                              
  const entry = join(root, 'electron', 'xNative.ts');
  if (!existsSync(entry)) throw new Error('electron/xNative.ts does not exist — the module under guard is missing');
  const outfile = join(tmp, 'xNative.bundle.mjs');
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const mod = await import(pathToFileURL(outfile).href);
  for (const name of ['buildXGraphqlRequest', 'parseGraphqlTimeline', 'parseTweetsFromDom', 'X_QUERY_IDS']) {
    if (!(name in mod)) throw new Error(`export missing: ${name}`);
  }
  ok('bundled electron/xNative.ts and imported all exports');

  const { buildXGraphqlRequest, parseGraphqlTimeline, parseTweetsFromDom, X_QUERY_IDS } = mod;
  const syntheticBearer = 'synthetic-x-bearer-for-offline-tests';

                                                                              
                    
                                                                              
  expect(!Object.prototype.hasOwnProperty.call(mod, 'X_WEB_BEARER'),
    'XN-04 module has no built-in bearer credential');
  expect(X_QUERY_IDS && typeof X_QUERY_IDS === 'object' &&
    ['SearchTimeline', 'UserTweets', 'UserByScreenName', 'TweetDetail', 'Bookmarks'].every((k) => X_QUERY_IDS[k]),
    'XN-04 X_QUERY_IDS has all five default op ids');

                                                                              
                          
                                                                              
  {
    for (const bearer of [undefined, '', '  \t\n', null, 42]) {
      let rejected = false;
      try {
        buildXGraphqlRequest('SearchTimeline', {}, { csrfToken: 'CSRF123', bearer });
      } catch (err) {
        rejected = err instanceof Error && err.message === 'X requests require a runtime bearer credential.';
      }
      expect(rejected, `XN-01 missing, blank, or non-string runtime bearer is rejected (${JSON.stringify(bearer)})`);
    }
    const req = buildXGraphqlRequest('SearchTimeline', { rawQuery: 'apex', count: 20 }, { csrfToken: 'CSRF123', bearer: `  ${syntheticBearer}  ` });
    expect(req.method === 'GET', 'XN-01 SearchTimeline is a GET');
    expect(req.url.includes('/i/api/graphql/') && req.url.includes('/SearchTimeline'),
      'XN-01 url contains the graphql path + op name');
    expect(req.url.includes(X_QUERY_IDS.SearchTimeline), 'XN-01 url contains the resolved query id');
    expect(req.headers['authorization'] === `Bearer ${syntheticBearer}`, 'XN-01 authorization uses the trimmed runtime bearer');
    expect(req.headers['x-csrf-token'] === 'CSRF123', 'XN-01 x-csrf-token header set from opts');
    expect(req.headers['x-twitter-active-user'] === 'yes' && req.headers['x-twitter-auth-type'] === 'OAuth2Session',
      'XN-01 x-twitter-* session markers present');
    expect(req.headers['content-type'] === 'application/json', 'XN-01 content-type json');
    expect(/[?&]variables=/.test(req.url) && /[?&]features=/.test(req.url),
      'XN-01 GET encodes variables + features into the query string');
    const decoded = JSON.parse(new URL(req.url).searchParams.get('variables'));
    expect(decoded.rawQuery === 'apex' && decoded.count === 20, 'XN-01 encoded variables round-trip');

                                     
    const req2 = buildXGraphqlRequest('SearchTimeline', {}, { csrfToken: 'x', queryIds: { SearchTimeline: 'OVERRIDE_ID' }, bearer: 'synthetic-x-override' });
    expect(req2.url.includes('OVERRIDE_ID'), 'XN-01 queryIds override respected');
    expect(req2.headers['authorization'] === 'Bearer synthetic-x-override', 'XN-01 bearer override respected');
  }

                                                                              
                                                                             
                                                                          
                                                                              
  {
    const mkUser = (name, handle) => ({
      result: { core: { name, screen_name: handle }, legacy: { name, screen_name: handle } },
    });
    const mkTweet = (over) => ({
      __typename: 'Tweet',
      rest_id: over.id,
      core: { user_results: mkUser(over.name, over.handle) },
      views: { count: String(over.views) },
      legacy: {
        id_str: over.id,
        created_at: 'Wed Oct 10 20:19:24 +0000 2018',
        full_text: over.text,
        reply_count: over.replies,
        retweet_count: over.reposts,
        quote_count: 0,
        favorite_count: over.likes,
      },
      ...(over.quoted
        ? { quoted_status_result: { result: { __typename: 'Tweet', legacy: { id_str: '999' }, core: { user_results: mkUser('Quoted', 'quoteduser') } } } }
        : {}),
    });

    const json = {
      data: {
        search_by_raw_query: {
          search_timeline: {
            timeline: {
              instructions: [
                {
                  type: 'TimelineAddEntries',
                  entries: [
                    {
                      entryId: 'tweet-1',
                      content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineTweet', tweet_results: { result: mkTweet({ id: '111', name: 'Alice Ax', handle: 'alice', text: 'first tweet hello', replies: 3, reposts: 5, likes: 42, views: 6789, quoted: true }) } } },
                    },
                    {
                                                        
                      entryId: 'promoted-tweet-abc',
                      content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineTweet', promotedMetadata: {}, tweet_results: { result: mkTweet({ id: '222', name: 'Ad', handle: 'advertiser', text: 'buy now', replies: 0, reposts: 0, likes: 0, views: 0 }) } } },
                    },
                    {
                      entryId: 'tweet-2',
                      content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineTweet', tweet_results: { result: mkTweet({ id: '333', name: 'Bob', handle: 'bob', text: 'second tweet world', replies: 1, reposts: 2, likes: 9, views: 100 }) } } },
                    },
                    { entryId: 'cursor-bottom-x', content: { entryType: 'TimelineTimelineCursor' } },
                  ],
                },
              ],
            },
          },
        },
      },
    };

    const posts = parseGraphqlTimeline(json);
    expect(posts.length === 2, `XN-02 exactly 2 posts (promoted skipped) — got ${posts.length}`);
    const a = posts[0];
    expect(a && a.id === '111' && a.handle === 'alice' && a.author === 'Alice Ax', 'XN-02 post#1 id/handle/author');
    expect(a && a.text === 'first tweet hello', 'XN-02 post#1 text');
    expect(a && a.replyCount === 3 && a.repostCount === 5 && a.likeCount === 42 && a.viewCount === 6789, 'XN-02 post#1 metrics');
    expect(a && a.permalink === 'https://x.com/alice/status/111', 'XN-02 post#1 permalink built');
    expect(a && a.timeISO === '2018-10-10T20:19:24.000Z', 'XN-02 post#1 created_at normalised to ISO');
    expect(a && a.quotedHandle === 'quoteduser', 'XN-02 post#1 quotedHandle captured');
    const b = posts[1];
    expect(b && b.id === '333' && b.handle === 'bob' && b.quotedHandle === undefined, 'XN-02 post#2 plain (no quotedHandle)');

    expect(parseGraphqlTimeline(null).length === 0 && parseGraphqlTimeline({}).length === 0, 'XN-02 defensive on null/empty json');
  }

                                                                              
                                                          
                                                                              
  {
    const article = (handle, id, name, text, iso, aria) => `
      <article data-testid="tweet" tabindex="0">
        <div data-testid="User-Name">
          <div><a href="/${handle}"><span>${name}</span></a></div>
          <div><span>@${handle}</span></div>
        </div>
        <a href="/${handle}/status/${id}"><time datetime="${iso}">Oct 10</time></a>
        <div data-testid="tweetText" lang="en">${text}</div>
        <div role="group" aria-label="${aria}"></div>
      </article>`;

    const html = `<html><body>
      ${article('alice', '111', 'Alice Ax', 'hello <img alt="😀"> world', '2018-10-10T20:19:24.000Z', '3 replies, 5 reposts, 42 likes, 6789 views')}
      ${article('bob', '333', 'Bob', 'second &amp; last', '2020-01-02T03:04:05.000Z', '1 reply, 2 reposts, 9 likes, 100 views')}
    </body></html>`;

    const posts = parseTweetsFromDom(html);
    expect(posts.length === 2, `XN-03 exactly 2 posts from DOM — got ${posts.length}`);
    const a = posts[0];
    expect(a && a.handle === 'alice' && a.id === '111', 'XN-03 post#1 handle/id from status link');
    expect(a && a.author === 'Alice Ax', 'XN-03 post#1 display name');
    expect(a && a.text === 'hello 😀 world', 'XN-03 post#1 text (emoji alt restored, tags stripped)');
    expect(a && a.timeISO === '2018-10-10T20:19:24.000Z', 'XN-03 post#1 time datetime');
    expect(a && a.permalink === 'https://x.com/alice/status/111', 'XN-03 post#1 permalink');
    expect(a && a.replyCount === 3 && a.repostCount === 5 && a.likeCount === 42 && a.viewCount === 6789, 'XN-03 post#1 metrics from aria-label');
    const b = posts[1];
    expect(b && b.handle === 'bob' && b.text === 'second & last' && b.viewCount === 100, 'XN-03 post#2 handle/text(entity-decoded)/views');

    expect(parseTweetsFromDom('').length === 0 && parseTweetsFromDom('<div>no tweets</div>').length === 0, 'XN-03 defensive on empty/no-tweet html');
  }

                                                                              
                                                                        
                                                                      
                                                                         
                                                                               
                                                                  
                                                                              
  {
    const mainSrc = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
    const start = mainSrc.indexOf('const X_INPAGE_EXTRACTOR');
    const end = mainSrc.indexOf('function broadcastFileEdit');
    const region = start >= 0 && end > start ? mainSrc.slice(start, end) : '';
    expect(region.length > 0,
      'XN-05 main.ts contains the X_INPAGE_EXTRACTOR → runNativeXTool region (slice anchors found)');

    expect(region.includes('const byId = new Map'),
      'XN-05 runNativeXTool accumulates into `const byId = new Map` (merge-by-id accumulator missing — single-extract regression)');

    const collectCalls = (region.match(/await collect\(\);/g) || []).length;
    expect(collectCalls >= 2,
      `XN-06 \`await collect();\` called at least twice (before the loop AND inside it) — got ${collectCalls}; a single call means posts are no longer accumulated per scroll step`);
    expect(/for \(let i = 0; i < maxScrolls[\s\S]{0,400}?await collect\(\);/.test(region),
      'XN-06 collect() is called INSIDE the scroll loop body (per-step accumulation against DOM virtualization)');

    expect(region.includes('byId.size < limit'),
      'XN-07 scroll loop condition includes `byId.size < limit` (stop once enough posts are merged)');

    expect(region.includes('quotedText:quotedText'),
      'XN-08 in-page extractor pushes `quotedText` on each post (quote-tweet second tweetText capture)');

    expect(/name === 'x_thread'[\s\S]{0,600}?scrolls = 8/.test(region),
      'XN-09 x_thread branch sets `scrolls = 8` (threads need deep scrolling to load replies)');
  }
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) {
  console.error(`\ncheck-x-native: ${failures} FAILURE(S) of ${checks} checks`);
  process.exit(1);
}
console.log(`\ncheck-x-native: all ${checks} checks passed`);
