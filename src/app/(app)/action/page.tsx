import { PageShell } from "@/components/ui";
import { ActionDashboard } from "@/features/action-ui/dashboard";
import { previewLoad, previewPursuing } from "@/features/action-ui/mock";
import { resolveActionSource, resolvePreview } from "@/features/action-ui/source";
import type { PursuingDisplay } from "@/features/action-ui/types";
import { loadProjectFinish } from "@/features/action/complete-server";
import { ProjectFinish } from "@/features/action/complete-ui";
import { ProjectGenerate } from "@/features/action/project-ui";
import { loadPlanSetup } from "@/features/action/setup-server";
import { PlanSetup } from "@/features/action/setup-ui";
import type { SetupStep } from "@/features/action/setup-rules";
import { WeeklyPlan } from "@/features/action/weekly-ui";
import { loadWeeklyPlan } from "@/features/action/weekly-server";
import { atlasGraph } from "@/features/atlas/graph";
import { loadAtlasState } from "@/features/atlas/server";
import { requireOnboardedUser } from "@/lib/auth";

export const metadata = { title: "My plan" };

export default async function ActionPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string | string[]; step?: string | string[] }>;
}) {
  const user = await requireOnboardedUser();
  const params = await searchParams;
  const source = resolveActionSource({
    NODE_ENV: process.env.NODE_ENV,
    ACTION_UI_SOURCE: process.env.ACTION_UI_SOURCE,
  });
  const preview = resolvePreview(source, params.preview);
  const pursuing = source === "api" ? await pursuingForDisplay(user.id) : previewPursuing(preview);
  const initial = source === "api" ? ({ status: "loading" } as const) : previewLoad(preview);
  const setup = source === "api" ? await loadPlanSetup(user.id) : null;
  const weekly = source === "api" ? await loadWeeklyPlan(user.id) : null;
  const finish = source === "api" ? await loadProjectFinish(user.id) : null;
  const stepParam = Array.isArray(params.step) ? params.step[0] : params.step;
  const startStep: SetupStep | undefined = stepParam === "2" ? 2 : undefined;
  // The old dashboard (next three steps, steps, skill board) shows only when setup can't load,
  // for example on a database without 0016. Otherwise My plan is setup, then the project.
  const showDashboard = setup?.available !== true && weekly == null;

  return (
    <PageShell title="My plan" description="Confirm your direction, set a timeframe, rate your skills, and generate a project." width="wide">
      {setup ? <PlanSetup initial={setup} startStep={startStep} /> : null}
      {weekly ? <WeeklyPlan initial={weekly} /> : null}
      {finish?.available ? <ProjectFinish initial={finish.state} /> : null}
      {showDashboard ? <ActionDashboard source={source} initial={initial} pursuing={pursuing} /> : null}
      {/* Last on the page, after everything it depends on. A legacy active plan doesn't hide it:
          accepting a project archives that plan. */}
      {setup?.available && setup.finished && !setup.hasActiveProject && setup.draft ? (
        <ProjectGenerate planId={setup.draft.id} directionTitle={setup.direction?.title ?? "Your direction"} />
      ) : null}
    </PageShell>
  );
}

/** Title only. Seeding still sends { mode: "atlas_pursuing" } with no node id. */
async function pursuingForDisplay(userId: string): Promise<PursuingDisplay | null> {
  const state = await loadAtlasState(userId);
  if (!state.pursuing) return null;
  const node = atlasGraph().nodes.get(state.pursuing);
  if (!node || (node.level !== "specialization" && node.level !== "occupation")) return null;
  return { title: node.title, level: node.level };
}
