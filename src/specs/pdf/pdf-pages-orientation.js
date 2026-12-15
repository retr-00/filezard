// Pictures on PDF pages the way they are meant to be seen (DOM-free, used by Images to PDF).
//
// Phones often save a photo with its pixels sideways and an EXIF orientation (1 to 8) saying
// how to turn or mirror it. Browsers and image viewers follow it, but PDF readers show a JPEG's
// pixels as stored, so a photo embedded as it is comes out sideways. Here the orientation is read
// first (jpegOrientation(), shared with the PDF Page Studio), then the JPEG is embedded without
// its metadata (EXIF with GPS and camera details, XMP, extra pictures: see pdf-pages-jpeg.js) but
// otherwise unchanged (no quality lost, nothing re-encoded), and drawn turned or mirrored on a
// page the size of the picture as shown.
import { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } from 'pdf-lib'
import { jpegOrientation, isPngPicture } from './pdf-pages-plan.js'
import { jpegForPdf } from './pdf-pages-jpeg.js'

export { jpegOrientation, isPngPicture }

/**
 * How to draw a picture stored `width` × `height` pixels with EXIF orientation `orientation`:
 * { width, height } of the picture as shown (sides swapped for orientations 5 to 8), and the
 * matrix [a, b, c, d, e, f] that maps the image's unit square onto a page of that size (PDF
 * coordinates: origin at the bottom left, y up). The stored image's top-left corner is at
 * (0, 1) of the unit square and its top-right corner at (1, 1). Values other than 2 to 8
 * (1, missing, out of range) draw the picture as stored.
 */
export function orientedPlacement(orientation, width, height) {
  const W = width
  const H = height
  switch (orientation) {
    case 2: return { width: W, height: H, matrix: [-W, 0, 0, H, W, 0] } // mirrored left to right
    case 3: return { width: W, height: H, matrix: [-W, 0, 0, -H, W, H] } // upside down
    case 4: return { width: W, height: H, matrix: [W, 0, 0, -H, 0, H] } // mirrored top to bottom
    case 5: return { width: H, height: W, matrix: [0, -W, -H, 0, H, W] } // mirrored along the diagonal
    case 6: return { width: H, height: W, matrix: [0, -W, H, 0, 0, W] } // turned a quarter, clockwise
    case 7: return { width: H, height: W, matrix: [0, W, H, 0, 0, 0] } // mirrored along the other diagonal
    case 8: return { width: H, height: W, matrix: [0, W, -H, 0, H, 0] } // turned a quarter, anticlockwise
    default: return { width: W, height: H, matrix: [W, 0, 0, H, 0, 0] }
  }
}

/**
 * Adds a page for an embedded pdf-lib image, one point per pixel. A picture with an EXIF
 * orientation from 2 to 8 gets a page the size it is shown at and is drawn turned or mirrored
 * to match; anything else is drawn as stored. Returns the page.
 */
export function addPicturePage(doc, image, orientation = 1) {
  if (!(orientation >= 2 && orientation <= 8)) {
    const page = doc.addPage([image.width, image.height])
    page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height })
    return page
  }
  const placed = orientedPlacement(orientation, image.width, image.height)
  const page = doc.addPage([placed.width, placed.height])
  const name = page.node.newXObject('Image', image.ref)
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...placed.matrix), drawObject(name), popGraphicsState())
  return page
}

/**
 * The Images to PDF document: one page per picture, in order. pictures: [{ bytes, type }],
 * bytes a Uint8Array; PNGs and JPEGs are told apart by their bytes (see isPngPicture). Returns
 * the PDF bytes. Throws { index } with the position of a picture that could not be read.
 */
export async function picturesToPdf(pictures) {
  const doc = await PDFDocument.create()
  for (const [index, { bytes, type }] of pictures.entries()) {
    const png = isPngPicture(bytes, type)
    // Read before the metadata (the orientation with it) is left out.
    const orientation = png ? 1 : jpegOrientation(bytes)
    let image
    try {
      image = png ? await doc.embedPng(bytes) : await doc.embedJpg(jpegForPdf(bytes))
    } catch (cause) {
      throw Object.assign(new Error(`Picture ${index + 1} could not be read.`), { index, cause })
    }
    addPicturePage(doc, image, orientation)
  }
  return doc.save()
}
