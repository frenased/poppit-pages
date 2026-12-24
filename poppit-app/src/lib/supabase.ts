import { createClient } from '@supabase/supabase-js';

// These are public client credentials. Never put a service-role key in frontend code.
const supabaseUrl = 'https://yhqzauztfqwohjdyydzm.supabase.co';
const supabasePublishableKey = 'sb_publishable_sV52cO-jmZNsuWBVQ6YLcA_snin-SIR';

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
