export type ListColumnId =
  | "name"
  | "lifespan"
  | "photo"
  | "firstName"
  | "lastName"
  | "maidenName"
  | "gender"
  | "birth"
  | "death"
  | "birthplace"
  | "hometown"
  | "cemetery"
  | "age"
  | "childrenCount"
  | "generation"
  | "status";

export const ALL_COLUMN_IDS: ListColumnId[] = [
  "name",
  "lifespan",
  "birth",
  "death",
  "birthplace",
  "hometown",
  "photo",
  "firstName",
  "lastName",
  "maidenName",
  "gender",
  "cemetery",
  "age",
  "childrenCount",
  "generation",
  "status",
];

export const DEFAULT_HIDDEN_COLUMNS: ListColumnId[] = [
  "photo",
  "firstName",
  "lastName",
  "maidenName",
  "gender",
  "cemetery",
  "age",
  "childrenCount",
  "generation",
  "status",
];

/** What the list can be grouped by; each one is also a column. */
export const GROUP_BY_IDS = ["lastName", "birthplace", "generation"] as const;
export type ListGroupBy = (typeof GROUP_BY_IDS)[number];

/** Header texts, below `list-view.view`. */
export const COLUMN_TITLE_KEYS: Record<ListColumnId, string> = {
  name: "table.name",
  lifespan: "table.lifespan",
  photo: "table.photo",
  firstName: "table.first-name",
  lastName: "table.last-name",
  maidenName: "table.maiden-name",
  gender: "table.gender",
  birth: "table.dob",
  death: "table.dod",
  birthplace: "table.birthplace",
  hometown: "table.hometown",
  cemetery: "table.cemetery",
  age: "table.age",
  childrenCount: "table.children",
  generation: "table.generation",
  status: "table.status",
};
