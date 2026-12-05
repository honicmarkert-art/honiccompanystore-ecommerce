import type { SupabaseClient } from "@supabase/supabase-js"
import { sendExpiredOrderEmails } from "@/lib/customer-emails"

import { UNPAID_ORDER_EXPIRY_MINUTES } from "@/lib/policies"

export const AWAITING_CONFIRMATION_MINUTES = UNPAID_ORDER_EXPIRY_MINUTES
export const EXPIRED_ORDER_REASON = `Expired. Not confirmed within ${UNPAID_ORDER_EXPIRY_MINUTES} minutes.`

type ExpiredOrder = {
  id: string
  order_number?: string
  user_id?: string | null
  total_amount?: number | string | null
  payment_status?: string | null
  shipping_address?: unknown
  billing_address?: unknown
}

export async function expireAwaitingConfirmationOrders(supabase: SupabaseClient): Promise<number> {
  const cutoff = new Date(Date.now() - AWAITING_CONFIRMATION_MINUTES * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from("orders")
    .update({
      status: "cancelled",
      failure_reason: EXPIRED_ORDER_REASON,
      updated_at: new Date().toISOString(),
    })
    .eq("status", "pending")
    .neq("payment_status", "paid") // a paid order waits for the team, however long it takes
    .lt("created_at", cutoff)
    .select("id, order_number, user_id, total_amount, payment_status, shipping_address, billing_address")

  if (error || !Array.isArray(data)) return 0
  // orders made inside the shop (QR code) stay on the counter list: the customer is standing there, so no "cancelled" message
  const ids = data.map((o) => o.id)
  const { data: inStore } = ids.length ? await supabase.from("store_orders").select("order_id").in("order_id", ids) : { data: [] }
  const skip = new Set((inStore || []).map((r: { order_id: string }) => r.order_id))
  void sendExpiredOrderEmails(supabase, (data as ExpiredOrder[]).filter((o) => !skip.has(o.id)))
  return data.length
}
