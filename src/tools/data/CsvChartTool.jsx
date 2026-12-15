// CSV chart maker: pick a label column and number columns, group rows if
// needed, and draw a bar, line, area, pie, doughnut or scatter chart with
// Chart.js (loaded only when this page opens). The data preparation is in
// src/specs/data/csv-chart.js.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Paper, Box, Button, Typography, Alert, LinearProgress, TextField, MenuItem, Checkbox, ListItemText, FormControlLabel, Switch } from '@mui/material'
import DownloadIcon from '@mui/icons-material/Download'
import CsvSource from './CsvSource.jsx'
import { loadCsv } from './load-csv.js'
import { OptionsForm, defaultsFor, downloadData, panelSx } from '../shells/common'
import { delimiterOption, headerOption } from '../../specs/data/csv-core.js'
import { chartData, numericColumns } from '../../specs/data/csv-chart.js'

const MAX_ROWS = 200000
const PALETTE = ['#0e7490', '#e5322d', '#f59e0b', '#16a34a', '#7c3aed', '#db2777', '#0284c7', '#65a30d', '#ea580c', '#475569']
const SETTINGS = [delimiterOption, headerOption]
const SAMPLE = `month,region,sales,orders
2024-01,North,12400,310
2024-01,South,9800,250
2024-02,North,13950,342
2024-02,South,10100,261
2024-03,North,15020,365
2024-03,South,11870,290
2024-04,North,14100,351
2024-04,South,12950,318`

const TYPES = [
  { value: 'bar', label: 'Bar' },
  { value: 'barh', label: 'Horizontal bar' },
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' },
  { value: 'pie', label: 'Pie' },
  { value: 'doughnut', label: 'Doughnut' },
  { value: 'scatter', label: 'Scatter (numbers on both axes)' },
]
const AGGREGATES = [
  { value: 'none', label: 'One point per row' },
  { value: 'sum', label: 'Total per label' },
  { value: 'avg', label: 'Average per label' },
  { value: 'count', label: 'Number of rows per label' },
  { value: 'min', label: 'Lowest per label' },
  { value: 'max', label: 'Highest per label' },
]
const SORTS = [
  { value: 'none', label: 'File order' },
  { value: 'label', label: 'Label A to Z' },
  { value: 'value-desc', label: 'Largest first' },
  { value: 'value-asc', label: 'Smallest first' },
]

// Paints a white background so the downloaded PNG is not transparent.
const whiteBackground = {
  id: 'filezardBackground',
  beforeDraw(chart) {
    const { ctx } = chart
    ctx.save()
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, chart.width, chart.height)
    ctx.restore()
  },
}

