import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  functionalUpdate,
  useTable,
  type ExpandedState,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import { Download, Pencil, Plus } from "lucide-react";
import { NODE_WIDTH } from "@/constants";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ViewLayout } from "@/components/layout/ViewLayout";
import { LoadError } from "@/components/shared/LoadError";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { MemberSheet } from "@/components/shared/member-sheet/MemberSheet";
import { PartialTreeNotice } from "@/components/shared/PartialTreeNotice";
import { SearchInput } from "@/components/shared/SearchInput";
import { RemoveMemberDialog } from "@/components/shared/dialog/RemoveMemberDialog";
import { normalizeOrder, useListSettings } from "@/hooks/useListSettings";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useIsMobile } from "@/hooks/useMobile";
import { usePendingMember } from "@/hooks/usePendingMember";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { createMember, isDeceased, type Member } from "@/types/member";
import { canEditArea } from "@/utils/accessLevels";
import { downloadCsv, toCsv } from "@/utils/csvUtils";
import { getYear } from "@/utils/dateUtils";
import { openMember } from "@/utils/openMember";
import {
  COLUMN_TITLE_KEYS,
  type ListColumnId,
  type ListGroupBy,
} from "./columns";
import { ListCustomizePopover } from "./ListCustomizePopover";
import {
  DEFAULT_FILTERS,
  ListFilters,
  type ListFilterState,
} from "./ListFilters";
import { ListGroupHeader } from "./ListGroupHeader";
import { ListGroupMenu } from "./ListGroupMenu";
import { ListPagination } from "./ListPagination";
import { ListRowActions } from "./ListRowActions";
import { ListSelectionBar } from "./ListSelectionBar";
import { ListTable } from "./ListTable";
import { formatDate, listName } from "./MemberCell";
import {
  LIST_TABLE_OPTIONS,
  buildPersonRows,
  listState,
  peopleInOrder,
  toColumnFilters,
  type PersonRow,
} from "./peopleTable";

const SKELETON_ROWS = 6;
/** Groups start open while that is still a list one can scroll through. */
const MAX_OPEN_PEOPLE = 100;
const EDITING_WIDTHS = { birth: 176, death: 176, gender: 150 };

