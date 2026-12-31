import { sharedKey, visitorEnabled } from "@/lib/limits";
import { send } from "@/lib/public";
export const GET = () =>
  send({ shared: !!sharedKey(), visitor: visitorEnabled() });
