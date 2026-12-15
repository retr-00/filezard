import React from 'react'
import { Box, Container, Typography, Divider } from '@mui/material'
import AdBanner from './AdBanner'

function Section({ title, children }) {
  return (
    <Box sx={{ mb: 4 }}>
      <Typography variant="h6" fontWeight={700} color="text.primary" gutterBottom>
        {title}
      </Typography>
      {children}
    </Box>
  )
}

function P({ children }) {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.8, mb: 1.5 }}>
      {children}
    </Typography>
  )
}

export default function PrivacyPage() {
  return (
    <Box sx={{ animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ bgcolor: '#fff', pt: { xs: 5, md: 7 }, pb: { xs: 3, md: 4 }, textAlign: 'center' }}>
        <Container maxWidth="md">
          <Typography variant="h3" component="h1" fontWeight={800} sx={{ fontSize: { xs: '1.75rem', md: '2.5rem' }, mb: 2, color: '#1a1a2e' }}>
            Privacy Policy
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Last updated: April 2026
          </Typography>
        </Container>
      </Box>

      <Container maxWidth="md" sx={{ py: { xs: 4, md: 6 } }}>
        <Section title="Introduction">
          <P>
            Filezard ("we", "our", or "us") operates the website filezard.com (the "Service"). This page
            informs you of our policies regarding the collection, use, and disclosure of information when
            you use our Service. Your privacy is fundamentally important to us — it is the core principle
            on which Filezard was built.
          </P>
        </Section>

        <Section title="No File Uploads">
          <P>
            Filezard processes all files entirely within your web browser using client-side JavaScript. Your
            images, PDFs, and other files are never uploaded to any server operated by Filezard or any third
            party. The files you work with remain on your device at all times. We have no ability to access,
            view, store, or transmit any file you process through our tools.
          </P>
          <P>
            <strong>Tools that use the internet on purpose:</strong> a few tools exist to contact other
            websites, and only do so when you ask. For example, the HTTP Client sends the request you build to
            the address you type. These tools say so on their page. Nothing is sent to Filezard.
          </P>
          {import.meta.env.VITE_CONVERT_API_URL && (
            <P>
              <strong>Optional conversion server:</strong> this copy of Filezard is set up with a server for PDF to
              Word. That tool converts in your browser by default; only if you choose its server mode is your PDF
              uploaded to that server to be converted, and the tool names the server before anything is sent.
            </P>
          )}
          <P>
            <strong>Settings saved in your browser:</strong> some tools remember your choices on this device
            using your browser's local storage, for example the cities in the World Clock, your Pomodoro
            timer settings and a countdown's date. This data never leaves your device, and you can remove it
            by clearing this site's data in your browser settings.
          </P>
        </Section>

        <Section title="Information We Collect">
          <P>
            <strong>Usage Analytics:</strong> We use Google Analytics 4 to collect anonymous usage data such
            as page views, which tools are used, browser type, device type, geographic region, and referral
            source. The tool you open is recorded by its name; your files and anything you type are never
            sent. Reports are aggregated, although Google Analytics may use cookies to tell visits apart (see
            below). This helps us understand which tools are most popular and how to improve the Service.
          </P>
          <P>
            <strong>No Personal Data:</strong> We do not collect your name, email address, phone number, IP
            address (at the application level), or any other personally identifiable information. Filezard
            does not require accounts, logins, or registration of any kind.
          </P>
        </Section>

        <AdBanner slot="4587321382" format="auto" sx={{ my: 3 }} />

        <Section title="Cookies and Advertising">
          <P>
            <strong>Essential Cookies:</strong> We may use minimal cookies necessary for the basic functioning
            of the website (e.g., remembering your tool preferences within a session).
          </P>
          <P>
            <strong>Third-Party Advertising:</strong> We use Google AdSense to display advertisements. Google
            and its advertising partners may use cookies and similar technologies to serve ads based on your
            prior visits to this website or other websites. You can opt out of personalized advertising by
            visiting Google's Ads Settings (adssettings.google.com) or the Digital Advertising Alliance's
            opt-out page.
          </P>
          <P>
            <strong>Analytics Cookies:</strong> Google Analytics may set cookies to distinguish unique users
            and throttle request rates. These cookies do not contain personal information and are governed
            by Google's Privacy Policy.
          </P>
        </Section>

        <Section title="Data Security">
          <P>
            Because your files are processed entirely in your browser, they are protected by your device's
            own security mechanisms. No file data passes through our servers. The connection to filezard.com
            is encrypted using HTTPS/TLS, ensuring that the website code delivered to your browser has not
            been tampered with in transit.
          </P>
        </Section>

        <Section title="Third-Party Services">
          <P>
            Our Service uses the following third-party services, each governed by their own privacy policies:
          </P>
          <P>
            <strong>Google Analytics</strong> — for anonymous usage statistics. Google's privacy policy
            applies to the data collected through this service.
          </P>
          <P>
            <strong>Google AdSense</strong> — for displaying advertisements. Google's advertising privacy
            policy applies to ad-related data collection.
          </P>
          <P>
            <strong>Google Fonts</strong> — for loading the Inter typeface. Google Fonts may log access
            requests (IP address, URL) subject to Google's privacy policy.
          </P>
        </Section>

        <Section title="Children's Privacy">
          <P>
            Our Service is not directed to children under the age of 13. We do not knowingly collect any
            personal information from children. Since we do not collect personal information from any user,
            there is no risk of inadvertently collecting data from minors.
          </P>
        </Section>

        <Section title="Changes to This Policy">
          <P>
            We may update this Privacy Policy from time to time. Any changes will be posted on this page
            with an updated "Last updated" date. We encourage you to review this page periodically for
            any changes. Continued use of the Service after changes are posted constitutes acceptance of
            the revised policy.
          </P>
        </Section>

        <Divider sx={{ my: 3 }} />
        <Typography variant="body2" color="text.disabled" sx={{ textAlign: 'center' }}>
          If you have any questions about this Privacy Policy, please contact us through our website.
        </Typography>
      </Container>
    </Box>
  )
}
