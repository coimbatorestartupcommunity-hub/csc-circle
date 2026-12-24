import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { communityDataCsv } from "@/lib/community-data/csv-export";
import { createCommunityDataPdf } from "@/lib/community-data/pdf-export";
import { communityDataFilterSchema } from "@/lib/community-data/schema";
import {
  CommunityDataAccessError,
  CommunityDataExportLimitError,
  getCommunityExportRows,
} from "@/lib/community-data/service";
import { fileDate } from "@/lib/csv";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { createSubmissionClient } from "@/lib/supabase/submissions";

const MAX_EXPORT_BYTES = 4 * 1024 * 1024;

const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export async function GET(request: Request): Promise<Response> {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;

  const rateLimitClient = createSubmissionClient();
  if (!rateLimitClient) {
    return Response.json({ error: "The export service is temporarily unavailable." }, { status: 503, headers: privateHeaders });
  }
  const limited = await distributedRateLimit(
    rateLimitClient,
    "community-data-export",
    `${admin.userId}:${clientIp(request)}`,
    10,
    5 * 60_000,
  );
  if (!limited.allowed) {
    return Response.json(
      { error: "Too many reports were requested. Please wait and try again." },
      { status: 429, headers: { ...privateHeaders, "Retry-After": String(limited.retryAfter) } },
    );
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  if (format !== "csv" && format !== "pdf") {
    return Response.json({ error: "Choose CSV or PDF export format." }, { status: 400, headers: privateHeaders });
  }

  const parsed = communityDataFilterSchema.safeParse({
    category: url.searchParams.get("category") || undefined,
    search: url.searchParams.get("search") || undefined,
    city: url.searchParams.get("city") || undefined,
    industry: url.searchParams.get("industry") || undefined,
    stage: url.searchParams.get("stage") || undefined,
    support: url.searchParams.get("support") || undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
    sort: url.searchParams.get("sort") || undefined,
    page: 1,
    pageSize: 25,
  });
  if (!parsed.success) {
    return Response.json({ error: "The export filters are invalid." }, { status: 400, headers: privateHeaders });
  }

  const date = fileDate();
  const filters = Object.fromEntries(Object.entries(parsed.data).filter(([key, value]) => value && !["page", "pageSize", "sort"].includes(key)));
  const record = (records: number) => recordActivity(admin, "export.community_data", { type: "export", id: format }, { records, ...(Object.keys(filters).length ? { filters } : {}) });
  try {
    const maximum = format === "pdf" ? 500 : 10_000;
    const result = await getCommunityExportRows(parsed.data, maximum);
    if (format === "csv") {
      const csv = communityDataCsv(result.rows);
      if (new TextEncoder().encode(csv).byteLength > MAX_EXPORT_BYTES) {
        return Response.json(
          { error: "This CSV is too large for a direct download. Narrow the active filters and try again." },
          { status: 413, headers: privateHeaders },
        );
      }
      await record(result.rows.length);
      return new Response(csv, {
        headers: {
          ...privateHeaders,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="CSC_Community_Member_Data_${date}.csv"`,
        },
      });
    }

    const bytes = await createCommunityDataPdf(result.rows, parsed.data, result.total);
    if (bytes.byteLength > MAX_EXPORT_BYTES) {
      return Response.json(
        { error: "This PDF is too large for a direct download. Narrow the active filters and try again." },
        { status: 413, headers: privateHeaders },
      );
    }
    await record(result.rows.length);
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="CSC_Community_Member_Report_${date}.pdf"`,
      },
    });
  } catch (error) {
    if (error instanceof CommunityDataAccessError) {
      return new Response(null, { status: 404, headers: privateHeaders });
    }
    if (error instanceof CommunityDataExportLimitError) {
      return Response.json(
        { error: `This export is limited to ${error.maximum} records. Narrow the active filters and try again.` },
        { status: 413, headers: privateHeaders },
      );
    }
    console.error("CSC_COMMUNITY_DATA_EXPORT_FAILED", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "The report could not be generated. Please try again." }, { status: 503, headers: privateHeaders });
  }
}
