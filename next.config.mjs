/** @type {import('next').NextConfig} */
const nextConfig = {
  // MyTask: the Apps Script files in /gas are read while the server runs.
  // Listed here so they are included when the app is deployed (e.g. Vercel).
  outputFileTracingIncludes: {
    '/': ['./gas/**/*'],
    '/api/**': ['./gas/**/*']
  }
};

export default nextConfig;
