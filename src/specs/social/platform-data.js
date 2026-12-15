// Platform numbers used by the social tools, kept in one file so they can be
// reviewed together. Platforms change them without notice.
//
// Every entry says where its number comes from:
//   official    stated in the platform's own help pages or developer docs
//   derived     worked out from an official rule (for example a 4:5 ratio at 1080 px wide)
//   reported    announced by the platform and covered by the press, not yet in its docs
//   convention  widely used, but not published by the platform
// Sources checked in December 2026: help.x.com and docs.x.com, Threads and Instagram
// API docs (developers.facebook.com), Meta's sharing and Stories ad guides,
// linkedin.com/help, support.google.com/youtube, the YouTube Data API reference,
// help.pinterest.com, the TikTok Content Posting API and the Bluesky lexicons.
export const CHECKED = 'December 2026'

/** Short reminder shown next to sizes and limits. */
export const CHANGE_NOTE = `Checked ${CHECKED}; platforms change these numbers, so check the app if you are close to a limit.`

// ── Image sizes ───────────────────────────────────────────────────────────
// `groups` decides which pages list a size. The general resizer lists them all.

export const IMAGE_SIZES = [
  // Instagram shows feed photos from 1.91:1 to 4:5 and stores them 1080 px wide (API: 320–1440 px wide).
  { value: 'instagram-portrait', label: 'Instagram post, portrait 4:5 (1080 × 1350)', width: 1080, height: 1350, groups: ['instagram-post'], source: 'derived' },
  { value: 'instagram-square', label: 'Instagram post, square (1080 × 1080)', width: 1080, height: 1080, groups: ['instagram-post'], source: 'derived' },
  { value: 'instagram-landscape', label: 'Instagram post, landscape 1.91:1 (1080 × 566)', width: 1080, height: 566, groups: ['instagram-post'], source: 'derived' },
  // Meta's Stories guide recommends 1080 × 1920 (9:16). The same frame suits reels, TikTok and Shorts.
  { value: 'story', label: 'Story, reel or TikTok, 9:16 (1080 × 1920)', width: 1080, height: 1920, groups: ['story'], source: 'official' },
  // X shows a single photo uncropped when it is between 2:1 and 3:4; the pixel sizes are common choices.
  { value: 'x-landscape', label: 'X post, landscape 16:9 (1600 × 900)', width: 1600, height: 900, groups: ['x-post'], source: 'convention' },
  { value: 'x-square', label: 'X post, square (1080 × 1080)', width: 1080, height: 1080, groups: ['x-post'], source: 'convention' },
  { value: 'x-portrait', label: 'X post, portrait 3:4 (1080 × 1440)', width: 1080, height: 1440, groups: ['x-post'], source: 'convention' },
  { value: 'x-header', label: 'X header (1500 × 500)', width: 1500, height: 500, groups: ['x-header'], source: 'official' },
  // LinkedIn: 1200 × 627 (1.91:1) for post images; feed photos from 3:1 to 2:3 are accepted.
  { value: 'linkedin-landscape', label: 'LinkedIn post, landscape 1.91:1 (1200 × 627)', width: 1200, height: 627, groups: ['linkedin-post'], source: 'official' },
  { value: 'linkedin-square', label: 'LinkedIn post, square (1200 × 1200)', width: 1200, height: 1200, groups: ['linkedin-post'], source: 'convention' },
  { value: 'linkedin-portrait', label: 'LinkedIn post, portrait 4:5 (1080 × 1350)', width: 1080, height: 1350, groups: ['linkedin-post'], source: 'convention' },
  { value: 'linkedin-background', label: 'LinkedIn profile background (1584 × 396)', width: 1584, height: 396, groups: ['linkedin-banner'], source: 'official' },
  { value: 'linkedin-page-cover', label: 'LinkedIn Page cover (1512 × 256)', width: 1512, height: 256, groups: ['linkedin-banner'], source: 'official' },
  // YouTube recommends 3840 × 2160 thumbnails (2160 × 3840 for Shorts), at least 640 px wide, up to 50 MB.
  { value: 'youtube-thumbnail-4k', label: 'YouTube thumbnail, 4K (3840 × 2160)', width: 3840, height: 2160, groups: ['youtube-thumbnail'], source: 'official' },
  { value: 'youtube-thumbnail-hd', label: 'YouTube thumbnail, Full HD (1920 × 1080)', width: 1920, height: 1080, groups: ['youtube-thumbnail'], source: 'derived' },
  { value: 'youtube-thumbnail-720', label: 'YouTube thumbnail, HD (1280 × 720)', width: 1280, height: 720, groups: ['youtube-thumbnail'], source: 'convention' },
  { value: 'youtube-shorts-thumbnail', label: 'YouTube Shorts thumbnail, 9:16 (2160 × 3840)', width: 2160, height: 3840, groups: ['youtube-thumbnail'], source: 'official' },
  // YouTube banner: 2560 × 1440 recommended, 2048 × 1152 minimum, 6 MB or smaller.
  { value: 'youtube-banner', label: 'YouTube channel banner (2560 × 1440)', width: 2560, height: 1440, groups: ['youtube-banner'], source: 'official' },
  { value: 'youtube-banner-min', label: 'YouTube channel banner, smallest allowed (2048 × 1152)', width: 2048, height: 1152, groups: ['youtube-banner'], source: 'official' },
  // X recommends 400 × 400 and LinkedIn asks for at least 400 × 400. 800 × 800 is a common larger choice.
  { value: 'profile-400', label: 'Profile picture (400 × 400)', width: 400, height: 400, groups: ['profile'], source: 'official' },
  { value: 'profile-800', label: 'Profile picture, large (800 × 800)', width: 800, height: 800, groups: ['profile'], source: 'convention' },
  // Meta: link-share images of at least 1200 × 630 display best (1.91:1).
  { value: 'og-image', label: 'Link preview / Open Graph (1200 × 630)', width: 1200, height: 630, groups: ['other'], source: 'official' },
  { value: 'facebook-cover', label: 'Facebook Page cover (851 × 315)', width: 851, height: 315, groups: ['other'], source: 'convention' },
  { value: 'pinterest-pin', label: 'Pinterest pin, 2:3 (1000 × 1500)', width: 1000, height: 1500, groups: ['other'], source: 'convention' },
]

