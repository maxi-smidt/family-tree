import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type TouchEvent,
} from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { Column, Header } from "@tanstack/react-table";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortButton,
} from "@/components/ui/table";
import { MemberAvatar } from "@/components/shared/MemberAvatar";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import { cn } from "@/lib/utils";
import type { Member } from "@/types/member";
import { canEditArea } from "@/utils/accessLevels";
import { openMember } from "@/utils/openMember";
import {
  neighbour,
  rowSelectionKey,
  selectedCellsText,
  type CellPosition,
} from "./cellSelection";
import { COLUMN_TITLE_KEYS, type ListColumnId } from "./columns";
import { EditableCell } from "./EditableCell";
import { ListGroupHeader } from "./ListGroupHeader";
import { ListRowActions } from "./ListRowActions";
import { MemberCell, listName, type LifespanAxis } from "./MemberCell";
import {
  peopleIn,
  type PeopleTable,
  type PeopleTableCell,
  type PeopleTableRow,
  type PersonRow,
} from "./peopleTable";

type PeopleColumn = Column<
  PeopleTable["options"]["features"],
  PeopleTableRow["original"]
>;
type PeopleHeader = Header<
  PeopleTable["options"]["features"],
  PeopleTableRow["original"]
>;

type Selection = PeopleTable["state"]["rowSelection"];

const SKELETON_ROWS = 6;

const EDITABLE_COLUMNS = new Set<string>([
  "name",
  "firstName",
  "lastName",
  "maidenName",
  "gender",
  "birthplace",
  "hometown",
  "cemetery",
  "birth",
  "death",
] satisfies ListColumnId[]);

/** Their cells hold more than the value being edited. */
const COMPOSED_COLUMNS = new Set(["name", "firstName", "photo"]);

// Brings the image cropper along, which the list itself doesn't need.
const PortraitEditor = lazy(() => import("./PortraitEditor"));

const CELL_CLASSES: Partial<Record<string, string>> = {
  birth: "tabular-nums",
  death: "text-muted-foreground tabular-nums",
  hometown: "text-muted-foreground",
};

interface ListTableProps {
  table: PeopleTable;
  isReady: boolean;
  canWrite: boolean;
  inlineEdit: boolean;
  /** Whether the user has set any column width themselves. */
  resized: boolean;
  lifespanAxis: LifespanAxis;
  /** What a cell gives when it is copied. */
  cellText: (person: PersonRow, columnId: ListColumnId) => string;
  /** Leaves room at the end for the bar floating over the last rows. */
  withSelectionBar: boolean;
  onSelect: (memberIds: string[], selected: boolean) => void;
  onDelete: (member: Member) => void;
}

/**
 * The cell being edited. In a name it is one part of it, or the portrait
 * before it.
 */
interface Editing extends CellPosition {
  field: ListColumnId;
  /** Keeps the row from changing its height while the input is open. */
  height?: number;
}

