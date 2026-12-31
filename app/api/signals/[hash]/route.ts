import { signal, route } from "../../../../lib/public";
import { maskPayers } from "../../../../lib/model";
export function GET(
  req: Request,
  { params }: { params: Promise<{ hash: string }> },
) {
  return route(async () => {
    const record = await signal((await params).hash);
    return req.headers.get("X-Shared-Run") === "true"
      ? maskPayers(record)
      : record;
  });
}
