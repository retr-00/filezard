// Registry entries for the "business" group. See ../index.js and docs/adding-tools.md.
import {
  BadgePercent, ChartPie, Tags, ChartNoAxesCombined, Scale, CircleDollarSign, HandCoins,
  Target, Funnel, MousePointerClick, Eye, Coins, ScanSearch,
  FileText, Receipt, ReceiptText, FilePen, ShoppingCart, FileClock, FileMinus, PackageCheck, Wallet, Clock,
  FileUser, Mail,
} from 'lucide-react'
import { bindSpec } from '../bind.js'

// Spec modules, loaded on first use.
const pricingSpecs = () => import('../../specs/business/pricing.js')
const marketingSpecs = () => import('../../specs/business/marketing.js')
const keywordSpecs = () => import('../../specs/business/keywords.js')

// Bespoke components.
const documentBuilder = () => import('../../tools/business/DocumentBuilderTool.jsx')
const resumeBuilder = () => import('../../tools/business/ResumeBuilderTool.jsx')

const calc = (module, name) => bindSpec('calc', module, name)

const marginKeywords = ['margin vs markup', 'markup vs margin', 'gross margin', 'pricing']
const adKeywords = ['advertising', 'ads', 'ppc', 'digital marketing', 'campaign']
const docKeywords = ['pdf', 'template', 'free', 'printable', 'small business', 'freelancer']

const PRIVATE = 'Nothing leaves your device'

/** How-to copy for the document builder pages. */
function documentGuide(noun, { first, features = [] } = {}) {
  return {
    steps: [
      first || `Fill in your details, your customer’s and the lines of the ${noun}. Totals update as you type.`,
      'Choose the currency, tax and discount, then the paper size and accent colour.',
      `Check the preview and download the ${noun} as a PDF. Save as file keeps your details for next time.`,
    ],
    features: [...features, 'Exact preview of the PDF', 'Save and reopen as a file', PRIVATE].slice(0, 4),
  }
}

