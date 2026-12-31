import { ask } from "../../../lib/ask";
import { route } from "../../../lib/public";
export const runtime = "nodejs";
export const maxDuration = 120;
export function POST(req: Request) {
  return route(() => ask(req));
}
