import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { ApiErrorBody } from "@/types/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const unauthorized = () =>
  new ApiError(401, "unauthorized", "Sign in to continue.");
export const notFound = (what = "Resource") =>
  new ApiError(404, "not_found", `${what} not found.`);
function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json<ApiErrorBody>(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      { status: error.status },
    );
  }
  console.error("[api] unexpected error", error);
  return NextResponse.json<ApiErrorBody>(
    { error: { code: "internal_error", message: "Something went wrong." } },
    { status: 500 },
  );
}

/** Wraps a route handler so thrown ApiErrors become consistent JSON. */
export function handler<Args extends unknown[]>(
  fn: (...args: Args) => Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export async function parseBody<T extends z.ZodType>(
  request: Request,
  schema: T,
): Promise<z.output<T>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new ApiError(400, "invalid_json", "Request body must be valid JSON.");
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new ApiError(
      422,
      "validation_error",
      result.error.issues[0]?.message ?? "Invalid request.",
      z.flattenError(result.error).fieldErrors,
    );
  }
  return result.data;
}

/** The browser's IANA timezone (sent as x-timezone), validated. */
export function requestTimezone(request: Request) {
  const value = request.headers.get("x-timezone") ?? "";
  try {
    if (value && value.length <= 64) {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return value;
    }
  } catch {
    // Unknown zone: fall through.
  }
  return "UTC";
}

export function parseId(value: string, what = "Conversation") {
  const result = z.uuid().safeParse(value);
  if (!result.success) throw notFound(what);
  return result.data;
}
