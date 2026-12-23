import { NextResponse } from "next/server";
import { isRedisConfigured, getRedisClient, withRedisTimeout } from "@/lib/redis/client";
import { createSubmissionClient } from "@/lib/supabase/submissions";

export async function GET(request: Request) {
  const _url = request.url;
  const services: Record<string, "ok" | "degraded" | "unavailable" | "not_connected"> = {
    application: "ok",
    database: "unavailable",
    redis: "not_connected",
  };

  // Check Database connectivity via lightweight query
  try {
    const supabase = createSubmissionClient();
    if (supabase) {
      const { error } = await supabase.from("contact_submissions").select("id").limit(1);
      // 42501 means the database answered and refused the read, so it is up.
      services.database = !error || error.code === "42501" ? "ok" : "degraded";
    }
  } catch {
    services.database = "degraded";
  }

  // Redis is optional; the site falls back to the database without it.
  const redis = isRedisConfigured() ? getRedisClient() : null;
  if (redis) {
    try {
      await withRedisTimeout(redis.ping(), 1000);
      services.redis = "ok";
    } catch {
      services.redis = "degraded";
    }
  }

  const overallStatus =
    services.application === "ok" && services.database === "ok" ? "ok" : "degraded";

  return NextResponse.json(
    {
      status: overallStatus,
      services,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
