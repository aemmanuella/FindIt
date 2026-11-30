
// FindIt - Supabase configuration

const SUPABASE_URL = "https://rmhoqygquthzwfrdrhcj.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_k3labGWoGlDQPbT34uQ9Cg_I4D8QNFu";

const { createClient } = window.supabase;

window.findItSupabase = createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

console.log("FindIt Supabase client initialized.");
