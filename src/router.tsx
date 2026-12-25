import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PageError } from "./components/page-error";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        // A quick failure is worth several tries. After waiting out the limit twice, say so instead.
        retry: (failures, error) => failures < (error.name === "TimeoutError" ? 1 : 3),
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultErrorComponent: PageError,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 5000,
  });

  return router;
};