/** The people list on a desktop: a spreadsheet that groups and pins. */
export function ListTable({
  table,
  isReady,
  canWrite,
  inlineEdit,
  resized,
  lifespanAxis,
  cellText,
  withSelectionBar,
  onSelect,
  onDelete,
}: ListTableProps) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const [scrolled, setScrolled] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  const touched = useRef(false);

  const columns = table.getVisibleLeafColumns();
  const rows = table.getRowModel().rows;
  const canEditPhotos = useWorkspaceStore((s) =>
    canEditArea(s.selectedTree, "gallery"),
  );
  const isEditable = (columnId: string) =>
    inlineEdit &&
    (EDITABLE_COLUMNS.has(columnId) || (columnId === "photo" && canEditPhotos));
  const pinnedWidth = table.getStartTotalSize();
  const withPortrait = !table.getColumn("photo")!.getIsVisible();

  // Pinned columns need a solid background, as the others slide below them.
  const pinned = (column: PeopleColumn, head = false) => {
    if (column.getIsPinned() !== "start") return {};
    return {
      className: cn(
        "sticky z-10 bg-card",
        !head &&
          "group-hover/row:bg-[color-mix(in_oklab,var(--muted)_40%,var(--card))] group-data-[state=selected]/row:bg-(--selected)",
        scrolled &&
          column.getIsLastColumn("start") &&
          // Cells of a collapsed table draw no shadow, so a line marks the edge.
          "bg-linear-to-l from-border from-[1px] to-transparent to-[1px]",
      ),
      style: { left: column.getStart("start") } satisfies CSSProperties,
    };
  };

  const isEditing = ({ rowId, columnId }: CellPosition) =>
    inlineEdit && editing?.rowId === rowId && editing.columnId === columnId;

  const cellElement = ({ rowId, columnId }: CellPosition) =>
    gridRef.current?.querySelector<HTMLElement>(
      `[data-row="${CSS.escape(rowId)}"][data-column="${CSS.escape(columnId)}"]`,
    );

  /** Selects the cell, or stretches the selection up to it. */
  const goTo = (position: CellPosition, extend = false) => {
    if (extend) {
      table.setCellSelection((ranges) => [
        ...ranges.slice(0, -1),
        {
          ...ranges[ranges.length - 1],
          focusRowId: position.rowId,
          focusColumnId: position.columnId,
        },
      ]);
    } else {
      table.setFocusedCell(position.rowId, position.columnId);
    }
    const element = cellElement(position);
    if (!extend) element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const startEditing = (position: CellPosition, field?: string) => {
    table.setFocusedCell(position.rowId, position.columnId);
    setEditing({
      ...position,
      height: cellElement(position)?.offsetHeight,
      field: (field ??
        (position.columnId === "name"
          ? "firstName"
          : position.columnId)) as ListColumnId,
    });
  };

  // An input that closes takes the focus with it; the arrow keys need it back.
  useEffect(() => {
    if (editing || document.activeElement !== document.body) return;
    const [range] = table.atoms.cellSelection.get().slice(-1);
    if (range) {
      cellElement({
        rowId: range.anchorRowId,
        columnId: range.anchorColumnId,
      })?.focus({ preventScroll: true });
    }
    // Only when editing ends.
    // eslint-disable-next-line react/exhaustive-deps
  }, [editing]);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const at = cellAt(event);
    if (!at || event.altKey) return;
    const { key } = event;

    if (isEditing(at)) {
      // Dates keep the key to reach their calendar. Leaving the input saves it.
      const leaves =
        key === "Tab" &&
        event.target instanceof HTMLInputElement &&
        at.columnId !== "birth" &&
        at.columnId !== "death";
      const next =
        leaves &&
        neighbour(
          table,
          at,
          event.shiftKey ? "ArrowLeft" : "ArrowRight",
          false,
        );
      if (next && next.columnId !== at.columnId) {
        event.preventDefault();
        goTo(next);
      }
      return;
    }

    const [range] = table.atoms.cellSelection.get().slice(-1);
    const toEdge = event.ctrlKey || event.metaKey;
    if (key === "Escape") {
      if (!range) return;
      table.resetCellSelection(true);
    } else if (toEdge && key.toLowerCase() === "a") {
      table.selectAllCells();
    } else if ((key === "Enter" && !toEdge) || key === "F2") {
      // Links and buttons inside a cell answer to Enter themselves.
      if (key === "Enter" && event.target !== cellElement(at)) return;
      if (isEditable(at.columnId)) startEditing(at);
      else if (key === "Enter" && at.columnId === "name") openMember(at.rowId);
      else return;
    } else {
      const extend = event.shiftKey && !!range;
      const next = neighbour(
        table,
        !range
          ? at
          : extend
            ? { rowId: range.focusRowId, columnId: range.focusColumnId }
            : { rowId: range.anchorRowId, columnId: range.anchorColumnId },
        key,
        toEdge,
      );
      if (!next) return;
      goTo(next, extend);
    }
    event.preventDefault();
  };

  const handleCopy = (event: ClipboardEvent<HTMLElement>) => {
    const at = cellAt(event);
    const cells = table.getSelectedCellCount();
    if (!at || isEditing(at) || cells === 0) return;
    event.preventDefault();
    event.clipboardData.setData(
      "text/plain",
      selectedCellsText(table, cellText),
    );
    toast.success(t("cells-copied", { count: cells }));
  };

  const firstRow = rows.find((row) => !row.getIsGrouped());
  const firstColumn = columns.find(
    ({ columnDef }) => columnDef.enableCellSelection !== false,
  );

  /** What makes a table cell one that can be selected, and maybe edited. */
  const cellProps = (cell: PeopleTableCell, editable: boolean) => {
    if (!cell.getCanSelect()) return {};
    const position = { rowId: cell.row.id, columnId: cell.column.id };
    const inEdit = isEditing(position);
    const edit = (event: MouseEvent<HTMLElement>) =>
      startEditing(
        position,
        (event.target as Element).closest<HTMLElement>("[data-field]")?.dataset
          .field,
      );
    return {
      "data-row": position.rowId,
      "data-column": position.columnId,
      "aria-selected": cell.getIsSelected(),
      // One cell is reachable with Tab, the arrow keys lead to the others.
      tabIndex:
        cell.getIsFocused() ||
        (cell.row === firstRow &&
          cell.column === firstColumn &&
          !table.atoms.cellSelection.get().length)
          ? 0
          : -1,
      onFocus: () => {
        if (!table.atoms.cellSelection.get().length)
          table.setFocusedCell(position.rowId, position.columnId);
      },
      ...(inEdit && {
        onMouseDown: (event: MouseEvent<HTMLElement>) => {
          // The whole cell is the input: clicking beside the text stays in it.
          const target = event.target as Element;
          if (
            event.currentTarget.contains(target) &&
            !target.closest("input, button, [data-field]")
          )
            event.preventDefault();
        },
      }),
      ...(!inEdit && {
        onMouseDown: (event: MouseEvent<HTMLElement>) => {
          if (event.button === 0) cell.getSelectionStartHandler()(event);
        },
        onMouseEnter: cell.getSelectionExtendHandler(),
        onClickCapture: (event: MouseEvent<HTMLElement>) => {
          // Adding to the selection must not open the person as well.
          if (event.shiftKey || event.ctrlKey || event.metaKey)
            event.stopPropagation();
        },
        // There is no double-click with a finger.
        onClick: (event: MouseEvent<HTMLElement>) => {
          if (editable && touched.current) edit(event);
        },
        onDoubleClick: (event: MouseEvent<HTMLElement>) => {
          if (editable) edit(event);
        },
      }),
    };
  };

  const editor = ({ original }: PeopleTableRow, current: Editing) => {
    const props = {
      member: original.member,
      // By then another cell may be open.
      onDone: () => setEditing((now) => (now === current ? null : now)),
    };
    return current.field === "photo" ? (
      <Suspense fallback={<MemberAvatar member={original.member} size="sm" />}>
        <PortraitEditor {...props} />
      </Suspense>
    ) : (
      <EditableCell
        key={current.field}
        columnId={current.field}
        fitText={current.columnId === "name"}
        {...props}
      />
    );
  };

  return (
    <Table
      ref={gridRef}
      role="grid"
      aria-multiselectable
      onPointerDown={(event) => {
        touched.current = event.pointerType === "touch";
      }}
      onKeyDown={handleKeyDown}
      onCopy={handleCopy}
      className="table-fixed"
      style={{ minWidth: table.getTotalSize() }}
      containerClassName={cn(
        "flex-1 overflow-auto",
        withSelectionBar && "pb-16",
      )}
      onContainerScroll={(event) =>
        setScrolled(event.currentTarget.scrollLeft > 0)
      }
    >
      <caption className="sr-only">{t("table.caption")}</caption>
      <colgroup>
        {columns.map((column) => (
          <col
            key={column.id}
            // Spare room is shared by all columns until one was resized; from
            // then on widths are taken literally and the last column fills up.
            style={
              resized && column.id === "actions"
                ? undefined
                : { width: column.getSize() }
            }
          />
        ))}
      </colgroup>
      <TableHeader className="sticky top-0 z-20 bg-card">
        <TableRow className="hover:bg-transparent">
          {table.getHeaderGroups()[0].headers.map((header) => (
            <HeaderCell
              key={header.id}
              table={table}
              header={header}
              resized={resized}
              onSelect={onSelect}
              {...pinned(header.column, true)}
            />
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {!isReady ? (
          Array.from({ length: SKELETON_ROWS }).map((_, rowIndex) => (
            <TableRow key={rowIndex}>
              {columns.map((column) => (
                <TableCell key={column.id}>
                  {column.id !== "select" && (
                    <Skeleton
                      className={
                        column.id === "actions"
                          ? "size-8"
                          : "h-4 w-full max-w-28"
                      }
                    />
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))
        ) : rows.length === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell
              colSpan={columns.length}
              className="h-24 text-center text-muted-foreground"
            >
              {t("table.no-members")}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((row) =>
            row.getIsGrouped() ? (
              <GroupRow
                key={row.id}
                row={row}
                columnCount={columns.length}
                selection={table.state.rowSelection}
                onSelect={onSelect}
              />
            ) : (
              <table.Subscribe
                key={row.id}
                source={table.atoms.cellSelection}
                selector={(ranges) =>
                  // The last part decides whether Tab leads to the first cell.
                  `${rowSelectionKey(row)} ${row === firstRow && !ranges.length}`
                }
              >
                {() => (
                  <TableRow
                    className="group/row [--selected:color-mix(in_oklab,var(--primary-soft)_55%,var(--card))] data-[state=selected]:bg-(--selected)"
                    data-state={row.getIsSelected() ? "selected" : undefined}
                  >
                    {columns.map((column) => {
                      const { member } = row.original;
                      const id = column.id;
                      const cell = row.getAllCellsByColumnId()[id];
                      const editable = isEditable(id);
                      const current = isEditing({ rowId: row.id, columnId: id })
                        ? editing
                        : null;
                      const { className, style } = pinned(column);
                      return (
                        <TableCell
                          key={id}
                          style={{
                            ...style,
                            scrollMarginLeft: pinnedWidth,
                            height: current?.height,
                          }}
                          className={cn(
                            !current && "truncate",
                            CELL_CLASSES[id],
                            id === "actions" && "text-right",
                            cell.getCanSelect() &&
                              "relative scroll-mt-11 outline-none",
                            cell.getCanSelect() && !current && "select-none",
                            editable && !current && "cursor-cell",
                            className,
                          )}
                          {...cellProps(cell, editable)}
                        >
                          {id === "select" ? (
                            <Checkbox
                              checked={row.getIsSelected()}
                              aria-label={t("selection.select-person", {
                                name: listName(row.original),
                              })}
                              onChange={row.getToggleSelectedHandler()}
                            />
                          ) : id === "actions" ? (
                            <ListRowActions
                              member={member}
                              canWrite={canWrite}
                              onDelete={onDelete}
                            />
                          ) : current && !COMPOSED_COLUMNS.has(id) ? (
                            editor(row, current)
                          ) : (
                            <MemberCell
                              person={row.original}
                              columnId={id as ListColumnId}
                              withPortrait={withPortrait}
                              lifespanAxis={lifespanAxis}
                              editable={editable}
                              portraitEditable={isEditable("photo")}
                              editing={
                                current && {
                                  field: current.field,
                                  input: editor(row, current),
                                }
                              }
                            />
                          )}
                          <CellSelectionMark cell={cell} />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                )}
              </table.Subscribe>
            ),
          )
        )}
      </TableBody>
    </Table>
  );
}

/** The cell an event comes from, unless it is a menu or picker opened there. */
function cellAt(
  event: KeyboardEvent<HTMLElement> | ClipboardEvent<HTMLElement>,
): CellPosition | null {
  const target = event.target as Element;
  if (!event.currentTarget.contains(target)) return null;
  const { row, column } =
    target.closest<HTMLElement>("[data-row]")?.dataset ?? {};
  return row && column ? { rowId: row, columnId: column } : null;
}

/** Tints a selected cell and draws its part of the line around the block. */
function CellSelectionMark({ cell }: { cell: PeopleTableCell }) {
  if (!cell.getIsSelected()) return null;
  const edges = cell.getSelectionEdges();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 border-primary",
        // As in a spreadsheet, the cell it started from stays clear.
        !cell.getIsFocused() && "bg-primary/10",
        edges.top && "border-t-2",
        edges.right && "border-r-2",
        edges.bottom && "border-b-2",
        edges.left && "border-l-2",
      )}
    />
  );
}

/** Ticked for all, dashed for some of `ids`. */
function SelectAll({
  ids,
  selection,
  label,
  onSelect,
}: {
  ids: string[];
  selection: Selection;
  label: string;
  onSelect: ListTableProps["onSelect"];
}) {
  const count = ids.filter((id) => selection[id]).length;
  const all = count > 0 && count === ids.length;
  return (
    <Checkbox
      checked={all}
      indeterminate={count > 0 && !all}
      disabled={ids.length === 0}
      aria-label={label}
      onChange={() => onSelect(ids, !all)}
    />
  );
}

function HeaderCell({
  table,
  header,
  resized,
  onSelect,
  className,
  style,
}: {
  table: PeopleTable;
  header: PeopleHeader;
  resized: boolean;
  onSelect: ListTableProps["onSelect"];
  className?: string;
  style?: CSSProperties;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  const { column } = header;

  if (column.id === "select") {
    return (
      <TableHead className={className} style={style}>
        <SelectAll
          ids={table
            .getFilteredRowModel()
            .rows.map((row) => row.original.member.id)}
          selection={table.state.rowSelection}
          label={t("selection.select-all")}
          onSelect={onSelect}
        />
      </TableHead>
    );
  }
  if (column.id === "actions") {
    return (
      <TableHead>
        <span className="sr-only">{t("menu.actions")}</span>
      </TableHead>
    );
  }

  const startResize = (
    event: MouseEvent<HTMLElement> | TouchEvent<HTMLElement>,
  ) => {
    // Until now the browser may have stretched the columns to fill the page.
    // Start from the widths on screen, so that nothing jumps.
    if (!resized) {
      const cells = event.currentTarget.closest("tr")!.children;
      const widths = table
        .getVisibleLeafColumns()
        .map((c, i): [string, number] => [
          c.id,
          Math.floor(cells[i].getBoundingClientRect().width),
        ])
        .filter(([id]) => id !== "select" && id !== "actions");
      flushSync(() => table.setColumnSizing(Object.fromEntries(widths)));
    }
    header.getResizeHandler()(event);
  };

  const title = t(COLUMN_TITLE_KEYS[column.id as ListColumnId]);
  const sorted = column.getIsSorted();
  // Grouping sorts by the group first; only the user's own columns count.
  const ownSorting = table.state.sorting.filter(
    ({ id }) => !table.state.grouping.includes(id),
  );
  const sortIndex = ownSorting.findIndex(({ id }) => id === column.id);
  return (
    <TableHead
      className={cn("group/head relative", className)}
      style={style}
      aria-sort={
        !column.getCanSort()
          ? undefined
          : sorted === "asc"
            ? "ascending"
            : sorted === "desc"
              ? "descending"
              : "none"
      }
    >
      {column.getCanSort() ? (
        <TableSortButton
          active={!!sorted}
          direction={sorted || "asc"}
          className="max-w-full"
          title={t("sort-hint")}
          onClick={column.getToggleSortingHandler()}
        >
          <span className="truncate">{title}</span>
          {sortIndex >= 0 && ownSorting.length > 1 && (
            <span className="text-[10px] tabular-nums opacity-70">
              {sortIndex + 1}
            </span>
          )}
        </TableSortButton>
      ) : (
        title
      )}
      <span
        aria-hidden="true"
        data-testid={`resize-${column.id}`}
        title={t("resize-hint")}
        className="absolute inset-y-0 right-0 flex w-3 cursor-col-resize touch-none justify-end py-2.5 select-none"
        onMouseDown={startResize}
        onTouchStart={startResize}
        onDoubleClick={() => column.resetSize()}
      >
        <span
          className={cn(
            "w-0.5 rounded-full bg-border opacity-0 transition-opacity group-hover/head:opacity-100",
            column.getIsResizing() && "bg-primary opacity-100",
          )}
        />
      </span>
    </TableHead>
  );
}

function GroupRow({
  row,
  columnCount,
  selection,
  onSelect,
}: {
  row: PeopleTableRow;
  columnCount: number;
  selection: Selection;
  onSelect: ListTableProps["onSelect"];
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "list-view.view" });
  return (
    <TableRow className="bg-muted/50 hover:bg-muted/70">
      <TableCell colSpan={columnCount} className="py-2">
        {/* Stays in view while the columns scroll sideways. */}
        <div className="sticky left-5 flex w-fit max-w-full items-center gap-3">
          <SelectAll
            ids={peopleIn(row).map((person) => person.member.id)}
            selection={selection}
            label={t("selection.select-group")}
            onSelect={onSelect}
          />
          <ListGroupHeader row={row} />
        </div>
      </TableCell>
    </TableRow>
  );
}
