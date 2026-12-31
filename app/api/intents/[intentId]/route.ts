import { detail, route } from "@/lib/public";
export function GET(
  _: Request,
  { params }: { params: Promise<{ intentId: string }> },
) {
  return route(async () => detail((await params).intentId));
}