export const ListView = () => {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const { t: tCommon } = useTranslation(undefined, { keyPrefix: "common" });

  const { members, loadFailed, refreshMembers, removeMember } =
    useMemberStore();
  const activeTree = useWorkspaceStore((s) => s.selectedTree);
  const isReady = useWorkspaceStore((s) => s.isReady);
  const canWrite = canEditArea(activeTree, "tree");
  const isMobile = useIsMobile();

  const {
    order,
    hidden,
    pinned,
    sizing,
    groupBy,
    pageSize,
    setSizing,
    setGroupBy,
    setPageSize,
  } = useListSettings();

  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<ListFilterState>(DEFAULT_FILTERS);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "name", desc: false },
  ]);
  const [page, setPage] = useState(0);
  // Null until the user opens or closes a group.
  const [chosenExpanded, setChosenExpanded] = useState<ExpandedState | null>(
    null,
  );
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [membersToDelete, setMembersToDelete] = useState<Member[]>([]);
  const [inlineEdit, setInlineEdit] = useState(false);
  const pending = usePendingMember();

  const canInlineEdit = canWrite && !isMobile;
  const inlineEditActive = inlineEdit && canInlineEdit;

  // Reset inline edit when the user loses write access (e.g. switches to a viewer tree).
  useEffect(() => {
    if (!canInlineEdit) setInlineEdit(false);
  }, [canInlineEdit]);

  const columnFilters = useMemo(
    () => toColumnFilters(searchQuery, filters),
    [searchQuery, filters],
  );

  // Reset to first page whenever filters, search, sort or grouping change.
  useEffect(() => {
    setPage(0);
  }, [columnFilters, sorting, groupBy]);

  const columnOrder = useMemo(
    () => normalizeOrder(order, pinned),
    [order, pinned],
  );
  // Columns visible in the desktop table (respects user settings).
  const visibleColumns = columnOrder.filter((id) => !hidden.includes(id));

  const needsGenerations =
    groupBy === "generation" || !hidden.includes("generation");
  const people = useMemo(
    () => buildPersonRows(members, needsGenerations),
    [members, needsGenerations],
  );

  // Groups come in their own order, and the chosen sort applies within them.
  const effectiveSorting = useMemo(() => {
    if (!groupBy) return sorting;
    return [
      sorting.find(({ id }) => id === groupBy) ?? { id: groupBy, desc: false },
      ...sorting.filter(({ id }) => id !== groupBy),
    ];
  }, [sorting, groupBy]);

  const expanded: ExpandedState =
    chosenExpanded ?? (members.length <= MAX_OPEN_PEOPLE ? true : {});

  // The inputs that appear while editing need more room than the plain text.
  const columnSizing = useMemo(
    () =>
      inlineEditActive
        ? {
            ...sizing,
            ...Object.fromEntries(
              Object.entries(EDITING_WIDTHS).map(([id, width]) => [
                id,
                Math.max(sizing[id] ?? 0, width),
              ]),
            ),
          }
        : sizing,
    [sizing, inlineEditActive],
  );

  const table = useTable(
    {
      ...LIST_TABLE_OPTIONS,
      data: people,
      state: {
        columnFilters,
        sorting: effectiveSorting,
        grouping: useMemo(() => (groupBy ? [groupBy] : []), [groupBy]),
        expanded,
        rowSelection,
        pagination: { pageIndex: page, pageSize },
        columnOrder: useMemo(
          () => ["select", ...columnOrder, "actions"],
          [columnOrder],
        ),
        columnVisibility: useMemo(
          () => Object.fromEntries(hidden.map((id) => [id, false])),
          [hidden],
        ),
        columnPinning: useMemo(
          () => ({
            start: [
              "select",
              ...columnOrder.filter((id) => pinned.includes(id)),
            ],
            end: [],
          }),
          [columnOrder, pinned],
        ),
        columnSizing,
      },
      onSortingChange: setSorting,
      onExpandedChange: (updater) =>
        setChosenExpanded(functionalUpdate(updater, expanded)),
      onRowSelectionChange: setRowSelection,
      onColumnSizingChange: (updater) =>
        setSizing(functionalUpdate(updater, useListSettings.getState().sizing)),
    },
    listState,
  );

  // The selected cells are a block on screen, which another order or page breaks.
  const { resetCellSelection } = table;
  useEffect(() => {
    resetCellSelection(true);
  }, [
    resetCellSelection,
    columnFilters,
    effectiveSorting,
    page,
    pageSize,
    columnOrder,
    hidden,
  ]);

  // Groups when grouped, people otherwise.
  const pagedCount = table.getSortedRowModel().rows.length;
  // Deleting people can leave the current page beyond the last one.
  const lastPage = Math.max(0, Math.ceil(pagedCount / pageSize) - 1);
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [page, lastPage]);

  const pageRows = table.getRowModel().rows;
  const selectedPeople = people.filter(({ member }) => rowSelection[member.id]);

  const selectPeople = (memberIds: string[], selected: boolean) =>
    setRowSelection((current) => {
      const next = { ...current };
      for (const id of memberIds) {
        if (selected) next[id] = true;
        else delete next[id];
      }
      return next;
    });

  const handleGroupBy = (next: ListGroupBy | null) => {
    setGroupBy(next);
    setChosenExpanded(null);
  };

  const statusCounts = useMemo(() => {
    const deceased = members.filter((m) => isDeceased(m)).length;
    return {
      all: members.length,
      alive: members.length - deceased,
      deceased,
    };
  }, [members]);

  // Lifespan bars share one axis: from the half-century before the earliest
  // birth to today.
  const lifespanAxis = useMemo(() => {
    const years = members
      .map((m) => getYear(m.date.birth))
      .filter((y): y is number => y !== null);
    const end = new Date().getFullYear();
    const start = years.length
      ? Math.floor(Math.min(...years) / 50) * 50
      : 1900;
    return { start, end };
  }, [members]);

  const handleAddPerson = () => {
    const rightmost = members.reduce(
      (max, m) => Math.max(max, m.position.x),
      -NODE_WIDTH,
    );
    pending.createNew(createMember({ x: rightmost + NODE_WIDTH + 60, y: 0 }));
  };

  const confirmDelete = () => {
    for (const member of membersToDelete) void removeMember(member.id);
    selectPeople(
      membersToDelete.map((member) => member.id),
      false,
    );
    setMembersToDelete([]);
  };

  const csvValue = (person: PersonRow, id: ListColumnId): string => {
    const { member } = person;
    switch (id) {
      case "name":
        return listName(person);
      case "lifespan":
      case "age":
        return String(person.age ?? "");
      case "gender":
        return tCommon(`gender.${member.gender ?? "unset"}`);
      case "birth":
      case "death":
        return member.date[id] ?? "";
      case "childrenCount":
      case "generation":
        return String(person[id] ?? "");
      case "status":
        return isDeceased(member) ? t("status.deceased") : t("status.alive");
      case "photo":
        return "";
      default:
        return member[id] ?? "";
    }
  };

  const exportCsv = (rows: PersonRow[]) => {
    const exportColumns = visibleColumns.filter((id) => id !== "photo");
    const header = exportColumns.map((id) => t(COLUMN_TITLE_KEYS[id]));
    const csv = toCsv([
      header,
      ...rows.map((person) => exportColumns.map((id) => csvValue(person, id))),
    ]);
    const workspaceName =
      activeTree?.name?.replace(/[^a-z0-9]/gi, "-").toLowerCase() ?? "members";
    downloadCsv(`${workspaceName}-members.csv`, csv);
  };

  if (loadFailed) {
    return (
      <ViewLayout title={t("title")}>
        <LoadError onRetry={() => void refreshMembers()} />
      </ViewLayout>
    );
  }

  return (
    <ViewLayout
      title={t("title")}
      subtitle={
        isReady ? (
          <span aria-live="polite" aria-atomic="true">
            {t("subtitle", {
              count: statusCounts.all,
              living: statusCounts.alive,
            })}
          </span>
        ) : (
          <Skeleton className="h-4 w-32" />
        )
      }
      contentClassName="md:flex md:min-h-0 md:flex-col md:overflow-hidden"
      action={
        <>
          <Button
            variant="outline"
            onClick={() => exportCsv(peopleInOrder(table))}
            disabled={pagedCount === 0}
          >
            <Download />
            {t("export-csv")}
          </Button>
          {canWrite && (
            <Button onClick={handleAddPerson} shortcut="new-person">
              <Plus />
              {t("add-person")}
            </Button>
          )}
        </>
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="chip"
            size="sm"
            spacing={2}
            value={filters.status}
            onValueChange={(v) =>
              v &&
              setFilters({
                ...filters,
                status: v as ListFilterState["status"],
              })
            }
            aria-label={t("filter-status")}
          >
            {(["all", "alive", "deceased"] as const).map((key) => (
              <ToggleGroupItem key={key} value={key}>
                {t(`chip.${key}`)}
                <span className="tabular-nums opacity-60">
                  {statusCounts[key]}
                </span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Separator
            orientation="vertical"
            className="mx-1 hidden data-[orientation=vertical]:h-5 sm:block"
          />
          <SearchInput
            size="sm"
            containerClassName="w-full sm:w-52"
            placeholder={t("search-placeholder")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onClear={() => setSearchQuery("")}
          />
          <ListFilters filters={filters} onChange={setFilters} />
          <ListGroupMenu
            groupBy={groupBy}
            onChange={handleGroupBy}
            onExpandAll={(open) => setChosenExpanded(open ? true : {})}
          />
          <div className="flex items-center gap-2 sm:ml-auto">
            <ListCustomizePopover />
            {canInlineEdit && (
              <Button
                variant={inlineEdit ? "default" : "outline"}
                size="sm"
                aria-pressed={inlineEdit}
                onClick={() => setInlineEdit((v) => !v)}
              >
                <Pencil />
                {t("inline-edit.toggle")}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <PartialTreeNotice className="mb-2" />
      {inlineEditActive && (
        <p className="mb-2 px-1 text-xs text-muted-foreground">
          {t("inline-edit.toggle-on-hint")}
        </p>
      )}

      {/* Phone: one card, a row per person */}
      <div className="overflow-hidden rounded-2xl border bg-card shadow-xs md:hidden">
        {!isReady ? (
          Array.from({ length: SKELETON_ROWS }).map((_, index) => (
            <div
              key={index}
              className="flex items-center gap-3 border-b px-4 py-3 last:border-0"
            >
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))
        ) : pagedCount === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {t("table.no-members")}
          </div>
        ) : (
          <ul className="divide-y">
            {pageRows.map((row) => {
              if (row.getIsGrouped()) {
                return (
                  <li key={row.id} className="bg-muted/50">
                    <ListGroupHeader row={row} className="w-full px-4 py-3" />
                  </li>
                );
              }
              const { member } = row.original;
              return (
                <li key={row.id} className="flex items-center gap-1 pr-2">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left"
                    onClick={() => openMember(member.id)}
                  >
                    <MemberAvatar member={member} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {listName(row.original)}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[
                          formatDate(member.date.birth),
                          member.date.death
                            ? `† ${formatDate(member.date.death)}`
                            : null,
                          member.birthplace,
                        ]
                          .filter((x) => x && x !== "—")
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                  <ListRowActions
                    member={member}
                    canWrite={canWrite}
                    onDelete={(person) => setMembersToDelete([person])}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Desktop table */}
      <div className="relative hidden min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-xs md:flex">
        <ListTable
          table={table}
          isReady={isReady}
          canWrite={canWrite}
          inlineEdit={inlineEditActive}
          resized={Object.keys(sizing).length > 0}
          lifespanAxis={lifespanAxis}
          withSelectionBar={selectedPeople.length > 0}
          cellText={csvValue}
          onSelect={selectPeople}
          onDelete={(person) => setMembersToDelete([person])}
        />
        {selectedPeople.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center *:pointer-events-auto">
            <ListSelectionBar
              selectedIds={selectedPeople.map(({ member }) => member.id)}
              canWrite={canWrite}
              onExport={() =>
                // In the order shown, then those the filters hide right now.
                exportCsv(
                  [...new Set([...peopleInOrder(table), ...people])].filter(
                    ({ member }) => rowSelection[member.id],
                  ),
                )
              }
              onRemove={() =>
                setMembersToDelete(selectedPeople.map(({ member }) => member))
              }
              onClear={() => setRowSelection({})}
            />
          </div>
        )}
      </div>
      {isReady && pagedCount > 0 && (
        <ListPagination
          page={page}
          pageSize={pageSize}
          total={pagedCount}
          grouped={!!groupBy}
          onPageChange={setPage}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(0);
          }}
        />
      )}

      <MemberSheet
        isOpen={!!pending.newMember}
        onClose={pending.closeSheet}
        member={pending.newMember}
        isNewMember
        onSaveNewMember={pending.saveNewMember}
      />

      <RemoveMemberDialog
        isOpen={membersToDelete.length > 0}
        members={membersToDelete}
        onConfirm={confirmDelete}
        onCancel={() => setMembersToDelete([])}
      />
    </ViewLayout>
  );
};
