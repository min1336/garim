import { status } from "@/lib/t3n";
import { TEE_MAX_CHARS } from "@/lib/garim/engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const st = await status();
  return Response.json({ ...st, tee_max_chars: TEE_MAX_CHARS });
}
