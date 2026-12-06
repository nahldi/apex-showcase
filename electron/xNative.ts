                                                            
  
                                                                               
                                                                          
                                                                         
                                                                        
                                                                               
  
                                                             
                              

export type XPost = {
  id: string;
  author: string;
  handle: string;
  timeISO: string;
  text: string;
  permalink: string;
  replyCount: number;
  repostCount: number;
  likeCount: number;
  viewCount: number;
  quotedHandle?: string;
  quotedText?: string;
};

                                                                                 
                                                                              
                                                                               
                                                                               
                               


                                                                             
                                                                        
                                                                               
                         
export const X_QUERY_IDS: Record<string, string> = {
  SearchTimeline: 'nKAncKPF1fV1xltvF3UUCw',
  UserTweets: 'V7H0Ap3_Hh2FyS75OCDO3Q',
  UserByScreenName: 'G3KGOASz96M-Qu0nwmGXNg',
  TweetDetail: 'xOhkmRac04YFZmOzU9PJHg',
  Bookmarks: 'QUjXBk3Hs2ap-9Ttd_hvGA',
};

                                                                              
                                                                               
                                                                                 
                                                                  
const DEFAULT_FEATURES: Record<string, boolean> = {
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  tweetypie_unmention_optimization_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  tweet_awards_web_tipping_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  responsive_web_media_download_video_enabled: false,
  rweb_video_timestamps_enabled: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  responsive_web_enhance_cards_enabled_dup: false,
};

export type XGraphqlRequest = {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
};

                                                                              
const GET_OPS = new Set([
  'SearchTimeline',
  'UserTweets',
  'UserByScreenName',
  'TweetDetail',
  'Bookmarks',
]);

   
                                                                              
                                                                                           
                                                             
                                                                          
   
export function buildXGraphqlRequest(
  op: string,
  vars: Record<string, unknown>,
  opts: { csrfToken: string; bearer: string; queryIds?: Record<string, string>; features?: Record<string, boolean> },
): XGraphqlRequest {
  const bearer = typeof opts.bearer === 'string' ? opts.bearer.trim() : '';
  if (!bearer) throw new Error('X requests require a runtime bearer credential.');
  const queryIds = { ...X_QUERY_IDS, ...(opts.queryIds || {}) };
  const queryId = queryIds[op] || op;                                                
  const method: 'GET' | 'POST' = GET_OPS.has(op) ? 'GET' : 'POST';
  const features = opts.features || DEFAULT_FEATURES;

  const headers: Record<string, string> = {
    authorization: `Bearer ${bearer}`,
    'x-csrf-token': opts.csrfToken,
    'x-twitter-active-user': 'yes',
    'x-twitter-auth-type': 'OAuth2Session',
    'x-twitter-client-language': 'en',
    'content-type': 'application/json',
  };

  let url = `https://x.com/i/api/graphql/${queryId}/${op}`;
  if (method === 'GET') {
    const q = new URLSearchParams();
    q.set('variables', JSON.stringify(vars ?? {}));
    q.set('features', JSON.stringify(features));
    url += `?${q.toString()}`;
  }

  return { url, method, headers };
}

// ---------------------------------------------------------------------------
//                         
// ---------------------------------------------------------------------------

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? parseInt(v, 10) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : 0;
};

                                                                               
                                                      
const toISO = (created: unknown): string => {
  if (typeof created !== 'string' || !created) return '';
  const d = new Date(created);
  return Number.isNaN(d.getTime()) ? created : d.toISOString();
};

                                                                                
                                                         
function unwrapTweetResult(result: any): any | null {
  if (!result || typeof result !== 'object') return null;
  if (result.__typename === 'TweetTombstone') return null;
  if (result.tweet && typeof result.tweet === 'object') return result.tweet;                              
  return result;
}

                                                                            
                                                                   
function userOf(tweet: any): { author: string; handle: string } {
  const u = tweet?.core?.user_results?.result || tweet?.author?.user_results?.result;
  const legacy = u?.legacy || {};
  const core = u?.core || {};
  return {
    author: core.name || legacy.name || '',
    handle: core.screen_name || legacy.screen_name || '',
  };
}

