import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);
// The publishable key is meant to be public. Row level security (supabase/schema.sql) protects the data.
export let supabase: SupabaseClient = createClient(url || "https://not-configured.invalid", key || "not-configured");
/** Tests point the app at a local database. */
export const useClient = (client: SupabaseClient) => { supabase = client; };

export const appUrl = () => new URL(import.meta.env.BASE_URL, window.location.origin).href;
