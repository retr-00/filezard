import {
  Image, FileText, Film, Type, Table2, Code2, Palette, FolderArchive, ShieldCheck,
  Calculator, Wrench, Briefcase, Share2,
} from 'lucide-react'

// Display order of the categories on the home page, the menu and in search.
export const CATEGORIES = [
  { id: 'image', name: 'Image Tools', short: 'Images', color: '#4a90d9', icon: Image, subtitle: 'Resize, compress, convert, and edit your images' },
  { id: 'pdf', name: 'PDF Tools', short: 'PDF', color: '#e5322d', icon: FileText, subtitle: 'Merge, split, compress, and manage your PDF documents' },
  { id: 'media', name: 'Video & Audio', short: 'Media', color: '#8e44ad', icon: Film, subtitle: 'Trim, convert, record and inspect video and audio' },
  { id: 'text', name: 'Text Tools', short: 'Text', color: '#16a085', icon: Type, subtitle: 'Count, clean, convert and compare text' },
  { id: 'data', name: 'Data Tools', short: 'Data', color: '#0e7490', icon: Table2, subtitle: 'Convert, clean and analyse CSV, JSON and YAML' },
  { id: 'dev', name: 'Developer Tools', short: 'Developer', color: '#34495e', icon: Code2, subtitle: 'Format, encode, decode and generate code' },
  { id: 'design', name: 'Design Tools', short: 'Design', color: '#d35400', icon: Palette, subtitle: 'Colours, gradients, shadows and CSS generators' },
  { id: 'files', name: 'File Tools', short: 'Files', color: '#2c3e50', icon: FolderArchive, subtitle: 'Zip, inspect, compare and rename files' },
  { id: 'security', name: 'Security Tools', short: 'Security', color: '#c0392b', icon: ShieldCheck, subtitle: 'Passwords, hashes, keys and encryption' },
  { id: 'calc', name: 'Calculators & Converters', short: 'Calculators', color: '#27ae60', icon: Calculator, subtitle: 'Maths, money, health and unit conversions' },
  { id: 'utility', name: 'Everyday Utilities', short: 'Utilities', color: '#f39c12', icon: Wrench, subtitle: 'QR codes, timers, clocks and random pickers' },
  { id: 'business', name: 'Business & Career', short: 'Business', color: '#2b579a', icon: Briefcase, subtitle: 'Invoices, receipts, quotes and résumés' },
  { id: 'social', name: 'Social Media', short: 'Social', color: '#d6336c', icon: Share2, subtitle: 'Post images, captions, hashtags and threads' },
]
