import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pdfkit', 'pptxgenjs'],
  // Board photos are resized for the screen (see components/ui/BoardPhoto.tsx).
  // Few sizes and a long cache keep the number of paid resizes low; every
  // upload gets a new file name, so a cached photo is never out of date.
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'hqbnmwwurbqlrfebfqfe.supabase.co', pathname: '/storage/v1/object/public/**' }],
    imageSizes: [240, 480],
    deviceSizes: [828, 1400],
    qualities: [70],
    minimumCacheTTL: 2678400, // 31 days
  },
};

export default withSentryConfig(nextConfig, {
  silent: !process.env.CI,
  widenClientFileUpload: true,
  tunnelRoute: '/monitoring-tunnel',
});
