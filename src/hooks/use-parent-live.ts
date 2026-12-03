import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

/** Fired on this phone whenever the family's record changes on the server. */
export const FAMILY_CHANGED = "goguard:family-changed";

const TOPIC = (pwaToken: string) => `parent-family-${pwaToken}`;
const EVENT = "family-changed";

/**
 * One socket for the whole app. The server says "something changed for this
 * family" the moment a scan, a bus tap or a message is recorded, and this
 * refreshes the inbox count and the child's screen at once instead of waiting
 * for the next poll.
 *
 * Mounted once, in the app shell: two listeners on one topic would collide.
 */
export function useParentLive(pwaToken: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      if (timer) clearTimeout(timer);
      // A scan and its notice arrive together; one refresh is enough.
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["parent-hub", pwaToken] });
        window.dispatchEvent(new Event(FAMILY_CHANGED));
      }, 120);
    };

    const channel = supabase
      .channel(TOPIC(pwaToken), { config: { broadcast: { self: false } } })
      .on("broadcast", { event: EVENT }, bump)
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [pwaToken, queryClient]);
}
