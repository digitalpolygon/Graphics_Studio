/**
 * Where the app runs. "Hosted" = a hosting platform rather than a computer: no browser or ffmpeg installed and no
 * lasting disk, so data lives in the R2 bucket and screenshots use the serverless build of Chromium.
 * Vercel sets VERCEL; Pantheon sets PANTHEON_ENVIRONMENT (dev, test, live…) on every running site.
 */
export const onVercel = !!process.env.VERCEL;
export const onPantheon = !!process.env.PANTHEON_ENVIRONMENT;
export const hosted = onVercel || onPantheon;
