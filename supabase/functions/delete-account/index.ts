import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization) {
    return new Response(JSON.stringify({ error: "You must be signed in." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!anonKey || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: "Account deletion server keys are not configured." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const accessToken = authorization.toLowerCase().startsWith("bearer ")
    ? authorization.slice(7).trim()
    : authorization.trim();
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);

  if (userError || !userData.user) {
    return new Response(JSON.stringify({ error: "Your session is invalid. Please sign in again." }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const userId = userData.user.id;
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // Staff accounts are shared operational accounts. They cannot delete
    // themselves through the student account-deletion flow; an administrator
    // must manage staff accounts from Supabase Auth.
    const { data: accountRole, error: accountRoleError } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .maybeSingle();
    if (accountRoleError) throw accountRoleError;

    if (accountRole && ["security", "admin"].includes(accountRole.role)) {
      return new Response(JSON.stringify({
        error: "Security and administrator accounts are managed by an administrator and cannot delete themselves.",
      }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: foundItems, error: foundError } = await admin
      .from("items")
      .select("id")
      .eq("user_id", userId)
      .eq("report_type", "found");
    if (foundError) throw foundError;

    const foundIds = (foundItems || []).map((item) => item.id);

    const { data: lostItems, error: lostError } = await admin
      .from("items")
      .select("id, photo_url")
      .eq("user_id", userId)
      .eq("report_type", "lost");
    if (lostError) throw lostError;

    const lostPhotoPaths = (lostItems || [])
      .map((item) => item.photo_url)
      .filter((path): path is string => Boolean(path));

    // Remove private lost-report photos before deleting their database rows.
    if (lostPhotoPaths.length) {
      const { error: photoError } = await admin.storage
        .from("item-photos")
        .remove(lostPhotoPaths);
      if (photoError) throw photoError;
    }

    // Remove claims made by this account and claims on its own found listings.
    // Their associated private messages are removed through the claim FK.
    const { error: claimantClaimsError } = await admin
      .from("claims")
      .delete()
      .eq("claimant_id", userId);
    if (claimantClaimsError) throw claimantClaimsError;

    if (foundIds.length) {
      const { error: itemClaimsError } = await admin
        .from("claims")
        .delete()
        .in("item_id", foundIds);
      if (itemClaimsError) throw itemClaimsError;
    }

    const lostIds = (lostItems || []).map((item) => item.id);
    if (lostIds.length) {
      const { error: deleteLostError } = await admin
        .from("items")
        .delete()
        .in("id", lostIds);
      if (deleteLostError) throw deleteLostError;
    }

    // Keep public found listings, but remove their connection to the deleted
    // account. Any item still with the finder must first be physically
    // deposited at Security Post before a new claim can be submitted.
    if (foundIds.length) {
      const { error: anonymizeError } = await admin
        .from("items")
        .update({
          user_id: null,
          owner_deleted_at: new Date().toISOString(),
        })
        .in("id", foundIds);
      if (anonymizeError) throw anonymizeError;

      const { error: resetClaimError } = await admin
        .from("items")
        .update({ status: "available" })
        .in("id", foundIds)
        .eq("status", "claim-requested");
      if (resetClaimError) throw resetClaimError;
    }

    const { error: deleteUserError } = await admin.auth.admin.deleteUser(userId);
    if (deleteUserError) throw deleteUserError;

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Account deletion failed:", error);
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : "Account deletion failed.",
    }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
