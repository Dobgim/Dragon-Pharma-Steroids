import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://evtvycvxkkwbjtyhpyti.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV2dHZ5Y3Z4a2t3Ymp0eWhweXRpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUxOTEwMTcsImV4cCI6MjEwMDc2NzAxN30.agSSSvg5WKz89NDcPvC33ZtaYMYGvzU3DVQGRrZpJUk';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
