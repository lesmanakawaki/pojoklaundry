import { handleR2FileRoute } from "../_lib/r2.ts";
import { getAuthenticatedUser } from "../_lib/auth.ts";
import { ensureD1Initialized } from "../_lib/db.ts";
import { handleAuthRoutes } from "../_lib/routes/auth.ts";
import {
  handleCustomersRoutes,
  handleDashboardRoute,
  handleServicesRoutes,
} from "../_lib/routes/catalog.ts";
import {
  handleExpensesRoutes,
  handlePaymentsRoutes,
  handleReportsRoute,
  handleTransactionsRoutes,
} from "../_lib/routes/operations.ts";
import { handleSettingsRoutes } from "../_lib/routes/settings.ts";
import { HttpError, PagesContext, jsonResponse } from "../_lib/types.ts";

function normalizeSegments(rawPath: string[] | string | undefined): string[] {
  if (!rawPath) return [];
  if (Array.isArray(rawPath)) {
    return rawPath.map((s) => s.trim()).filter(Boolean);
  }
  return rawPath
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const segments = normalizeSegments(params?.path);

  if (method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  // Health check endpoint (does not fail even before D1 binding check, reports D1 readiness)
  if (method === "GET" && segments.length === 1 && segments[0] === "health") {
    return jsonResponse({
      ok: true,
      runtime: "cloudflare-pages",
      d1_bound: Boolean(env.DB),
    });
  }

  if (!env.DB) {
    return jsonResponse(
      {
        error:
          "Database Cloudflare D1 (binding 'DB') belum terhubung. Buka Dashboard Cloudflare Pages -> Settings -> Bindings -> Add -> D1 database dengan Variable name 'DB', lalu klik Retry deployment.",
      },
      503,
    );
  }

  try {
    await ensureD1Initialized(env.DB);
    const root = segments[0] || "";
    const subSegments = segments.slice(1);

    const authResult = await getAuthenticatedUser(request, env.DB, env);
    const currentUser = authResult?.user || null;

    const fileResponse = await handleR2FileRoute(
      method,
      segments,
      request,
      env,
      currentUser,
    );
    if (fileResponse) return fileResponse;

    if (root === "auth") {
      const resp = await handleAuthRoutes(
        method,
        subSegments,
        request,
        env.DB,
        env,
        currentUser,
      );
      if (resp) return resp;
    }

    if (root === "settings") {
      const resp = await handleSettingsRoutes(
        method,
        subSegments,
        request,
        url,
        env.DB,
        env,
        currentUser,
      );
      if (resp) return resp;
    }

    // All remaining routes require authenticated user
    if (!currentUser) {
      return jsonResponse(
        {
          error:
            "Sesi login tidak valid atau telah berakhir. Silakan login kembali.",
        },
        401,
      );
    }

    if (root === "dashboard" && method === "GET" && subSegments.length === 0) {
      return handleDashboardRoute(env.DB);
    }

    if (root === "customers") {
      const resp = await handleCustomersRoutes(
        method,
        subSegments,
        request,
        url,
        env.DB,
      );
      if (resp) return resp;
    }

    if (root === "services") {
      const resp = await handleServicesRoutes(
        method,
        subSegments,
        request,
        url,
        env.DB,
      );
      if (resp) return resp;
    }

    if (root === "transactions") {
      const resp = await handleTransactionsRoutes(
        method,
        subSegments,
        request,
        url,
        env.DB,
        currentUser,
      );
      if (resp) return resp;
    }

    if (root === "payments") {
      const resp = await handlePaymentsRoutes(
        method,
        subSegments,
        request,
        url,
        env.DB,
        currentUser,
        env,
      );
      if (resp) return resp;
    }

    if (root === "expenses") {
      const resp = await handleExpensesRoutes(
        method,
        subSegments,
        request,
        url,
        env.DB,
        currentUser,
        env,
      );
      if (resp) return resp;
    }

    if (root === "reports" && method === "GET" && subSegments.length === 0) {
      return handleReportsRoute(url, env.DB);
    }

    return jsonResponse({ error: "Endpoint API tidak ditemukan." }, 404);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status);
    }
    return jsonResponse(
      {
        error:
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan pada server Cloudflare Pages.",
      },
      500,
    );
  }
}
