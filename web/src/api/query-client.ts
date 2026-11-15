import { MutationCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: {
      /** How long this mutation's failure stays on screen, when the usual time is wrong for it. */
      errorToastMs: number;
    };
  }
}

/** How long a failure stays on screen: sonner's own default. */
const ERROR_TOAST_MS = 4000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // One learner on one local server: data changes only through this page, so it stays fresh
      // until a mutation replaces it. The tutor's replies spend the learner's quota, so nothing
      // retries by itself. The server is on localhost, so losing the internet doesn't pause requests.
      queries: { staleTime: Infinity, retry: false, networkMode: "always" },
      mutations: { networkMode: "always" },
    },
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        toast(error.message, { duration: mutation.meta?.errorToastMs ?? ERROR_TOAST_MS });
      },
    }),
  });
}