/** What each platform page should say about its sizes (shown as help under the first option). */
export const SIZE_NOTES = {
  'instagram-post': 'Instagram shows feed photos from 1.91:1 (landscape) to 4:5 (portrait). Profile grids crop posts to taller tiles, so keep faces and text away from the edges.',
  story: 'Stories, reels and TikTok cover the whole screen. Keep text away from the top and bottom, where the app puts its buttons.',
  'x-post': 'X shows a single photo uncropped when it is between 2:1 and 3:4. Photos can be up to 5 MB.',
  'x-header': 'X recommends 1500 × 500. Some screens hide about 60 px at the top and bottom, so keep text near the middle.',
  'linkedin-post': 'LinkedIn recommends 1200 × 627 for post images and accepts shapes from 3:1 to 2:3.',
  'linkedin-banner': 'Your profile photo covers the lower left of a profile background, so keep text to the right.',
  'youtube-thumbnail': 'YouTube recommends 3840 × 2160 and accepts files up to 50 MB. A smaller size is fine when your picture is small: enlarging adds no detail.',
  'youtube-banner': 'Only the middle shows on every device: keep text and logos inside about 1546 × 423 px at 2560 × 1440 (YouTube gives 1235 × 338 at the smallest size). YouTube accepts banners up to 6 MB.',
  profile: 'Most apps show profile pictures as circles, so keep the face in the middle.',
}

// ── Text limits ───────────────────────────────────────────────────────────
// `count` names the way the platform counts (see count.js):
//   x          X's weighted count: most letters 1, emoji and CJK 2, every link 23
//   threads    characters, with each emoji counted as its UTF-8 bytes (usually 4)
//   graphemes  characters as people see them (an emoji with a skin tone is 1)
//   mastodon   characters; links count 23 and @user@server counts as @user
//   utf16      what most apps count when they do not say: emoji usually count 2

