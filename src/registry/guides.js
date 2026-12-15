// How-to steps and feature highlights for tools that predate per-entry guides.
// New tools can put a guide on their registry entry instead.
export const TOOL_GUIDES = {
  'word-to-pdf': {
    steps: [
      'Upload a Word document in .docx format.',
      'The document is laid out in your browser exactly as it appears in Word.',
      'Click Convert to PDF and download the result.',
    ],
    features: ['Keeps fonts, tables & images', 'Page breaks preserved', 'No upload to servers', 'Works offline once loaded'],
  },
  resize: {
    steps: [
      'Upload your image by dragging it into the box above or clicking to browse.',
      'Choose your desired dimensions — set width and height in pixels, scale by percentage, or pick a preset size.',
      'Click the Resize button and download your resized image instantly.',
    ],
    features: ['Custom pixel dimensions', 'Percentage scaling', 'Preset sizes for social media', 'Maintains aspect ratio'],
  },
  compress: {
    steps: [
      'Drop your image into the upload area or click to select a file from your device.',
      'Adjust the quality slider to balance between file size and image clarity.',
      'Hit Compress and save the optimized image — dramatically smaller with minimal quality loss.',
    ],
    features: ['Adjustable quality level', 'Lossy & lossless compression', 'Supports JPG, PNG, and WebP', 'Instant file-size preview'],
  },
  crop: {
    steps: [
      'Upload the image you want to crop.',
      'Draw the crop region freehand or lock it to a specific aspect ratio (16:9, 1:1, 4:3, etc.).',
      'Apply the crop and download the trimmed result.',
    ],
    features: ['Freeform crop', 'Locked aspect ratios', 'Pixel-precise controls', 'Live preview'],
  },
  rotate: {
    steps: [
      'Load the image you want to rotate or flip.',
      'Choose 90°, 180°, 270° rotation, or flip horizontally / vertically.',
      'Download the transformed image.',
    ],
    features: ['90° / 180° / 270° rotation', 'Horizontal & vertical flip', 'Custom angle rotation', 'Non-destructive editing'],
  },
  watermark: {
    steps: [
      'Upload the image you want to watermark.',
      'Enter your watermark text or upload a logo, then adjust position, size, and opacity.',
      'Apply the watermark and download the protected image.',
    ],
    features: ['Text or image watermark', 'Adjustable opacity', 'Custom positioning', 'Font & color options'],
  },
  filters: {
    steps: [
      'Upload the image you want to enhance.',
      'Adjust filters like brightness, contrast, saturation, blur, and sharpness using the sliders.',
      'Preview the changes live and download your edited image.',
    ],
    features: ['Brightness & contrast', 'Saturation & hue', 'Blur & sharpen', 'Real-time preview'],
  },
  annotate: {
    steps: [
      'Upload the image you want to annotate.',
      'Use the canvas tools to add text labels, arrows, rectangles, or freehand drawings.',
      'Save and download the annotated image.',
    ],
    features: ['Text overlays', 'Arrows & shapes', 'Freehand drawing', 'Color & size options'],
  },
  meme: {
    steps: [
      'Upload a base image or pick a blank canvas.',
      'Type your top text and bottom text in the classic meme style.',
      'Customize font size and style, then download your meme.',
    ],
    features: ['Classic top/bottom text', 'Custom font sizes', 'Impact-style lettering', 'Instant meme download'],
  },
  base64: {
    steps: [
      'Upload the image you want to encode.',
      'The tool instantly generates the Base64-encoded string.',
      'Copy the string or the ready-to-use HTML/CSS data-URI snippet.',
    ],
    features: ['Instant encoding', 'Data-URI output', 'Copy to clipboard', 'Supports all image formats'],
  },
  bulk: {
    steps: [
      'Upload multiple images at once by dragging them into the upload area.',
      'Set shared options for resizing dimensions and compression quality.',
      'Process all images in one click and download them as a ZIP archive.',
    ],
    features: ['Batch resize & compress', 'ZIP download', 'Consistent output settings', 'Handles dozens of files'],
  },
  'merge-pdf': {
    steps: [
      'Upload two or more PDF files.',
      'Drag to rearrange them in the order you want.',
      'Click Merge and download the combined PDF.',
    ],
    features: ['Unlimited files', 'Drag-to-reorder', 'Preserves formatting', 'Single merged output'],
  },
  'split-pdf': {
    steps: [
      'Upload the PDF you want to split.',
      'Specify the page ranges or split interval (e.g., every 5 pages).',
      'Download each segment as a separate PDF file.',
    ],
    features: ['Split by page range', 'Split at fixed intervals', 'Extract single pages', 'Multiple output files'],
  },
  'pdf-to-image': {
    steps: [
      'Upload the PDF whose pages you want as images.',
      'Select the output image format (PNG or JPG) and resolution.',
      'Export and download each page as a high-quality image file.',
    ],
    features: ['PNG & JPG output', 'Custom resolution / DPI', 'All pages at once', 'High-fidelity rendering'],
  },
  'rotate-pdf': {
    steps: [
      'Upload the PDF with pages you want rotated.',
      'Select specific pages and choose the rotation angle (90°, 180°, 270°).',
      'Apply the rotation and download the updated PDF.',
    ],
    features: ['Rotate individual pages', '90° / 180° / 270° angles', 'Bulk page rotation', 'Keeps all other content intact'],
  },
  'page-numbers': {
    steps: [
      'Upload the PDF you want to number.',
      'Choose number position (header or footer), alignment, font, and starting number.',
      'Apply page numbers and download the updated PDF.',
    ],
    features: ['Header or footer placement', 'Custom starting number', 'Font & size options', 'Alignment control'],
  },
  'protect-pdf': {
    steps: [
      'Upload the PDF you want to secure.',
      'Enter a strong password and choose whether to allow printing, copying and editing.',
      'Download the password-protected PDF — recipients will need the password to open it.',
    ],
    features: ['AES-256 encryption', 'Custom password', 'Optional print, copy and edit restrictions', 'Re-protects already locked PDFs'],
  },
  'unlock-pdf': {
    steps: [
      'Upload the password-protected PDF.',
      'Enter the document password if it needs one to open.',
      'Download the unlocked, unprotected version of the PDF.',
    ],
    features: ['Removes a password you know', 'Removes print, copy and edit restrictions', 'Supports RC4, AES-128 and AES-256', 'Preserves all content'],
  },
  'pdf-metadata': {
    steps: [
      'Upload any PDF file.',
      'View detailed metadata including title, author, creation date, page count, and file size.',
      'Use the information for cataloging, auditing, or troubleshooting.',
    ],
    features: ['Page count & file size', 'Author & title info', 'Creation & modification dates', 'PDF version details'],
  },
}
