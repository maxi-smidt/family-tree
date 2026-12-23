import { useCallback, useMemo, useState, type ComponentType } from "react";
import {
  AudioLines,
  ChartPie,
  Crosshair,
  Orbit,
  ScatterChart,
  Sparkles,
  Spline,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ViewLayout } from "@/components/layout/ViewLayout";
import { MemberDetailDialog } from "@/components/shared/dialog/MemberDetailDialog";
import { MemberPicker } from "@/components/shared/member-sheet/MemberPicker";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useDeferredStoreLoad } from "@/hooks/useDeferredStoreLoad";
import { useEventStore } from "@/hooks/useEventStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useVisualizationStore } from "@/hooks/useVisualizationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import {
  branchesFrom,
  buildFamilyGraph,
  defaultFocus,
} from "@/lib/family-graph/familyGraph";
import {
  VISUALIZATION_CHARTS,
  type VisualizationChart,
} from "@/lib/visualizations";
import { ChartTooltipProvider } from "./ChartTooltip";
import { FamilyRiver } from "./FamilyRiver";
import { FanChart } from "./FanChart";
import { GenerationsCompared } from "./GenerationsCompared";
import { OneLife } from "./OneLife";
import { RelationshipGalaxy } from "./RelationshipGalaxy";
import { SelectionBar } from "./SelectionBar";
import { SurnameStreams } from "./SurnameStreams";
import type { ChartProps } from "./types";

const CHARTS: Record<
  VisualizationChart,
  { icon: LucideIcon; component: ComponentType<ChartProps> }
> = {
  fan: { icon: ChartPie, component: FanChart },
  river: { icon: Spline, component: FamilyRiver },
  life: { icon: AudioLines, component: OneLife },
  surnames: { icon: Waves, component: SurnameStreams },
  galaxy: { icon: Orbit, component: RelationshipGalaxy },
  generations: { icon: ScatterChart, component: GenerationsCompared },
};

export const VisualizationsView = () => {
  const { t } = useTranslation(undefined, {
    keyPrefix: "visualizations-view",
  });
  const members = useMemberStore((s) => s.members);
  const setPendingLocateMemberId = useMemberStore(
    (s) => s.setPendingLocateMemberId,
  );
  const navigateTo = useNavigationStore((s) => s.navigateTo);
  const events = useEventStore((s) => s.events);
  const eventsInitialized = useEventStore((s) => s.initialized);
  const refreshEvents = useEventStore((s) => s.refreshEvents);
  const selectedTree = useWorkspaceStore((s) => s.selectedTree);
  const { chart, focusId, setChart, setFocusId } = useVisualizationStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);

  // Couples get their dates from marriage events.
  useDeferredStoreLoad(eventsInitialized, refreshEvents);

  const graph = useMemo(
    () => buildFamilyGraph(members, events),
    [members, events],
  );
  const suggested = useMemo(() => defaultFocus(graph), [graph]);
  const chosen = focusId && graph.people.has(focusId) ? focusId : null;
  const focus = chosen ?? suggested;
  const branches = useMemo(
    () => (focus ? branchesFrom(graph, focus) : null),
    [graph, focus],
  );
  const selected = selectedId ? graph.people.get(selectedId) : undefined;
  const details = detailsId ? graph.people.get(detailsId) : undefined;

  const showInTree = useCallback(
    (memberId: string) => {
      setPendingLocateMemberId(memberId);
      navigateTo("tree-view");
    },
    [setPendingLocateMemberId, navigateTo],
  );

  const Chart = CHARTS[chart].component;
  const names: Record<VisualizationChart, string> = {
    fan: t("fan.name"),
    river: t("river.name"),
    life: t("life.name"),
    surnames: t("surnames.name"),
    galaxy: t("galaxy.name"),
    generations: t("generations.name"),
  };

  return (
    <ViewLayout
      title={t("title")}
      subtitle={
        selectedTree ? t("subtitle", { name: selectedTree.name }) : undefined
      }
      toolbarClassName="ft-chart-toolbar mb-2 @container"
      contentClassName="overflow-visible"
      toolbar={
        focus && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
            <ToggleGroup
              type="single"
              variant="chip"
              size="sm"
              spacing={1}
              value={chart}
              onValueChange={(next) =>
                next && setChart(next as VisualizationChart)
              }
              aria-label={t("choose-chart")}
              className="w-full max-w-full justify-between @lg:w-fit @lg:justify-start"
            >
              {VISUALIZATION_CHARTS.map((id) => {
                const Icon = CHARTS[id].icon;
                return (
                  <ToggleGroupItem
                    key={id}
                    value={id}
                    aria-label={names[id]}
                    title={names[id]}
                    className="group/tab h-9 min-w-0 gap-1.5 rounded-lg border-transparent bg-transparent px-1 @xs:px-1.5 text-[13px] font-semibold @min-[960px]:px-2 hover:border-transparent hover:bg-accent data-[state=on]:border-transparent data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  >
                    <Icon aria-hidden="true" />
                    <span className="hidden group-data-[state=on]/tab:inline @min-[960px]:inline">
                      {names[id]}
                    </span>
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
            {/* Surname streams are about everyone, not about one person. */}
            {chart !== "surnames" && (
              <div className="flex w-full items-center gap-2 @lg:w-auto">
                <span className="shrink-0 text-sm text-muted-foreground @lg:@max-2xl:sr-only">
                  {t("focus-person")}
                </span>
                <div className="min-w-0 flex-1 @lg:w-40 @lg:flex-none @5xl:w-52">
                  <MemberPicker
                    icon={<Crosshair className="size-4 text-primary" />}
                    members={members}
                    value={focus}
                    onChange={(id) => {
                      setSelectedId(null);
                      setFocusId(id);
                    }}
                    placeholder={t("focus-person")}
                    noResultsText={t("no-person")}
                  />
                </div>
              </div>
            )}
          </div>
        )
      }
    >
      {!focus || !branches ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Sparkles />
            </EmptyMedia>
            <EmptyTitle>{t("empty-title")}</EmptyTitle>
            <EmptyDescription>{t("empty-description")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ChartTooltipProvider key={chart}>
          <Chart
            graph={graph}
            focusId={focus}
            branches={branches}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
          />
          {selected && (
            <SelectionBar
              person={selected}
              onFocus={
                selected.id === focus || chart === "surnames"
                  ? undefined
                  : () => setFocusId(selected.id)
              }
              onShowDetails={() => setDetailsId(selected.id)}
              onShowInTree={() => showInTree(selected.id)}
              onClear={() => setSelectedId(null)}
            />
          )}
        </ChartTooltipProvider>
      )}
      <MemberDetailDialog
        member={details?.member ?? null}
        open={!!details}
        onOpenChange={(open) => !open && setDetailsId(null)}
      />
    </ViewLayout>
  );
};
