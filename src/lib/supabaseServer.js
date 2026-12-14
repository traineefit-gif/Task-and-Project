import 'server-only'; // ถ้าเผลอเรียกจากหน้าเว็บ จะ build ไม่ผ่าน
import { createClient } from '@supabase/supabase-js';

export function supabaseServer() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false }
  });
}