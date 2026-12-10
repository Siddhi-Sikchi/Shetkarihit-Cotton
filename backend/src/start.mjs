// Development can run the onboarding flow without Supabase credentials.
// Production always uses server.mjs and requires DATABASE_URL.
if (process.env.DATABASE_URL) {
  await import('./server.mjs');
} else if (process.env.NODE_ENV !== 'production') {
  await import('./dev-server.mjs');
} else {
  throw new Error('DATABASE_URL is required in production');
}
