import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { WorkflowBuilder } from "@/components/workflows/workflow-builder";
import { requirePageUser } from "@/lib/auth";
import { getIntegrationStatus } from "@/lib/env/server";

export const metadata: Metadata = { title: "Workflow builder" };

export default async function WorkflowBuilderPage() {
  await requirePageUser();
  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Link href="/workflows" className="text-muted-foreground hover:text-foreground">
              Workflows
            </Link>
            <span className="text-subtle-foreground">/</span>
            <span className="truncate">Builder</span>
          </span>
        }
      />
      <Suspense>
        <WorkflowBuilder enabled={getIntegrationStatus().workflows} />
      </Suspense>
    </>
  );
}
