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

export default function TermsPage() {
  return (
    <Box sx={{ animation: 'fadeIn 0.35s ease-out' }}>
      <Box sx={{ bgcolor: '#fff', pt: { xs: 5, md: 7 }, pb: { xs: 3, md: 4 }, textAlign: 'center' }}>
        <Container maxWidth="md">
          <Typography variant="h3" component="h1" fontWeight={800} sx={{ fontSize: { xs: '1.75rem', md: '2.5rem' }, mb: 2, color: '#1a1a2e' }}>
            Terms of Service
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Last updated: April 2026
          </Typography>
        </Container>
      </Box>

      <Container maxWidth="md" sx={{ py: { xs: 4, md: 6 } }}>
        <Section title="Acceptance of Terms">
          <P>
            By accessing and using Filezard (filezard.com), you accept and agree to be bound by these Terms
            of Service. If you do not agree with any part of these terms, you should not use the Service.
            These terms apply to all visitors and users of the website.
          </P>
        </Section>

        <Section title="Description of Service">
          <P>
            Filezard provides a collection of free, browser-based tools for processing image and PDF files.
            All file processing occurs entirely within your web browser — no files are uploaded to our servers
            or any third-party servers. The Service currently includes 22 tools for tasks such as image
            compression, resizing, cropping, format conversion, PDF merging, splitting, and more.
          </P>
        </Section>

        <Section title="Use of the Service">
          <P>
            You may use Filezard for personal, educational, or commercial purposes at no charge. You agree
            not to use the Service for any purpose that is illegal or prohibited by these terms. You are
            solely responsible for the content of the files you process and for ensuring you have the right
            to modify those files.
          </P>
          <P>
            You agree not to attempt to disrupt, damage, or interfere with the operation of the Service,
            including but not limited to introducing malware, conducting denial-of-service attacks, or
            attempting to gain unauthorized access to our systems.
          </P>
        </Section>

        <AdBanner slot="4587321382" format="auto" sx={{ my: 3 }} />

        <Section title="Intellectual Property">
          <P>
            The Filezard name, logo, website design, and original code are the intellectual property of
            Filezard. You may not reproduce, distribute, or create derivative works from the website's
            design or branding without our written permission.
          </P>
          <P>
            Files you process through Filezard remain your property. We do not claim any ownership or
            rights over your files, as they are never transmitted to or stored on our servers.
          </P>
        </Section>

        <Section title="Disclaimer of Warranties">
          <P>
            Filezard is provided "as is" and "as available" without warranties of any kind, either express
            or implied, including but not limited to implied warranties of merchantability, fitness for a
            particular purpose, and non-infringement. We do not warrant that the Service will be
            uninterrupted, error-free, or free of harmful components.
          </P>
          <P>
            While we strive to provide accurate and reliable tools, we cannot guarantee that the output
            of any tool will be perfectly accurate or suitable for your specific needs. You should always
            verify the results before relying on them for critical purposes.
          </P>
        </Section>

        <Section title="Limitation of Liability">
          <P>
            To the fullest extent permitted by applicable law, Filezard and its operators shall not be
            liable for any indirect, incidental, special, consequential, or punitive damages, or any loss
            of profits or revenues, whether incurred directly or indirectly, or any loss of data, use,
            goodwill, or other intangible losses resulting from your use of the Service.
          </P>
        </Section>

        <Section title="Third-Party Services">
          <P>
            The Service uses third-party services including Google Analytics for usage statistics and
            Google AdSense for advertising. Your use of these third-party services is subject to their
            respective terms and privacy policies. We are not responsible for the practices of these
            third parties.
          </P>
        </Section>

        <Section title="Modifications to the Service and Terms">
          <P>
            We reserve the right to modify, suspend, or discontinue the Service at any time without notice.
            We also reserve the right to update these Terms of Service at any time. Changes will be posted
            on this page with an updated date. Your continued use of the Service after any modifications
            constitutes acceptance of the revised terms.
          </P>
        </Section>

        <Section title="Governing Law">
          <P>
            These Terms of Service are governed by and construed in accordance with applicable laws. Any
            disputes arising from the use of this Service shall be resolved through good-faith negotiation
            before pursuing any legal remedies.
          </P>
        </Section>

        <Divider sx={{ my: 3 }} />
        <Typography variant="body2" color="text.disabled" sx={{ textAlign: 'center' }}>
          If you have any questions about these Terms of Service, please contact us through our website.
        </Typography>
      </Container>
    </Box>
  )
}