function tweetToPost(tweetRaw: any): XPost | null {
  const tweet = unwrapTweetResult(tweetRaw);
  if (!tweet) return null;

                                                                               
                                                            
  const rt = tweet?.legacy?.retweeted_status_result?.result;
  if (rt) {
    const inner = tweetToPost(rt);
    if (inner) return inner;
  }

  const legacy = tweet.legacy || {};
  const { author, handle } = userOf(tweet);
  const id = String(legacy.id_str || tweet.rest_id || '');
  if (!id && !handle) return null;

                                                                                 
  const noteText = tweet?.note_tweet?.note_tweet_results?.result?.text;
  const text = String(noteText || legacy.full_text || legacy.text || '');

  const quoted = tweet?.quoted_status_result?.result;
  const quotedHandle = quoted ? userOf(unwrapTweetResult(quoted) || {}).handle : '';

  const post: XPost = {
    id,
    author,
    handle,
    timeISO: toISO(legacy.created_at),
    text,
    permalink: handle && id ? `https://x.com/${handle}/status/${id}` : '',
    replyCount: num(legacy.reply_count),
    repostCount: num(legacy.retweet_count) + num(legacy.quote_count),
    likeCount: num(legacy.favorite_count),
    viewCount: num(tweet?.views?.count),
  };
  if (quotedHandle) post.quotedHandle = quotedHandle;
  return post;
}

                                                                             
                                                                     
                                                                    
function collectEntries(entries: any[], out: XPost[]): void {
  for (const entry of entries || []) {
    const entryId = String(entry?.entryId || '');
    if (entryId.startsWith('promoted') || entryId.startsWith('who-to-follow') || entryId.startsWith('cursor')) continue;
    const content = entry?.content;
    if (!content) continue;

    if (content.entryType === 'TimelineTimelineItem' || content.itemContent) {
      const ic = content.itemContent || {};
      if (ic.itemType && ic.itemType !== 'TimelineTweet') continue;                                 
      if (ic.promotedMetadata) continue;
      const post = tweetToPost(ic?.tweet_results?.result);
      if (post) out.push(post);
    } else if (content.entryType === 'TimelineTimelineModule' && Array.isArray(content.items)) {
      for (const it of content.items) {
        const ic = it?.item?.itemContent || {};
        if (ic.itemType && ic.itemType !== 'TimelineTweet') continue;
        if (ic.promotedMetadata) continue;
        const post = tweetToPost(ic?.tweet_results?.result);
        if (post) out.push(post);
      }
    }
  }
}

   
                                                                                
                                                                                  
                                                         
   
export function parseGraphqlTimeline(json: any): XPost[] {
  const out: XPost[] = [];
  if (!json || typeof json !== 'object') return out;
  const d = json.data || json;

                                                                                  
  const candidates: any[] = [
    d?.search_by_raw_query?.search_timeline?.timeline?.instructions,
    d?.user?.result?.timeline_v2?.timeline?.instructions,
    d?.user?.result?.timeline?.timeline?.instructions,
    d?.threaded_conversation_with_injections_v2?.instructions,
    d?.bookmark_timeline_v2?.timeline?.instructions,
    d?.bookmark_timeline?.timeline?.instructions,
    d?.timeline?.instructions,
    d?.timeline_v2?.timeline?.instructions,
  ].filter(Array.isArray);

  for (const instructions of candidates) {
    for (const ins of instructions) {
      if (ins?.type === 'TimelineAddEntries' && Array.isArray(ins.entries)) {
        collectEntries(ins.entries, out);
      } else if (ins?.type === 'TimelinePinEntry' && ins.entry) {
        collectEntries([ins.entry], out);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
//                                                         
// ---------------------------------------------------------------------------

const decodeEntities = (s: string): string =>
  s
    .replace(/<[^>]+>/g, '')                                                          
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();

                                                                                         
const restoreEmojiAlt = (s: string): string =>
  s.replace(/<img[^>]*\balt="([^"]*)"[^>]*>/gi, '$1');

                                                                                                
const metricFromAria = (aria: string, ...words: string[]): number => {
  for (const w of words) {
    const m = aria.match(new RegExp('([\\d.,KMB]+)\\s+' + w, 'i'));
    if (m) return parseHumanCount(m[1]);
  }
  return 0;
};

                                                        
function parseHumanCount(raw: string): number {
  if (!raw) return 0;
  const s = raw.trim().replace(/,/g, '');
  const m = s.match(/^([\d.]+)\s*([KMB])?$/i);
  if (!m) return 0;
  let n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return 0;
  const mult = m[2] ? { k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase() as 'k' | 'm' | 'b'] : 1;
  return Math.round(n * (mult || 1));
}

                                                                           
                                                                               
                                                                             
                               
function sliceTweetArticles(html: string): string[] {
  const starts: number[] = [];
  const re = /<article\b[^>]*\bdata-testid="tweet"[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) starts.push(m.index);
  const blocks: string[] = [];
  for (let i = 0; i < starts.length; i++) {
    blocks.push(html.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : html.length));
  }
  return blocks;
}

   
                                                                          
                                                                                
                                                      
   
export function parseTweetsFromDom(html: string): XPost[] {
  if (typeof html !== 'string' || !html) return [];
  const out: XPost[] = [];

  for (const block of sliceTweetArticles(html)) {
                                                                
    const link = block.match(/href="\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/);
    const handle = link ? link[1] : '';
    const id = link ? link[2] : '';

                                                                              
                                                                            
    let author = '';
    const nameBlock = block.match(/data-testid="User-Name"[\s\S]*?<\/div>\s*<\/div>/i);
    if (nameBlock) {
      const spanTexts = [...nameBlock[0].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)]
        .map((mm) => decodeEntities(restoreEmojiAlt(mm[1])))
        .filter((t) => t && !t.startsWith('@') && t !== '·');
      if (spanTexts.length) author = spanTexts[0];
    }

           
    const time = block.match(/<time[^>]*\bdatetime="([^"]+)"/i);
    const timeISO = time ? time[1] : '';

                 
    let text = '';
    const textBlock = block.match(/data-testid="tweetText"[^>]*>([\s\S]*?)<\/div>/i);
    if (textBlock) text = decodeEntities(restoreEmojiAlt(textBlock[1]));

                                                                                 
    const grpAria =
      block.match(/role="group"[^>]*aria-label="([^"]+)"/i)?.[1] ||
      block.match(/aria-label="([^"]*\b(?:repl|repost|like|view)[^"]*)"/i)?.[1] ||
      '';

    const replyCount = metricFromAria(grpAria, 'repl(?:y|ies)');
    const repostCount = metricFromAria(grpAria, 'reposts?', 'retweets?');
    const likeCount = metricFromAria(grpAria, 'likes?');
    const viewCount = metricFromAria(grpAria, 'views?');

    if (!id && !handle && !text) continue;                              
    out.push({
      id,
      author,
      handle,
      timeISO,
      text,
      permalink: handle && id ? `https://x.com/${handle}/status/${id}` : '',
      replyCount,
      repostCount,
      likeCount,
      viewCount,
    });
  }
  return out;
}
