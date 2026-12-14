/** @type {import('next').NextConfig} */
const nextConfig = {
  // Verification builds (`npm run build:check`) set NEXT_DIST_DIR so they
  // write to their own folder. A plain `next build` shares .next with
  // `next dev`, and the two write incompatible artifacts -- building while the
  // dev server is up leaves it serving chunks that no longer exist, which
  // surfaces as an Internal Server Error until .next is deleted.
  distDir: process.env.NEXT_DIST_DIR || '.next',

  // File uploads go through a server action (src/actions/documents.js). The
  // default 1 MB limit rejects an ordinary PDF; 4 MB stays under Vercel's 4.5 MB
  // request cap. Bigger files are uploaded straight to R2 instead.
  experimental: {
    serverActions: { bodySizeLimit: '4mb' },
  },
}

export default nextConfig
