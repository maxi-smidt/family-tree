import {
  cellSelectionFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  columnOrderingFeature,
  columnPinningFeature,
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createExpandedRowModel,
  createFilteredRowModel,
  createGroupedRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  tableFeatures,
  type Cell,
  type ColumnFiltersState,
  type FilterFn,
  type ReactTable,
  type Row,
  type SortFn,
  type TableState,
} from "@tanstack/react-table";
import {
  buildFamilyGraph,
  defaultFocus,
  generationsFrom,
} from "@/lib/family-graph/familyGraph";
import { isDeceased, type Member } from "@/types/member";
import { getYear } from "@/utils/dateUtils";
import { computeAge } from "@/utils/memberAge";
import type { ListFilterState } from "./ListFilters";

/**
 * The people list as a TanStack table: what each column's value is and how it
 * sorts and filters. How it looks is up to `ListTable` and `MemberCell`.
 */

/** A person with the values the list derives from the rest of the tree. */
export interface PersonRow {
  member: Member;
  age: number | null;
  atDeath: boolean;
  childrenCount: number;
  /** 1 is the oldest; null when unconnected or not asked for. */
  generation: number | null;
}

const listFeatures = tableFeatures({
  cellSelectionFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  columnOrderingFeature,
  columnPinningFeature,
  columnSizingFeature,
  columnResizingFeature,
  columnVisibilityFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  groupedRowModel: createGroupedRowModel(),
  sortedRowModel: createSortedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});
type ListFeatures = typeof listFeatures;

type ListState = Omit<TableState<ListFeatures>, "cellSelection">;
export type PeopleTable = ReactTable<ListFeatures, PersonRow, ListState>;
export type PeopleTableRow = Row<ListFeatures, PersonRow>;
export type PeopleTableCell = Cell<ListFeatures, PersonRow>;

const collator = new Intl.Collator();
const nameOf = ({ member }: PersonRow) =>
  `${member.lastName} ${member.firstName}`.trim().toLocaleLowerCase();

/** Blank text counts as missing, so it sorts last and shares one group. */
const text = (value: string | null | undefined) => value?.trim() || undefined;

const byText: SortFn<ListFeatures, PersonRow> = (a, b, id) =>
  collator.compare(a.getValue<string>(id), b.getValue<string>(id));
const byNumber: SortFn<ListFeatures, PersonRow> = (a, b, id) =>
  a.getValue<number>(id) - b.getValue<number>(id);

const isValue: FilterFn<ListFeatures, PersonRow> = (row, id, value) =>
  row.getValue(id) === value;

/** Every word has to appear somewhere in the person's names. */
const matchesNames: FilterFn<ListFeatures, PersonRow> = (
  { original: { member } },
  _id,
  words: string[],
) => {
  const names = [member.firstName, member.lastName, member.maidenName]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase();
  return words.every((word) => names.includes(word));
};

const contains: FilterFn<ListFeatures, PersonRow> = (row, id, value: string) =>
  (row.getValue<string | undefined>(id) ?? "")
    .toLocaleLowerCase()
    .includes(value);

const inYears: FilterFn<ListFeatures, PersonRow> = (
  row,
  id,
  [from, to]: [number, number],
) => {
  const year = getYear(row.getValue<string | undefined>(id));
  return year !== null && year >= from && year <= to;
};

const helper = createColumnHelper<ListFeatures, PersonRow>();
const textColumn = { sortFn: byText, sortUndefined: "last" } as const;
const numberColumn = { sortFn: byNumber, sortUndefined: "last" } as const;

const listColumns = helper.columns([
  helper.display({
    id: "select",
    size: 44,
    minSize: 44,
    enableResizing: false,
    enableCellSelection: false,
  }),
  helper.accessor(nameOf, {
    id: "name",
    ...textColumn,
    filterFn: matchesNames,
    size: 230,
  }),
  helper.accessor((row) => row.age ?? undefined, {
    id: "lifespan",
    ...numberColumn,
    size: 200,
  }),
  helper.accessor((row) => text(row.member.date.birth), {
    id: "birth",
    ...textColumn,
    filterFn: inYears,
    size: 120,
  }),
  helper.accessor((row) => text(row.member.date.death), {
    id: "death",
    ...textColumn,
    size: 120,
  }),
  helper.accessor((row) => text(row.member.birthplace), {
    id: "birthplace",
    ...textColumn,
    filterFn: contains,
    size: 130,
  }),
  helper.accessor((row) => text(row.member.hometown), {
    id: "hometown",
    ...textColumn,
    size: 130,
  }),
  helper.accessor((row) => !!row.member.imageData, {
    id: "photo",
    enableSorting: false,
    filterFn: isValue,
    size: 80,
  }),
  helper.accessor((row) => text(row.member.firstName), {
    id: "firstName",
    ...textColumn,
    size: 170,
  }),
  helper.accessor((row) => text(row.member.lastName), {
    id: "lastName",
    ...textColumn,
    size: 150,
  }),
  helper.accessor((row) => text(row.member.maidenName), {
    id: "maidenName",
    ...textColumn,
    size: 150,
  }),
  helper.accessor((row) => row.member.gender ?? "o", {
    id: "gender",
    ...textColumn,
    filterFn: isValue,
    size: 130,
  }),
  helper.accessor((row) => text(row.member.cemetery), {
    id: "cemetery",
    ...textColumn,
    size: 160,
  }),
  helper.accessor((row) => row.age ?? undefined, {
    id: "age",
    ...numberColumn,
    size: 100,
  }),
  helper.accessor("childrenCount", { ...numberColumn, size: 110 }),
  helper.accessor((row) => row.generation ?? undefined, {
    id: "generation",
    ...numberColumn,
    size: 130,
  }),
  helper.accessor((row) => (isDeceased(row.member) ? 1 : 0), {
    id: "status",
    ...numberColumn,
    filterFn: isValue,
    size: 120,
  }),
  helper.display({
    id: "actions",
    size: 64,
    minSize: 64,
    enableResizing: false,
    enableCellSelection: false,
  }),
]);

