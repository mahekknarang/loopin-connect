const { createClient } = require('@supabase/supabase-js');

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

// This client is server-only. Its secret must never be exposed to public/app.js.
const supabase = url && key
  ? createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

function requireSupabase() {
  if (!supabase) {
    const error = new Error('Supabase is not configured. Add SUPABASE_URL and SUPABASE_SECRET_KEY to .env.');
    error.status = 503;
    throw error;
  }
  return supabase;
}

function assertSupabase(result) {
  if (result.error) {
    const error = new Error(result.error.message);
    error.code = result.error.code;
    error.status = result.status;
    error.details = result.error.details;
    throw error;
  }
  return result.data;
}

module.exports = { requireSupabase, assertSupabase };
