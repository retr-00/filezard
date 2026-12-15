// Registry entries for the "social" group. See ../index.js and docs/adding-tools.md.
// Platform sizes and limits live in one dated file: src/specs/social/platform-data.js.
import {
  Scaling, Square, Smartphone, RectangleHorizontal, PanelTop, GalleryHorizontal, Wallpaper, MonitorPlay, TvMinimalPlay,
  CircleUserRound, Megaphone, LayoutTemplate, TextCursorInput, Tags, Hash, Share2, Captions, WrapText, MessagesSquare,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const resizeSpecs = () => import('../../specs/social/image-resize.js')
const cardSpecs = () => import('../../specs/social/post-image.js')
const countSpecs = () => import('../../specs/social/count.js')
const hashtagSpecs = () => import('../../specs/social/hashtags.js')
const captionSpecs = () => import('../../specs/social/caption.js')
const threadSpecs = () => import('../../specs/social/thread.js')
const shareSpecs = () => import('../../specs/social/share-links.js')

const image = name => bindSpec('image', resizeSpecs, name)
const text = (module, name) => bindSpec('text', module, name)

const sizeKeywords = ['image size', 'resize image', 'crop to size', 'social media image size']

export default [
  // ── Images in platform sizes ────────────────────────────────────────────
  {
    id: 'social-media-image-resizer', name: 'Social Media Image Resizer', icon: Scaling, kind: 'image',
    desc: 'Resize and crop photos to exact sizes for Instagram, X, LinkedIn, YouTube, Pinterest and more',
    keywords: [...sizeKeywords, 'resize for social media', 'blur background', 'fit without cropping', 'facebook cover size', 'pinterest pin size', 'tiktok size', 'open graph image size'],
    load: image('socialImageResizer'),
  },
  {
    id: 'instagram-post-resizer', name: 'Instagram Post Resizer', icon: Square, kind: 'image',
    desc: 'Fit or crop a photo to Instagram’s square, portrait and landscape post sizes',
    keywords: [...sizeKeywords, 'resize for instagram', 'instagram post size', 'instagram 4:5', '1080x1350', '1080x1080', 'instagram no crop'],
    load: image('instagramPostResizer'),
  },
  {
    id: 'instagram-story-resizer', name: 'Instagram Story Resizer', icon: Smartphone, kind: 'image',
    desc: 'Turn any photo into a 1080 × 1920 story or reel image, cropped or on a blurred background',
    keywords: [...sizeKeywords, 'instagram story size', '9:16', '1080x1920', 'reels cover', 'tiktok image size', 'vertical photo'],
    load: image('instagramStoryResizer'),
  },
  {
    id: 'x-post-image-resizer', name: 'X Post Image Resizer', icon: RectangleHorizontal, kind: 'image',
    desc: 'Size photos for posts on X (Twitter) so they show uncropped in the timeline',
    keywords: [...sizeKeywords, 'twitter image size', 'tweet image size', 'x image size', '16:9', '1600x900'],
    load: image('xPostImageResizer'),
  },
  {
    id: 'x-header-resizer', name: 'X Header Resizer', icon: PanelTop, kind: 'image',
    desc: 'Make a 1500 × 500 header image for your X (Twitter) profile',
    keywords: [...sizeKeywords, 'twitter header', 'twitter banner', 'x banner', '1500x500', 'header photo'],
    load: image('xHeaderResizer'),
  },
  {
    id: 'linkedin-post-image-resizer', name: 'LinkedIn Post Image Resizer', icon: GalleryHorizontal, kind: 'image',
    desc: 'Size images for LinkedIn posts: 1200 × 627 landscape, square or portrait',
    keywords: [...sizeKeywords, 'linkedin image size', 'linkedin post size', '1200x627', 'linkedin photo'],
    load: image('linkedinPostImageResizer'),
  },
  {
    id: 'linkedin-banner-resizer', name: 'LinkedIn Banner Resizer', icon: Wallpaper, kind: 'image',
    desc: 'Make a 1584 × 396 profile background or a 1512 × 256 Page cover for LinkedIn',
    keywords: [...sizeKeywords, 'linkedin background photo', 'linkedin cover photo', 'linkedin banner size', '1584x396', 'company page cover'],
    load: image('linkedinBannerResizer'),
  },
  {
    id: 'youtube-thumbnail-resizer', name: 'YouTube Thumbnail Resizer', icon: MonitorPlay, kind: 'image',
    desc: 'Fit an image to YouTube’s 16:9 thumbnail sizes, up to 3840 × 2160, or to a Shorts thumbnail',
    keywords: [...sizeKeywords, 'youtube thumbnail size', '1280x720', '3840x2160', 'shorts thumbnail', 'video thumbnail'],
    load: image('youtubeThumbnailResizer'),
  },
  {
    id: 'youtube-banner-resizer', name: 'YouTube Banner Resizer', icon: TvMinimalPlay, kind: 'image',
    desc: 'Make a 2560 × 1440 YouTube channel banner from any picture, cropped or on a blurred copy',
    keywords: [...sizeKeywords, 'youtube channel art', 'youtube banner size', '2560x1440', 'channel banner', 'youtube header'],
    load: image('youtubeBannerResizer'),
  },
  {
    id: 'profile-picture-cropper', name: 'Profile Picture Cropper', icon: CircleUserRound, kind: 'image',
    desc: 'Crop a photo into a square or round profile picture for any social app',
    keywords: ['profile picture maker', 'pfp maker', 'avatar', 'circle crop', 'round profile picture', 'dp maker', '400x400', 'transparent png'],
    load: image('profilePictureCropper'),
  },

  // ── Graphics ────────────────────────────────────────────────────────────
  {
    id: 'social-post-image-maker', name: 'Social Post Image Maker', icon: Megaphone, kind: 'visual',
    desc: 'Make headline and quote images for posts, stories and pins, then download a PNG',
    keywords: ['quote image maker', 'quote card', 'text to image', 'instagram post maker', 'social media graphic', 'text post image'],
    guide: {
      steps: [
        'Type your headline or quote and pick a size.',
        'Choose a layout, font and colours, or press Shuffle for a new colour set.',
        'Download the PNG and add it to your post.',
      ],
      features: ['Text shrinks to fit', 'Post, story and pin sizes', 'Uses the fonts on your device', 'Made in your browser'],
    },
    load: bindSpec('visual', cardSpecs, 'socialPostImage'),
  },
  {
    id: 'open-graph-image-maker', name: 'Open Graph Image Maker', icon: LayoutTemplate, kind: 'visual',
    desc: 'Make a 1200 × 630 link preview image and the meta tags that point to it',
    keywords: ['og image generator', 'og image maker', 'link preview image', 'social card', 'twitter card image', 'meta image', '1200x630'],
    load: bindSpec('visual', cardSpecs, 'openGraphImage'),
  },

  // ── Text ────────────────────────────────────────────────────────────────
  {
    id: 'social-character-counter', name: 'Social Media Character Counter', icon: TextCursorInput, kind: 'stats',
    desc: 'Check a post, caption or bio against the limits of X, Threads, Bluesky, Instagram, LinkedIn and YouTube',
    keywords: ['tweet character counter', 'twitter character count', 'instagram caption length', 'character limit', 'threads character limit', 'bluesky character count', 'linkedin character count', 'youtube title length'],
    load: text(countSpecs, 'socialCharacterCounter'),
  },
  {
    id: 'hashtag-organizer', name: 'Hashtag Organizer & Counter', icon: Tags, kind: 'text',
    desc: 'Remove duplicate hashtags, sort and count them, cap the list and split it into sets',
    keywords: ['remove duplicate hashtags', 'hashtag counter', 'count hashtags', 'hashtag sets', 'sort hashtags', 'instagram hashtag limit', 'hashtag list'],
    load: text(hashtagSpecs, 'hashtagOrganizer'),
  },
  {
    id: 'text-to-hashtags', name: 'Text to Hashtags', icon: Hash, kind: 'text',
    desc: 'Turn words and phrases into clean hashtags like #SummerVibes',
    keywords: ['hashtag formatter', 'make hashtags', 'hashtag maker', 'convert words to hashtags', 'capitalized hashtags', 'add hashtag symbol'],
    load: text(hashtagSpecs, 'textToHashtags'),
  },
  {
    id: 'social-caption-formatter', name: 'Social Caption Formatter', icon: Captions, kind: 'text',
    desc: 'Tidy captions for Instagram, TikTok and LinkedIn: keep blank lines, move hashtags and check limits',
    keywords: ['instagram caption formatter', 'caption spacing', 'hashtags at the end', 'tiktok caption', 'linkedin post formatting', 'caption line breaks'],
    load: text(captionSpecs, 'captionFormatter'),
  },
  {
    id: 'caption-line-breaks', name: 'Caption Line Break Generator', icon: WrapText, kind: 'text',
    desc: 'Keep blank lines and line breaks when you paste a caption or bio into Instagram and other apps',
    keywords: ['instagram line break', 'line break generator', 'blank line instagram', 'instagram spacing', 'invisible character', 'bio line breaks', 'paragraph breaks'],
    load: text(captionSpecs, 'captionLineBreaks'),
  },
  {
    id: 'thread-maker', name: 'Thread Maker', icon: MessagesSquare, kind: 'text',
    desc: 'Split long text into numbered posts that fit X, Threads, Bluesky or Mastodon',
    keywords: ['thread splitter', 'tweet splitter', 'split text into tweets', 'twitter thread maker', 'tweetstorm', 'thread generator', 'bluesky thread'],
    guide: {
      steps: [
        'Paste your text, or open a text file. A line with only --- starts a new post.',
        'Pick where you will post. Each post is counted the way that app counts it and numbered 1/5, 2/5 and so on.',
        'Copy the thread, or read each post and its length in the table.',
      ],
      features: ['X, Threads, Bluesky and Mastodon', 'Breaks at the end of sentences', 'Links are never split', 'Nothing is sent to a server'],
    },
    load: text(threadSpecs, 'threadMaker'),
  },
  {
    id: 'social-share-links', name: 'Social Share Link Generator', icon: Share2, kind: 'generator',
    desc: 'Build share links for X, Facebook, LinkedIn, WhatsApp, Bluesky and more, for buttons on your site',
    keywords: ['share link generator', 'share button', 'tweet link', 'whatsapp share link', 'facebook share link', 'linkedin share url', 'click to tweet', 'web intent'],
    guide: {
      steps: [
        'Paste the link of the page you want people to share, and add a title or a few words if you like.',
        'Choose how to write the links: plain, as HTML for a web page, or as Markdown.',
        'Copy the links into your site or newsletter, or open one to test it.',
      ],
      features: ['X, Facebook, LinkedIn, Threads, Bluesky and more', 'Plain links: no scripts or trackers', 'HTML and Markdown ready', 'Nothing is sent while you build them'],
    },
    load: text(shareSpecs, 'shareLinkGenerator'),
  },
]