export default function CsvChartTool() {
  const [text, setText] = useState('')
  const [file, setFile] = useState(null)
  const [settings, setSettings] = useState(() => defaultsFor(SETTINGS))
  const [data, setData] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [chart, setChart] = useState({ type: 'bar', x: 0, ys: [], aggregate: 'none', sort: 'none', limit: 30, title: '', legend: true, zero: true })
  const [drawError, setDrawError] = useState('')
  const canvasRef = useRef(null)
  const chartRef = useRef(null)
  const request = useRef(0)

  useEffect(() => {
    const id = ++request.current
    const source = file || text
    if (!source) { setData(null); setError(''); return undefined }
    const timer = setTimeout(async () => {
      setProgress(0)
      setError('')
      try {
        const result = await loadCsv(source, {
          delimiter: settings.delimiter, header: settings.header, limit: MAX_ROWS,
          onProgress: f => { if (id === request.current) setProgress(f) },
          isCancelled: () => id !== request.current,
        })
        if (result.cancelled || id !== request.current) return
        const numeric = numericColumns(result.rows, result.header.length)
        let x = numeric.findIndex(isNumber => !isNumber)
        if (x === -1) x = 0
        const ys = numeric.map((isNumber, i) => (isNumber && i !== x ? i : -1)).filter(i => i >= 0).slice(0, 1)
        const labels = new Set(result.rows.slice(0, 5000).map(r => (r[x] ?? '').trim()))
        setChart(c => ({ ...c, x, ys, aggregate: labels.size < Math.min(result.rows.length, 5000) ? 'sum' : 'none' }))
        setData({ ...result, numeric })
      } catch (e) {
        if (id === request.current) setError(e?.message ? `This data could not be read: ${e.message}` : 'This data could not be read.')
      } finally {
        if (id === request.current) setProgress(null)
      }
    }, file ? 0 : 300)
    return () => clearTimeout(timer)
  }, [text, file, settings])

  const result = useMemo(() => {
    if (!data) return null
    const pie = chart.type === 'pie' || chart.type === 'doughnut'
    return chartData(data.header, data.rows, {
      x: chart.x, ys: chart.ys, aggregate: chart.aggregate, sort: chart.sort, limit: Math.max(1, Math.min(200, Number(chart.limit) || 30)),
      type: chart.type === 'scatter' ? 'scatter' : pie ? chart.type : 'bar',
    })
  }, [data, chart])

  useEffect(() => {
    if (!result || result.error || !canvasRef.current) {
      chartRef.current?.destroy()
      chartRef.current = null
      return undefined
    }
    let cancelled = false
    import('chart.js/auto').then(({ default: Chart }) => {
      if (cancelled || !canvasRef.current) return
      const pie = chart.type === 'pie' || chart.type === 'doughnut'
      const type = chart.type === 'barh' ? 'bar' : chart.type === 'area' ? 'line' : chart.type
      const datasets = result.datasets.map((set, k) => {
        const color = PALETTE[k % PALETTE.length]
        return {
          label: set.label,
          data: set.data,
          backgroundColor: pie ? result.labels.map((_, i) => PALETTE[i % PALETTE.length]) : chart.type === 'area' ? `${color}55` : color,
          borderColor: pie ? '#ffffff' : color,
          borderWidth: pie ? 1 : 2,
          fill: chart.type === 'area',
          pointRadius: chart.type === 'scatter' ? 3 : result.labels.length > 200 ? 0 : 2,
          spanGaps: true,
        }
      })
      chartRef.current?.destroy()
      try {
        chartRef.current = new Chart(canvasRef.current, {
          type,
          data: { labels: result.labels, datasets },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            indexAxis: chart.type === 'barh' ? 'y' : 'x',
            plugins: {
              title: { display: !!chart.title.trim(), text: chart.title.trim() },
              legend: { display: chart.legend },
            },
            scales: pie ? {} : {
              x: chart.type === 'scatter' ? { type: 'linear', title: { display: true, text: data.header[chart.x] } } : { beginAtZero: chart.type === 'barh' && chart.zero },
              y: { beginAtZero: chart.type !== 'barh' && chart.zero, ...(chart.type === 'scatter' ? { title: { display: true, text: data.header[chart.ys[0]] } } : {}) },
            },
          },
          plugins: [whiteBackground],
        })
        setDrawError('')
      } catch (e) {
        setDrawError(e?.message ? `The chart could not be drawn: ${e.message}` : 'The chart could not be drawn.')
      }
    }).catch(() => { if (!cancelled) setDrawError('The chart library could not be loaded. Check your connection and reload the page.') })
    return () => { cancelled = true }
  }, [result, chart, data])

  useEffect(() => () => chartRef.current?.destroy(), [])

  const set = patch => setChart(c => ({ ...c, ...patch }))
  const columns = data?.header.map((name, i) => ({ value: i, label: name || `Column ${i + 1}` })) || []
  const valueColumns = columns.filter(c => c.value !== chart.x)
  const pie = chart.type === 'pie' || chart.type === 'doughnut'

  const downloadPng = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob(blob => { if (blob) downloadData(blob, 'chart.png', 'image/png') }, 'image/png')
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <Paper variant="outlined" sx={panelSx}>
        <CsvSource text={text} file={file} onText={setText} onFile={setFile} sample={SAMPLE} rows={5} />
        <OptionsForm options={SETTINGS} values={settings} onChange={setSettings} />
        {progress !== null && <LinearProgress variant="determinate" value={Math.round(progress * 100)} sx={{ height: 6, borderRadius: 3 }} aria-label="Reading the data" />}
      </Paper>

      {error && <Alert severity="error" variant="outlined">{error}</Alert>}
      {data?.notes.length > 0 && <Alert severity="info" variant="outlined">{data.notes.join(' ')}</Alert>}
      {data?.truncated && <Alert severity="info" variant="outlined">The chart uses the first {MAX_ROWS.toLocaleString('en-US')} of {data.total.toLocaleString('en-US')} rows.</Alert>}

      {data && (
        <Paper variant="outlined" sx={panelSx}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
            <TextField select size="small" label="Chart type" value={chart.type} onChange={e => set({ type: e.target.value })}>
              {TYPES.map(t => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
            </TextField>
            <TextField select size="small" label={chart.type === 'scatter' ? 'Horizontal axis (numbers)' : 'Labels from column'} value={chart.x}
              onChange={e => { const x = Number(e.target.value); set({ x, ys: chart.ys.filter(y => y !== x) }) }}>
              {columns.map(c => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
            </TextField>
            <TextField select size="small" label={pie || chart.type === 'scatter' ? 'Values from column' : 'Values from columns'} value={chart.ys}
              disabled={chart.aggregate === 'count' && chart.type !== 'scatter'}
              onChange={e => { const v = e.target.value; const list = (typeof v === 'string' ? v.split(',') : v).map(Number); set({ ys: pie || chart.type === 'scatter' ? list.slice(-1) : list.slice(0, 6) }) }}
              slotProps={{ select: { multiple: true, renderValue: selected => selected.map(i => columns[i]?.label).join(', ') || 'Choose…' } }}>
              {valueColumns.map(c => (
                <MenuItem key={c.value} value={c.value}>
                  <Checkbox size="small" checked={chart.ys.includes(c.value)} />
                  <ListItemText primary={c.label} secondary={data.numeric[c.value] ? 'numbers' : 'mostly text'} />
                </MenuItem>
              ))}
            </TextField>
            {chart.type !== 'scatter' && (
              <TextField select size="small" label="Rows" value={chart.aggregate} onChange={e => set({ aggregate: e.target.value })}>
                {AGGREGATES.map(a => <MenuItem key={a.value} value={a.value}>{a.label}</MenuItem>)}
              </TextField>
            )}
            {chart.type !== 'scatter' && (
              <TextField select size="small" label="Order" value={chart.sort} onChange={e => set({ sort: e.target.value })}>
                {SORTS.map(s => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
              </TextField>
            )}
            {chart.type !== 'scatter' && chart.aggregate !== 'none' && (
              <TextField size="small" type="number" label="Most groups to show" value={chart.limit} onChange={e => set({ limit: e.target.value })} slotProps={{ htmlInput: { min: 1, max: 200 } }} />
            )}
            <TextField size="small" label="Title" value={chart.title} onChange={e => set({ title: e.target.value })} placeholder="Optional" />
            <Box sx={{ display: 'flex', flexWrap: 'wrap' }}>
              <FormControlLabel control={<Switch checked={chart.legend} onChange={e => set({ legend: e.target.checked })} />} label={<Typography variant="body2">Legend</Typography>} />
              {!pie && chart.type !== 'scatter' && <FormControlLabel control={<Switch checked={chart.zero} onChange={e => set({ zero: e.target.checked })} />} label={<Typography variant="body2">Start the axis at zero</Typography>} />}
            </Box>
          </Box>

          {result?.error && <Alert severity="warning" variant="outlined">{result.error}</Alert>}
          {drawError && <Alert severity="error" variant="outlined">{drawError}</Alert>}
          <Box sx={{ position: 'relative', height: { xs: 320, sm: 420 }, display: result?.error ? 'none' : 'block' }}>
            <canvas ref={canvasRef} role="img" aria-label={`${TYPES.find(t => t.value === chart.type)?.label} chart of ${result?.datasets?.map(d => d.label).join(', ') || 'the data'}`} />
          </Box>
          {result?.note && <Typography variant="caption" color="text.secondary">{result.note}</Typography>}
          <Button variant="contained" startIcon={<DownloadIcon />} onClick={downloadPng} disabled={!result || !!result.error}
            sx={{ alignSelf: 'flex-start', textTransform: 'none', bgcolor: '#0e7490', '&:hover': { bgcolor: '#0b5e74' } }}>
            Download PNG
          </Button>
        </Paper>
      )}
    </Box>
  )
}