export default [
  // ── Pricing and sales calculators ───────────────────────────────────────
  {
    id: 'discount-calculator', name: 'Discount Calculator', icon: BadgePercent, kind: 'calc',
    desc: 'Work out a sale price, the money saved, stacked discounts or the original price',
    keywords: ['percent off', 'sale price', 'price after discount', 'double discount', 'savings', 'coupon'],
    load: calc(pricingSpecs, 'discountCalculator'),
  },
  {
    id: 'margin-calculator', name: 'Margin Calculator', icon: ChartPie, kind: 'calc',
    desc: 'Find the gross margin from cost and price, or the price that hits a target margin',
    keywords: [...marginKeywords, 'margin percentage', 'selling price', 'target margin'],
    load: calc(pricingSpecs, 'marginCalculator'),
  },
  {
    id: 'markup-calculator', name: 'Markup Calculator', icon: Tags, kind: 'calc',
    desc: 'Turn a cost and a markup into a selling price, or find the markup from cost and price',
    keywords: [...marginKeywords, 'markup percentage', 'cost plus pricing', 'retail price'],
    load: calc(pricingSpecs, 'markupCalculator'),
  },
  {
    id: 'profit-margin-calculator', name: 'Profit Margin Calculator', icon: ChartNoAxesCombined, kind: 'calc',
    desc: 'Get gross, operating and net profit margins from revenue and costs',
    keywords: ['net profit margin', 'operating margin', 'gross profit', 'income statement', 'profitability'],
    load: calc(pricingSpecs, 'profitMarginCalculator'),
  },
  {
    id: 'break-even-calculator', name: 'Break-even Calculator', icon: Scale, kind: 'calc',
    desc: 'Find how many units or how much in sales you need to cover your costs',
    keywords: ['break even point', 'breakeven', 'contribution margin', 'fixed costs', 'variable costs', 'margin of safety'],
    load: calc(pricingSpecs, 'breakEvenCalculator'),
  },
  {
    id: 'revenue-calculator', name: 'Revenue Calculator', icon: CircleDollarSign, kind: 'calc',
    desc: 'Work out revenue from price and units or customers, or project it with a growth rate',
    keywords: ['sales revenue', 'income', 'revenue projection', 'growth rate', 'forecast', 'average order value'],
    load: calc(pricingSpecs, 'revenueCalculator'),
  },
  {
    id: 'commission-calculator', name: 'Commission Calculator', icon: HandCoins, kind: 'calc',
    desc: 'Calculate sales commission at a flat or tiered rate, with base pay',
    keywords: ['sales commission', 'commission rate', 'tiered commission', 'agent fee', 'earnings'],
    load: calc(pricingSpecs, 'commissionCalculator'),
  },

  // ── Marketing calculators ───────────────────────────────────────────────
  {
    id: 'roas-calculator', name: 'ROAS Calculator', icon: Target, kind: 'calc',
    desc: 'Measure return on ad spend and the break-even ROAS for your margin',
    keywords: [...adKeywords, 'return on ad spend', 'break-even roas', 'ad revenue'],
    load: calc(marketingSpecs, 'roasCalculator'),
  },
  {
    id: 'conversion-rate-calculator', name: 'Conversion Rate Calculator', icon: Funnel, kind: 'calc',
    desc: 'Work out a conversion rate, expected conversions or the traffic you need',
    keywords: ['conversion rate', 'cvr', 'ecommerce', 'landing page', 'sign-up rate', 'revenue per visitor'],
    load: calc(marketingSpecs, 'conversionRateCalculator'),
  },
  {
    id: 'ctr-calculator', name: 'CTR Calculator', icon: MousePointerClick, kind: 'calc',
    desc: 'Work out click-through rate from clicks and impressions, or solve for either',
    keywords: [...adKeywords, 'click through rate', 'click-through rate', 'impressions', 'clicks', 'email ctr'],
    load: calc(marketingSpecs, 'ctrCalculator'),
  },
  {
    id: 'cpm-calculator', name: 'CPM Calculator', icon: Eye, kind: 'calc',
    desc: 'Work out cost per thousand impressions, campaign cost or impressions for a budget',
    keywords: [...adKeywords, 'cost per mille', 'cost per thousand', 'impressions', 'media buying'],
    load: calc(marketingSpecs, 'cpmCalculator'),
  },
  {
    id: 'cpc-calculator', name: 'CPC Calculator', icon: Coins, kind: 'calc',
    desc: 'Work out cost per click, clicks for a budget, or CPC from CPM and CTR',
    keywords: [...adKeywords, 'cost per click', 'pay per click', 'google ads', 'bid'],
    load: calc(marketingSpecs, 'cpcCalculator'),
  },

  // ── Business documents (one builder, a document type per page) ──────────
  {
    id: 'invoice-generator', name: 'Invoice Generator', icon: FileText, kind: 'generator', props: { type: 'invoice' },
    desc: 'Make a professional invoice PDF with line items, tax, discounts and payment details',
    keywords: [...docKeywords, 'invoice maker', 'invoice template', 'billing', 'vat invoice', 'gst invoice', 'balance due'],
    guide: documentGuide('invoice', { features: ['Tax, discounts and part payments'] }),
    load: documentBuilder,
  },
  {
    id: 'receipt-generator', name: 'Receipt Generator', icon: Receipt, kind: 'generator', props: { type: 'receipt' },
    desc: 'Create a payment receipt PDF with items, tax, amount received and change',
    keywords: [...docKeywords, 'receipt maker', 'payment receipt', 'cash receipt', 'sales receipt', 'proof of payment'],
    guide: documentGuide('receipt', { features: ['Amount received and change'] }),
    load: documentBuilder,
  },
  {
    id: 'bill-generator', name: 'Bill Generator', icon: ReceiptText, kind: 'generator', props: { type: 'bill' },
    desc: 'Make a simple bill for a shop, restaurant or service, with tax and a service charge',
    keywords: [...docKeywords, 'simple bill', 'bill maker', 'bill format', 'cash memo', 'restaurant bill'],
    guide: documentGuide('bill', { first: 'Add what was sold, the quantities and prices. A customer name is optional.', features: ['Tax and service charge'] }),
    load: documentBuilder,
  },
  {
    id: 'quote-generator', name: 'Quote Generator', icon: FilePen, kind: 'generator', props: { type: 'quote' },
    desc: 'Create a price quote or estimate PDF with line items, tax and a valid-until date',
    keywords: [...docKeywords, 'quotation', 'estimate', 'price quote', 'estimate template', 'bid', 'proposal pricing'],
    guide: documentGuide('quote', { features: ['Valid-until date and acceptance line'] }),
    load: documentBuilder,
  },
  {
    id: 'purchase-order-generator', name: 'Purchase Order Generator', icon: ShoppingCart, kind: 'generator', props: { type: 'purchase-order' },
    desc: 'Create a purchase order PDF for a supplier, with item codes, delivery date and approval line',
    keywords: [...docKeywords, 'po', 'purchase order template', 'po number', 'procurement', 'supplier order'],
    guide: documentGuide('purchase order', { first: 'Fill in your company as the buyer, the vendor, where to deliver, and the items you are ordering.', features: ['Item codes and approval line'] }),
    load: documentBuilder,
  },
  {
    id: 'proforma-invoice-generator', name: 'Proforma Invoice Generator', icon: FileClock, kind: 'generator', props: { type: 'proforma' },
    desc: 'Make a proforma invoice PDF to quote a sale before delivery, with delivery terms',
    keywords: [...docKeywords, 'pro forma', 'proforma', 'advance invoice', 'export invoice', 'prepayment'],
    guide: documentGuide('proforma invoice', { features: ['Delivery and payment terms'] }),
    load: documentBuilder,
  },
  {
    id: 'credit-note-generator', name: 'Credit Note Generator', icon: FileMinus, kind: 'generator', props: { type: 'credit-note' },
    desc: 'Issue a credit note PDF for returns or corrections, linked to the original invoice',
    keywords: [...docKeywords, 'credit memo', 'refund', 'invoice correction', 'returned goods'],
    guide: documentGuide('credit note', { first: 'Enter the original invoice number, the reason and the lines you are crediting.', features: ['Links to the original invoice'] }),
    load: documentBuilder,
  },
  {
    id: 'packing-slip-generator', name: 'Packing Slip Generator', icon: PackageCheck, kind: 'generator', props: { type: 'packing-slip' },
    desc: 'Make a packing slip PDF listing what is in a shipment, without prices',
    keywords: [...docKeywords, 'packing list', 'delivery note', 'shipping slip', 'dispatch note', 'backorder'],
    guide: documentGuide('packing slip', { first: 'Add the delivery address and each item with the quantity ordered and shipped.', features: ['Quantities only, no prices', 'Backordered items'] }),
    load: documentBuilder,
  },
  {
    id: 'expense-report-generator', name: 'Expense Report Generator', icon: Wallet, kind: 'generator', props: { type: 'expense-report' },
    desc: 'List expenses by date and category, subtract any advance and get a reimbursement report PDF',
    keywords: [...docKeywords, 'expense report', 'expense claim', 'reimbursement', 'travel expenses', 'expense form'],
    guide: documentGuide('expense report', { first: 'Add your name, who the report goes to, and each expense with its date, category and amount.', features: ['Totals by category', 'Advance and reimbursement'] }),
    load: documentBuilder,
  },
  {
    id: 'timesheet-to-invoice', name: 'Timesheet to Invoice', icon: Clock, kind: 'generator', props: { type: 'timesheet' },
    desc: 'Turn hours worked into an invoice PDF: enter time as 1.5 or 1:30 at an hourly rate',
    keywords: [...docKeywords, 'hourly invoice', 'timesheet invoice', 'billable hours', 'freelance invoice', 'hours worked'],
    guide: documentGuide('invoice', { first: 'Set your hourly rate, then add each piece of work with its date and hours (1.5 or 1:30).', features: ['Hours and minutes added exactly'] }),
    load: documentBuilder,
  },

  // ── Career ──────────────────────────────────────────────────────────────
  {
    id: 'resume-builder', name: 'Resume Builder', icon: FileUser, kind: 'generator', props: { mode: 'resume' },
    desc: 'Fill in a form and download a clean, one-column résumé or CV as a PDF',
    keywords: ['résumé', 'cv', 'cv maker', 'curriculum vitae', 'resume template', 'job application', 'ats friendly'],
    guide: {
      steps: [
        'Fill in your details, experience, education and skills, or start from the example.',
        'Pick a template, an accent colour and the paper size while you watch the preview.',
        'Download the PDF. Save as file keeps your résumé so you can update it later.',
      ],
      features: ['One column of real, selectable text', 'Three templates', 'Save and reopen as a file', PRIVATE],
    },
    load: resumeBuilder,
  },
  {
    id: 'cover-letter-builder', name: 'Cover Letter Builder', icon: Mail, kind: 'generator', props: { mode: 'cover-letter' },
    desc: 'Write a cover letter in a clean layout that matches your résumé, and download it as a PDF',
    keywords: ['cover letter', 'cover letter template', 'job application letter', 'motivation letter', 'application letter'],
    guide: {
      steps: [
        'Add your details, or open your saved résumé file to copy them and its design.',
        'Write to the hiring manager: why this job, and what you have done that fits.',
        'Check the preview and download the letter as a PDF.',
      ],
      features: ['Matches your résumé', 'Paragraph and word count', 'Exact preview of the PDF', PRIVATE],
    },
    load: resumeBuilder,
  },
  {
    id: 'job-keyword-matcher', name: 'Job Keyword Matcher', icon: ScanSearch, kind: 'stats',
    desc: 'Compare your résumé with a job ad and see which of its keywords you use and which are missing',
    keywords: ['resume keyword checker', 'resume keywords', 'job description keywords', 'ats keywords', 'resume scanner', 'cv keywords'],
    guide: {
      steps: [
        'Paste the text of your résumé in the first box.',
        'Paste the job ad in the Job description box.',
        'See which of the ad’s keywords your résumé already uses and which are missing.',
      ],
      features: ['Finds two-word phrases', 'Matches plurals and verb forms', 'Weights words the ad repeats', PRIVATE],
    },
    load: bindSpec('text', keywordSpecs, 'jobKeywordMatcher'),
  },
]
