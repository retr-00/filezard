import React, { useEffect, useRef } from 'react'
import { Box, Typography } from '@mui/material'

/**
 * AdBanner — renders a single Google AdSense ad unit.
 *
 * Usage:
 *   <AdBanner slot="YOUR_AD_SLOT_ID" />
 *
 * To get a slot ID:
 *   1. Sign in to https://adsense.google.com
 *   2. Go to Ads → By ad unit → Display ads
 *   3. Create a new ad unit and copy the data-ad-slot value
 *   4. Replace the slot prop value below with that ID
 *
 * Props:
 *   slot     — AdSense ad-slot ID  (required, string)
 *   format   — "auto" | "horizontal" | "rectangle"  (default: "auto")
 *   sx       — extra MUI sx styles for the outer wrapper
 */
export default function AdBanner({ slot, format = 'auto', sx = {} }) {
  const pushed = useRef(false)

  useEffect(() => {
    if (pushed.current) return
    try {
      ;(window.adsbygoogle = window.adsbygoogle || []).push({})
      pushed.current = true
    } catch {
      // AdSense not yet loaded — safe to ignore
    }
  }, [])

  return (
    <Box
      sx={{
        textAlign: 'center',
        my: 2,
        ...sx,
      }}
    >
      {/* Subtle label so users know it's an ad — required by many ad policies */}
      <Typography
        variant="caption"
        sx={{
          display: 'block',
          color: '#ccc',
          fontSize: '0.6rem',
          letterSpacing: 0.8,
          textTransform: 'uppercase',
          mb: 0.5,
          userSelect: 'none',
        }}
      >
        Advertisement
      </Typography>

      <Box
        sx={{
          display: 'inline-block',
          maxWidth: '100%',
          border: '1px solid',
          borderColor: 'grey.100',
          borderRadius: 1,
          overflow: 'hidden',
          bgcolor: '#fafafa',
        }}
      >
        <ins
          className="adsbygoogle"
          style={{ display: 'block' }}
          data-ad-client="ca-pub-3997104267370011"
          data-ad-slot={slot}
          data-ad-format={format}
          data-full-width-responsive="true"
        />
      </Box>
    </Box>
  )
}
