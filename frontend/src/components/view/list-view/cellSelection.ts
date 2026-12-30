import { toTsv } from "@/utils/csvUtils";
import type { ListColumnId } from "./columns";
import type {
  PeopleTable,
  PeopleTableCell,
  PeopleTableRow,
  PersonRow,
} from "./peopleTable";

/**
 * Selecting cells like in a spreadsheet. TanStack Table keeps the selected
 * blocks; this adds what it leaves to the app: keys, copying, and what a row
 * has to redraw for.
 */

export interface CellPosition {
  rowId: string;
  columnId: string;
}

/** The cell the arrow keys lead to, staying on the page and off group headers. */
export function neighbour(
  table: PeopleTable,
  from: CellPosition,
  key: string,
  toEdge: boolean,
): CellPosition | null {
  const rows = table.getRowModel().rows.filter((row) => !row.getIsGrouped());
  const columns = selectableColumns(table);
  const row = rows.findIndex(({ id }) => id === from.rowId);
  const column = columns.findIndex(({ id }) => id === from.columnId);
  if (row < 0 || column < 0) return null;

  const step = (index: number, by: 1 | -1, count: number) =>
    toEdge
      ? by > 0
        ? count - 1
        : 0
      : Math.min(count - 1, Math.max(0, index + by));
  const position = (r: number, c: number) => ({
    rowId: rows[r].id,
    columnId: columns[c].id,
  });
  switch (key) {
    case "ArrowUp":
      return position(step(row, -1, rows.length), column);
    case "ArrowDown":
      return position(step(row, 1, rows.length), column);
    case "ArrowLeft":
      return position(row, step(column, -1, columns.length));
    case "ArrowRight":
      return position(row, step(column, 1, columns.length));
    case "Home":
      return position(toEdge ? 0 : row, 0);
    case "End":
      return position(toEdge ? rows.length - 1 : row, columns.length - 1);
    default:
      return null;
  }
}

/** The selected cells as spreadsheets paste them, gaps left empty. */
export function selectedCellsText(
  table: PeopleTable,
  cellText: (person: PersonRow, columnId: ListColumnId) => string,
): string {
  const rowIds = new Set(table.getCellSelectionRowIds());
  const columnIds = new Set(table.getCellSelectionColumnIds());
  const columns = selectableColumns(table).filter(({ id }) =>
    columnIds.has(id),
  );
  return toTsv(
    table
      .getRowsInDisplayOrder()
      .filter((row) => rowIds.has(row.id) && !row.getIsGrouped())
      .map((row) => {
        const cells = row.getAllCellsByColumnId();
        return columns.map(({ id }) =>
          cells[id].getIsSelected()
            ? cellText(row.original, id as ListColumnId)
            : "",
        );
      }),
  );
}

/** Changes exactly when a row looks different because of the selected cells. */
export function rowSelectionKey(row: PeopleTableRow): string {
  return row.getVisibleCells().map(cellKey).join();
}

function cellKey(cell: PeopleTableCell): string {
  const edges = cell.getSelectionEdges();
  return [
    cell.getIsFocused(),
    cell.getIsSelected(),
    edges.top,
    edges.right,
    edges.bottom,
    edges.left,
  ]
    .map(Number)
    .join("");
}

function selectableColumns(table: PeopleTable) {
  return table
    .getVisibleLeafColumns()
    .filter(({ columnDef }) => columnDef.enableCellSelection !== false);
}
