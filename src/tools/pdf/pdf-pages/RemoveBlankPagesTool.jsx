// Remove Blank Pages: the shared file shell with a spec whose page measurer draws pages with
// pdf.js in the browser (the spec itself stays DOM-free and is tested in Node).
import React from 'react'
import FileTool from '../../shells/FileTool.jsx'
import { createRemoveBlankPages } from '../../../specs/pdf/pdf-pages-blank.js'
import { measurePageInk } from './pageInk.js'

const spec = createRemoveBlankPages(measurePageInk)

export default function RemoveBlankPagesTool() {
  return <FileTool spec={spec} />
}
