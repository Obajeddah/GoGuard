import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { getParentHub } from "@/lib/parent-app.functions";

/**
 * One shared read of the family's guardians, passes, inbox and devices, so the
 * home, inbox and settings tabs never disagree or ask the server three times.
 */
export function useParentHub(pwaToken: string) {
  const hub = useServerFn(getParentHub);
  return useQuery({
    queryKey: ["parent-hub", pwaToken],
    queryFn: () => hub({ data: { pwaToken } }),
    // The realtime socket keeps this fresh; the slow poll is only a safety net
    // for a dropped connection.
    refetchInterval: 60_000,
  });
}
