import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/workflow")({
  server: { handlers: { POST: async ({ request }) => {
    const { handleWorkflowPortal } = await import("@/lib/workflow-portal.server");
    return handleWorkflowPortal(request);
  } } },
});