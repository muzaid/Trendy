import { NextResponse } from "next/server";

/** Short share link (/r/CODE): the API counts the click and sends the visitor to the business. */
export function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  return params.then(({ code }) => {
    const safe = code.replace(/[^A-Za-z0-9-]/g, "").slice(0, 24);
    return NextResponse.redirect(new URL(`/api/v1/r/${safe}`, req.url), 302);
  });
}
