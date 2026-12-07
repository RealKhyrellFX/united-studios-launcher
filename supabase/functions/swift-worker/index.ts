
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

// Supports the Electron packaged app (file://) and local development.
const ALLOWED_ORIGINS = new Set([
  "null",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin");

  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function isAllowedOrigin(req: Request) {
  const origin = req.headers.get("origin");
  return !origin || ALLOWED_ORIGINS.has(origin);
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
    },
  });
}

Deno.serve(async (req) => {
  if (!isAllowedOrigin(req)) {
    return json(req, { error: "origin not allowed" }, 403);
  }

  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: getCorsHeaders(req),
    });
  }

  if (req.method !== "POST") {
    return json(req, { error: "method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!supabaseUrl || !serviceKey || !anonKey) {
      return json(req, {
        error: "security service is not configured",
      }, 503);
    }

    const authorization = req.headers.get("authorization") || "";
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    const token = match?.[1]?.trim();

    if (!token || token.length > 12000) {
      return json(req, { error: "unauthenticated" }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    const {
      data: { user },
      error: authError,
    } = await admin.auth.getUser(token);

    if (authError || !user) {
      return json(req, { error: "unauthenticated" }, 401);
    }

    // Only trust the Cloudflare-provided IP header.
    // Never fall back to x-forwarded-for.
    const ip = req.headers.get("cf-connecting-ip")?.trim() || "";

    if (ip) {
      const secret = Deno.env.get("IP_HASH_SECRET");

      if (!secret || secret.length < 32) {
        return json(req, {
          error: "IP security is not configured. Contact the administrator.",
        }, 503);
      }

      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );

      const signature = await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(ip),
      );

      const ipHash = [...new Uint8Array(signature)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");

      const { data, error } = await admin.rpc("ip_gate", {
        p_user: user.id,
        p_ip_hash: ipHash,
      });

      if (error) {
        console.error("IP access check failed:", error.message);
        return json(req, {
          error: "account verification failed",
        }, 503);
      }

      return json(req, { ban: data || null });
    }

    // Account-ban fallback when the trusted IP header is unavailable.
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    const { data: ban, error: banError } =
      await userClient.rpc("my_ban");

    if (banError) {
      console.error("Account ban check failed:", banError.message);
      return json(req, {
        error: "account verification failed",
      }, 503);
    }

    return json(req, {
      ban: ban || null,
      ip_check: "unavailable",
    });
  } catch (error) {
    console.error(
      "Access verification failed:",
      error instanceof Error ? error.message : "unknown error",
    );

    return json(req, {
      error: "account verification failed",
    }, 503);
  }
});
