import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from "react";
import {
  AudioLines,
  Fan,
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
  fan: { icon: Fan, component: FanChart },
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

  // On a phone the charts scroll sideways, which can hide the open one.
  const chartsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chartsRef.current
      ?.querySelector('[data-state="on"]')
      ?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [chart]);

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
      toolbar={
        focus && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <ToggleGroup
              ref={chartsRef}
              type="single"
              variant="chip"
              size="sm"
              spacing={2}
              value={chart}
              onValueChange={(next) =>
                next && setChart(next as VisualizationChart)
              }
              aria-label={t("choose-chart")}
              className="max-w-full max-sm:w-full max-sm:overflow-x-auto max-sm:pb-1 sm:flex-wrap"
            >
              {VISUALIZATION_CHARTS.map((id) => {
                const Icon = CHARTS[id].icon;
                return (
                  <ToggleGroupItem key={id} value={id}>
                    <Icon aria-hidden="true" />
                    {names[id]}
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
            <div className="hidden flex-1 lg:block" />
            {/* Surname streams are about everyone, not about one person. */}
            {chart !== "surnames" && (
              <div className="flex items-center gap-2 max-sm:w-full">
                <span className="shrink-0 text-sm text-muted-foreground">
                  {t("focus-person")}
                </span>
                <div className="w-56 max-sm:flex-1">
                  <MemberPicker
                    members={members}
                    value={focus}
                    onChange={setFocusId}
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
        <ChartTooltipProvider>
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