export const TEXT_LIMITS = [
  // Posts and captions
  { id: 'x-post', name: 'X post', limit: 280, count: 'x', group: 'posts', source: 'official' },
  { id: 'threads-post', name: 'Threads post', limit: 500, count: 'threads', group: 'posts', source: 'official' },
  { id: 'bluesky-post', name: 'Bluesky post', limit: 300, count: 'graphemes', group: 'posts', source: 'official' },
  { id: 'mastodon-post', name: 'Mastodon post', limit: 500, count: 'mastodon', group: 'posts', source: 'official', note: 'servers can set another limit' },
  { id: 'instagram-caption', name: 'Instagram caption', limit: 2200, count: 'utf16', group: 'posts', source: 'official' },
  { id: 'tiktok-caption', name: 'TikTok caption', limit: 2200, count: 'utf16', group: 'posts', source: 'official', note: 'the app may allow more on some accounts' },
  { id: 'linkedin-post', name: 'LinkedIn post', limit: 3000, count: 'utf16', group: 'posts', source: 'convention' },
  { id: 'facebook-post', name: 'Facebook post', limit: 63206, count: 'utf16', group: 'posts', source: 'convention' },
  { id: 'youtube-description', name: 'YouTube description', limit: 5000, count: 'utf16', group: 'posts', source: 'official' },
  { id: 'pinterest-description', name: 'Pinterest pin description', limit: 800, count: 'utf16', group: 'posts', source: 'official' },
  // Titles and bios
  { id: 'youtube-title', name: 'YouTube title', limit: 100, count: 'utf16', group: 'profiles', source: 'official' },
  { id: 'pinterest-title', name: 'Pinterest pin title', limit: 100, count: 'utf16', group: 'profiles', source: 'official' },
  { id: 'x-bio', name: 'X bio', limit: 160, count: 'utf16', group: 'profiles', source: 'convention' },
  { id: 'instagram-bio', name: 'Instagram bio', limit: 150, count: 'utf16', group: 'profiles', source: 'convention' },
  { id: 'threads-bio', name: 'Threads bio', limit: 150, count: 'utf16', group: 'profiles', source: 'convention' },
  { id: 'tiktok-bio', name: 'TikTok bio', limit: 80, count: 'utf16', group: 'profiles', source: 'convention' },
  { id: 'bluesky-bio', name: 'Bluesky bio', limit: 256, count: 'graphemes', group: 'profiles', source: 'official' },
  { id: 'linkedin-headline', name: 'LinkedIn headline', limit: 220, count: 'utf16', group: 'profiles', source: 'convention' },
  { id: 'linkedin-about', name: 'LinkedIn About section', limit: 2600, count: 'utf16', group: 'profiles', source: 'convention' },
  { id: 'youtube-channel-description', name: 'YouTube channel description', limit: 1000, count: 'utf16', group: 'profiles', source: 'convention' },
]

// ── Hashtags, mentions and links ──────────────────────────────────────────

export const INSTAGRAM_HASHTAG_LIMIT = 5 // reported: since December 2025 (the API docs still say 30)
export const TIKTOK_HASHTAG_LIMIT = 5 // reported: rolled out from August 2025 ("Maximum 5 hashtags" in the app)
export const INSTAGRAM_MENTION_LIMIT = 20 // official: Instagram API caption rules
export const THREADS_TOPIC_TAGS = 1 // official: one topic tag per post
export const THREADS_LINK_LIMIT = 5 // official: posts with more than 5 links fail
export const YOUTUBE_HASHTAG_LIMIT = 60 // official: more than 60 and YouTube ignores them all
export const X_SUGGESTED_HASHTAGS = 2 // official advice, not a limit

/**
 * Hashtag rules per platform, for the hashtag tools. `max` is a rule and `over` says
 * what happens past it; `suggested` is advice only.
 */
export const HASHTAG_RULES = [
  { id: 'instagram', name: 'Instagram post or reel', max: INSTAGRAM_HASHTAG_LIMIT, over: 'Over Instagram’s limit', rule: '5 per post (since December 2025)', source: 'reported' },
  { id: 'tiktok', name: 'TikTok post', max: TIKTOK_HASHTAG_LIMIT, over: 'Over TikTok’s limit', rule: '5 per post (since 2025)', source: 'reported' },
  { id: 'threads', name: 'Threads post', max: THREADS_TOPIC_TAGS, over: 'Only the first becomes the topic', rule: '1 topic tag per post', source: 'official' },
  { id: 'x', name: 'X post', suggested: X_SUGGESTED_HASHTAGS, rule: 'No limit; X suggests 2 or fewer', source: 'official' },
  { id: 'youtube', name: 'YouTube video', max: YOUTUBE_HASHTAG_LIMIT, over: 'YouTube would ignore them all', rule: 'Over 60 and YouTube ignores them all', source: 'official' },
]