/** Everything about the table that doesn't depend on what the user chose. */
export const LIST_TABLE_OPTIONS = {
  features: listFeatures,
  columns: listColumns,
  defaultColumn: { minSize: 80, maxSize: 640 },
  getRowId: (row: PersonRow) => row.member.id,
  // Clicking a header switches between the two directions, both ways up.
  enableSortingRemoval: false,
  sortDescFirst: false,
  columnResizeMode: "onChange",
  // Group headers are drawn as rows of their own; the columns stay put.
  groupedColumnMode: false,
  // A page holds whole groups, so none is torn apart.
  paginateExpandedRows: false,
  enableRowSelection: (row: PeopleTableRow) => !row.getIsGrouped(),
  enableCellSelection: (cell: PeopleTableCell) => !cell.row.getIsGrouped(),
  // Editing a person must not close groups, jump to the first page or drop the
  // selected cells.
  autoResetCellSelection: false,
  autoResetExpanded: false,
  autoResetPageIndex: false,
} as const;

/**
 * What redraws the whole list. Rows follow the selected cells themselves, so
 * that dragging over cells only touches the rows it changes.
 */
export const listState = ({
  cellSelection: _,
  ...state
}: TableState<ListFeatures>): ListState => state;

/** One row per person, by name: that settles every tie in a sort. */
export function buildPersonRows(
  members: Member[],
  withGenerations: boolean,
): PersonRow[] {
  const childrenCount = new Map<string, number>();
  for (const { parents } of members) {
    for (const id of new Set([parents.paternalParent, parents.maternalParent]))
      if (id) childrenCount.set(id, (childrenCount.get(id) ?? 0) + 1);
  }
  const generations = withGenerations
    ? generationNumbers(members)
    : new Map<string, number>();
  return members
    .map((member) => ({
      member,
      ...computeAge(member),
      childrenCount: childrenCount.get(member.id) ?? 0,
      generation: generations.get(member.id) ?? null,
    }))
    .sort((a, b) => collator.compare(nameOf(a), nameOf(b)));
}

/** Counted from the oldest, like the generations chart does. */
function generationNumbers(members: Member[]): Map<string, number> {
  const graph = buildFamilyGraph(members, []);
  const focus = defaultFocus(graph);
  if (!focus) return new Map();
  const generations = generationsFrom(graph, focus);
  let oldest = 0;
  for (const generation of generations.values())
    oldest = Math.min(oldest, generation);
  return new Map(
    [...generations].map(([id, generation]) => [id, generation - oldest + 1]),
  );
}

const wholeYear = (value: string) =>
  /^\d{4}$/.test(value.trim()) ? Number(value) : null;

/** The search box and the filter controls as column filters. */
export function toColumnFilters(
  search: string,
  filters: ListFilterState,
): ColumnFiltersState {
  const result: ColumnFiltersState = [];
  const words = search.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) result.push({ id: "name", value: words });
  if (filters.status !== "all")
    result.push({ id: "status", value: filters.status === "deceased" ? 1 : 0 });
  if (filters.gender !== "all")
    result.push({ id: "gender", value: filters.gender });
  if (filters.hasPhoto) result.push({ id: "photo", value: true });
  const from = wholeYear(filters.bornFrom);
  const to = wholeYear(filters.bornTo);
  if (from !== null || to !== null)
    result.push({ id: "birth", value: [from ?? 0, to ?? 9999] });
  const birthplace = filters.birthplace.trim().toLocaleLowerCase();
  if (birthplace) result.push({ id: "birthplace", value: birthplace });
  return result;
}

/** The people a row stands for: itself, or everyone in its group. */
export function peopleIn(row: PeopleTableRow): PersonRow[] {
  return row.getIsGrouped()
    ? row.subRows.map((person) => person.original)
    : [row.original];
}

/** Everyone who passes the filters, in the order shown, on all pages. */
export function peopleInOrder(table: PeopleTable): PersonRow[] {
  return table.getSortedRowModel().rows.flatMap(peopleIn);
}

/** First and last known birth year. */
export function birthYears(people: PersonRow[]): [number, number] | null {
  const years = people
    .map((person) => getYear(person.member.date.birth))
    .filter((year): year is number => year !== null);
  return years.length ? [Math.min(...years), Math.max(...years)] : null;
}
