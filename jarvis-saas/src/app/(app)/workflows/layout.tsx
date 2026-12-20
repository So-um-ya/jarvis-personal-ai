import { Suspense } from "react";
import { WorkflowCopilotProvider } from "@/components/workflows/copilot/workflow-copilot";

/** Every Workflows page shares one docked workflow assistant, so a call survives moving between them. */
export default function WorkflowsLayout({ children }: LayoutProps<"/workflows">) {
  return (
    <Suspense>
      <WorkflowCopilotProvider>{children}</WorkflowCopilotProvider>
    </Suspense>
  );
}
