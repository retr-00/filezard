// Registry entries for the "dev-misc" group. See ../index.js and docs/adding-tools.md.
import {
  Fingerprint, MonitorSmartphone, Keyboard, GitBranch, Tag, Network, Split, ArrowRightLeft, Globe, Binary, FileLock2, SquareCode, MoveHorizontal,
  FileDigit, Ruler, Proportions, Grid3x3, Shell, BetweenHorizontalStart, ALargeSmall,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const networkSpecs = () => import('../../specs/dev/dev-misc-network.js')
const semverSpecs = () => import('../../specs/dev/dev-misc-semver.js')
const chmodSpecs = () => import('../../specs/dev/dev-misc-chmod.js')
const unitSpecs = () => import('../../specs/dev/dev-misc-css-units.js')
const clampSpecs = () => import('../../specs/dev/dev-misc-clamp.js')
const gridSpecs = () => import('../../specs/dev/dev-misc-grid.js')
const userAgentSpecs = () => import('../../specs/dev/dev-misc-useragent.js')
const codeImageSpecs = () => import('../../specs/dev/dev-misc-code-image.js')

const networkKeywords = ['ip address', 'network', 'cidr', 'subnet']
const cssKeywords = ['css units', 'responsive design', 'web design']

export default [
  // ── Browser and device ──────────────────────────────────────────────────
  {
    id: 'user-agent-parser', name: 'User Agent Parser', icon: Fingerprint, kind: 'text',
    desc: 'See which browser, system and device a User-Agent string claims, for your own browser or any you paste',
    keywords: ['user agent', 'what is my user agent', 'ua string', 'user agent checker', 'browser detection', 'bot detection', 'useragent', 'log analysis'],
    load: bindSpec('text', userAgentSpecs, 'userAgentParser'),
    guide: {
      steps: [
        'Your own browser\'s User-Agent is read and explained straight away.',
        'To check others, paste User-Agent strings into the box, one per line, for example from a server log.',
        'Read the browser, system, device and bot details, and copy them as text, JSON or CSV.',
      ],
      features: ['Many strings at once', 'Spots bots and scripts', 'Explains frozen versions', 'Nothing is sent to a server'],
    },
  },
  {
    id: 'browser-info', name: 'Browser & Device Info', icon: MonitorSmartphone, kind: 'live',
    desc: 'See your browser, system, screen and window size, language, time zone and supported web features',
    keywords: ['what is my browser', 'browser version', 'screen resolution', 'viewport size', 'device pixel ratio', 'my user agent', 'device info', 'webgl', 'time zone', 'client hints'],
    load: () => import('../../tools/dev/dev-misc/BrowserInfoTool.jsx'),
    guide: {
      steps: [
        'Open the page: everything your browser reports is listed straight away.',
        'Resize or rotate the window, or change a display setting, and the details update.',
        'Copy everything or download it as text, for example to attach to a bug report.',
      ],
      features: ['Windows 11 detection', 'Screen, window and pixel ratio', 'Web feature support at a glance', 'Nothing leaves your device'],
    },
  },
  {
    id: 'keyboard-tester', name: 'Keyboard Tester', icon: Keyboard, kind: 'live',
    desc: 'Press keys to check that each one works and see its event.key, event.code and keyCode values',
    keywords: ['keyboard test', 'key tester', 'keycode', 'javascript keycode', 'event.key', 'event.code', 'key event viewer', 'stuck key', 'keyboard checker'],
    load: () => import('../../tools/dev/dev-misc/KeyboardTesterTool.jsx'),
    guide: {
      steps: [
        'Click the test area so it has focus.',
        'Press keys: each one lights up on the keyboard and its event details appear.',
        'Keep going until every key is green, or copy the event.key and event.code checks for your code.',
      ],
      features: ['Full 104-key layout', 'Works with any language layout', 'Event history', 'Nothing is recorded or sent'],
    },
  },

  // ── Versions and permissions ────────────────────────────────────────────
  {
    id: 'semver-calculator', name: 'SemVer Calculator', icon: GitBranch, kind: 'text',
    desc: 'Check versions against npm ranges like ^1.2.0 and ~2.3, and bump, compare or sort semantic versions',
    keywords: ['semver', 'semantic versioning', 'npm version range', 'caret range', 'tilde range', 'version compare', 'bump version', 'semver checker', 'version sort'],
    load: bindSpec('text', semverSpecs, 'semverCalculator'),
    guide: {
      steps: [
        'Paste versions, one per line.',
        'Choose what to do: check them against a range, sort, bump, compare or parse them.',
        'Read which versions match and why, and copy the result.',
      ],
      features: ['npm range rules (^, ~, x, ||)', 'Explains every mismatch', 'Pre-release handling', 'Runs in your browser'],
    },
  },
  {
    id: 'semver-parser', name: 'SemVer Parser & Validator', icon: Tag, kind: 'text',
    desc: 'Split versions into major, minor, patch, pre-release and build, and see why invalid ones fail',
    keywords: ['semver', 'semantic version', 'version validator', 'parse version', 'is this valid semver', 'version string'],
    load: bindSpec('text', semverSpecs, 'semverParser'),
    guide: {
      steps: [
        'Type or paste a version such as 2.1.0-rc.1+build.42, or several, one per line.',
        'Read each part, or the reason a version is not valid SemVer and the closest valid one.',
        'Copy the parsed versions as JSON.',
      ],
      features: ['SemVer 2.0.0 rules', 'Clear error reasons', 'Bulk checking', 'Runs in your browser'],
    },
  },
  {
    id: 'chmod-calculator', name: 'Chmod Calculator', icon: FileLock2, kind: 'calc',
    desc: 'Work out Unix file permissions as 755 or rwxr-xr-x, read existing modes and get the chmod command',
    keywords: ['chmod', 'file permissions', 'unix permissions', 'linux permissions', '755', '644', 'rwx', 'octal permissions', 'setuid', 'sticky bit'],
    load: bindSpec('calc', chmodSpecs, 'chmodCalculator'),
  },

  // ── Networking ──────────────────────────────────────────────────────────
  {
    id: 'subnet-calculator', name: 'Subnet Calculator', icon: Network, kind: 'calc',
    desc: 'Find the network, broadcast address, host range, masks and host count for any IPv4 or IPv6 CIDR',
    keywords: [...networkKeywords, 'cidr calculator', 'ip subnet calculator', 'subnet mask', 'netmask', 'wildcard mask', 'ipv4', 'broadcast address', 'host range'],
    load: bindSpec('calc', networkSpecs, 'subnetCalculator'),
  },
  {
    id: 'subnet-splitter', name: 'Subnet Splitter (VLSM)', icon: Split, kind: 'calc',
    desc: 'Split a network into equal subnets, or into subnets sized for each group of hosts (VLSM)',
    keywords: [...networkKeywords, 'vlsm calculator', 'split cidr', 'cidr splitter', 'subnetting', 'divide network'],
    load: bindSpec('calc', networkSpecs, 'subnetSplitter'),
  },
  {
    id: 'ip-range-to-cidr', name: 'IP Range to CIDR', icon: ArrowRightLeft, kind: 'text',
    desc: 'Turn IP address ranges into the shortest list of CIDR blocks, for IPv4 and IPv6',
    keywords: [...networkKeywords, 'range to cidr', 'cidr aggregate', 'merge cidr', 'ip range', 'firewall rules', 'allowlist'],
    load: bindSpec('text', networkSpecs, 'ipRangeToCidr'),
    guide: {
      steps: [
        'Paste ranges, one per line, such as 192.168.1.5 - 192.168.1.20.',
        'Turn on merging to combine overlapping and touching ranges first.',
        'Copy or download the CIDR blocks.',
      ],
      features: ['IPv4 and IPv6', 'Shortest possible list', 'Many ranges at once', 'Runs in your browser'],
    },
  },
  {
    id: 'ipv6-calculator', name: 'IPv6 Calculator', icon: Globe, kind: 'calc',
    desc: 'Shorten or expand an IPv6 address and see its network, range, type and reverse DNS name',
    keywords: [...networkKeywords, 'ipv6 subnet calculator', 'ipv6 expand', 'ipv6 compress', 'ipv6 cidr', 'ip6.arpa', 'eui-64'],
    load: bindSpec('calc', networkSpecs, 'ipv6Calculator'),
  },
  {
    id: 'ip-address-converter', name: 'IP Address Converter', icon: Binary, kind: 'calc',
    desc: 'Convert an IPv4 address to and from decimal, hex, binary, octal and IPv6 forms',
    keywords: [...networkKeywords, 'ip to decimal', 'decimal to ip', 'ip to binary', 'ip to hex', 'ipv4 to ipv6', 'ip to integer'],
    load: bindSpec('calc', networkSpecs, 'ipAddressConverter'),
  },

  // ── Files and code ──────────────────────────────────────────────────────
  {
    id: 'hex-viewer', name: 'Hex Viewer', icon: FileDigit, kind: 'live',
    desc: 'Look inside any file or text byte by byte, with offsets, characters, search and a data inspector',
    keywords: ['hex editor', 'hex dump', 'binary viewer', 'xxd', 'hexdump', 'file bytes', 'magic number', 'file signature'],
    load: () => import('../../tools/dev/dev-misc/HexViewerTool.jsx'),
    guide: {
      steps: [
        'Open a file of any size, or switch to typing text and choose its encoding.',
        'Page through the bytes, jump to an offset, or search for text or hex bytes.',
        'Click a byte to read it as numbers and characters, and copy or download the dump.',
      ],
      features: ['Large files, read a page at a time', 'Data inspector', 'File type detection', 'Files never leave your device'],
    },
  },
  {
    id: 'code-to-image', name: 'Code to Image', icon: SquareCode, kind: 'visual',
    desc: 'Turn a code snippet into a syntax-highlighted PNG with a window frame and a background',
    keywords: ['code screenshot', 'code snippet image', 'syntax highlighting', 'share code', 'code png', 'code picture'],
    load: bindSpec('visual', codeImageSpecs, 'codeToImage'),
    guide: {
      steps: [
        'Paste your code and pick its language, or let it be detected.',
        'Choose a colour theme, background, text size and window frame.',
        'Download the image as a PNG.',
      ],
      features: ['21 languages plus plain text', 'Six colour themes', 'Sharp 2× and 3× images', 'Drawn on your device'],
    },
  },

  // ── CSS units and layout ────────────────────────────────────────────────
  {
    id: 'css-clamp-generator', name: 'CSS Clamp Generator', icon: MoveHorizontal, kind: 'visual',
    desc: 'Make fluid CSS sizes with clamp() that grow from a small screen to a large one, with a chart',
    keywords: [...cssKeywords, 'clamp()', 'css clamp', 'fluid spacing', 'fluid typography', 'responsive css', 'vw'],
    load: bindSpec('visual', clampSpecs, 'clampGenerator'),
    guide: {
      steps: [
        'Enter the smallest and largest size, and the screen widths where each applies.',
        'Check the chart to see how the size changes across screen widths.',
        'Copy the CSS.',
      ],
      features: ['rem or px output', 'Growing or shrinking values', 'Size table for common screens', 'Accessibility check for text'],
    },
  },
  {
    id: 'responsive-font-calculator', name: 'Responsive Font Size Calculator', icon: ALargeSmall, kind: 'visual',
    desc: 'Make font sizes that scale with the screen using CSS clamp(), plus a fluid type scale',
    keywords: [...cssKeywords, 'fluid typography', 'fluid type scale', 'clamp font size', 'responsive typography', 'font size calculator'],
    load: bindSpec('visual', clampSpecs, 'responsiveFontSize'),
    guide: {
      steps: [
        'Enter the body text size you want on small and on large screens.',
        'Pick how much bigger each heading step gets on small and large screens.',
        'Copy the font-size rule and the CSS variables for the whole scale.',
      ],
      features: ['Fluid type scale', 'rem output that respects zoom', 'Chart of every step', 'Accessibility check'],
    },
  },
  {
    id: 'px-to-rem', name: 'PX to REM Converter', icon: Ruler, kind: 'calc',
    desc: 'Convert between px, rem, em, pt and % for any root and parent font size',
    keywords: [...cssKeywords, 'rem to px', 'px to em', 'em to px', 'pt to px', 'font size converter'],
    load: bindSpec('calc', unitSpecs, 'pxToRem'),
  },
  {
    id: 'viewport-unit-converter', name: 'Viewport Unit Converter', icon: Proportions, kind: 'calc',
    desc: 'Convert pixels to vw, vh, vmin and vmax and back, for common screen sizes or your own',
    keywords: [...cssKeywords, 'vw to px', 'px to vw', 'vh to px', 'px to vh', 'vmin', 'vmax', 'viewport units'],
    load: bindSpec('calc', unitSpecs, 'viewportUnitConverter'),
  },
  {
    id: '8px-grid-calculator', name: '8px Grid Calculator', icon: Grid3x3, kind: 'calc',
    desc: 'Fit any value to an 8px (or 4px) grid and see the nearest multiples in px and rem',
    keywords: [...cssKeywords, '8pt grid', '8 point grid', '4px grid', 'baseline grid', 'spacing system', 'design grid'],
    load: bindSpec('text', gridSpecs, 'gridCalculator'),
  },
  {
    id: 'spacing-scale-generator', name: 'Spacing Scale Generator', icon: BetweenHorizontalStart, kind: 'generator',
    desc: 'Build a 4px or 8px spacing scale with px and rem values, as CSS, SCSS, JSON tokens or JS',
    keywords: [...cssKeywords, 'spacing calculator', 'spacing system', 'design tokens', 'css variables', 'margin and padding scale'],
    load: bindSpec('text', gridSpecs, 'spacingScaleGenerator'),
  },
  {
    id: 'golden-ratio-calculator', name: 'Golden Ratio Calculator', icon: Shell, kind: 'calc',
    desc: 'Split a length by the golden ratio (1.618), or find the other part and the whole from either side',
    keywords: ['phi', '1.618', 'golden section', 'golden rectangle', 'divine proportion', 'golden scale', 'design proportions'],
    load: bindSpec('calc', unitSpecs, 'goldenRatioCalculator'),
  },
]
