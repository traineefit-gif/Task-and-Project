import { supabaseServer } from '@/lib/supabaseServer';

export async function GET() {
  const { data, error } = await supabaseServer()
    .from('CD_Status')
    .select('ID_Status,Status_Name,Sort_Order')
    .order('Sort_Order');

  if (error) {
    return Response.json({ success: false, message: error.message }, { status: 500 });
  }
  return Response.json({ success: true, statuses: data });
}