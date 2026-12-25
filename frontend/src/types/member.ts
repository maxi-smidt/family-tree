import { Disease } from "./disease";
import { snapToGrid } from "@/utils/gridUtils";
import type { RelativeKind } from "@/utils/relatives";

export type Gender = "m" | "f" | "o";

/**
 * Relation types live in an instance-wide, admin-managed registry served by
 * the backend (`GET /relation-types`), so the type is an open string.
 */
export type RelationType = string;

/** The tree structure is built from "parent" relations; this type is fixed. */
export const PARENT_RELATION_TYPE: RelationType = "parent";

/** Row shape of the backend relation type registry. */
export interface RelationTypeDB {
  id: RelationType;
  description: string | null;
  label: string | null;
  color: string | null;
  stroke_width: number | null;
  stroke_dasharray: string | null;
}

export interface Relation {
  fromMemberId: string;
  toMemberId: string;
  relationType: RelationType;
}

export interface PlaceLived {
  location: string;
  from?: string | null;
  to?: string | null;
}

export function isDeceased(member: Pick<Member, "deceased" | "date">): boolean {
  return member.deceased || !!member.date.death;
}

export interface Member {
  id: string;
  /** Null while nobody recorded it. */
  gender: Gender | null;
  academicTitle: string | null;
  firstName: string;
  middleNames: string | null;
  baptismalName: string | null;
  lastName: string;
  maidenName: string | null;
  imageData: string | null;
  deceased: boolean;
  adopted: boolean;
  date: {
    birth: string;
    death: string | null;
    birthSort?: string | null;
    deathSort?: string | null;
  };
  parents: {
    paternalParent: string | null;
    maternalParent: string | null;
  };
  additionalData: string | null;
  birthplace: string | null;
  hometown: string | null;
  cemetery: string | null;
  placesLived: PlaceLived[];
  isCollapsed: boolean;
  position: {
    x: number;
    y: number;
  };
  relations?: Relation[];
  diseases?: Disease[];
  /**
   * Whether the fields only `GET /members/{id}` returns (`additionalData`,
   * `adopted`, `diseases`) were loaded. Without it they are placeholders, not
   * values.
   */
  hasDetail?: boolean;
  // Only set for members loaded from a virtual view.
  sourceWorkspaceId?: string;
  sourceWorkspaceName?: string;
  sourceWorkspaceIds?: string[];
  sourceWorkspaceNames?: string[];
  mergedFromIds?: string[];
  isMerged?: boolean;
  onEdit?: () => void;
  onView?: () => void;
  onAddRelative?: (kind: RelativeKind) => void;
  [key: string]: unknown;
}

export class MemberObject {
  static equal(m1: Member, m2: Member) {
    return this.equalDB(mapMemberToDB(m1), mapMemberToDB(m2));
  }

  static equalDB(m1: MemberDB, m2: MemberDB) {
    // Normalize strings for comparison (case-insensitive, trimmed)
    const normalizeStr = (str: string | null): string => {
      return (str || "").toLowerCase().trim();
    };

    return (
      normalizeStr(m1.academicTitle) === normalizeStr(m2.academicTitle) &&
      normalizeStr(m1.firstName) === normalizeStr(m2.firstName) &&
      normalizeStr(m1.middleNames) === normalizeStr(m2.middleNames) &&
      normalizeStr(m1.baptismalName) === normalizeStr(m2.baptismalName) &&
      normalizeStr(m1.lastName) === normalizeStr(m2.lastName) &&
      m1.gender === m2.gender &&
      m1.dateOfBirth === m2.dateOfBirth &&
      m1.dateOfDeath === m2.dateOfDeath &&
      m1.deceased === m2.deceased
    );
  }
}

export interface MemberDB {
  id: string;
  gender: string | null;
  academicTitle: string | null;
  firstName: string;
  middleNames: string | null;
  baptismalName: string | null;
  lastName: string;
  maidenName: string | null;
  imageData: string | null;
  dateOfBirth: string | null;
  dateOfDeath: string | null;
  dateOfBirthSort?: string | null;
  dateOfDeathSort?: string | null;
  deceased: boolean;
  adopted: boolean;
  additionalData?: string | null;
  birthplace?: string | null;
  hometown?: string | null;
  cemetery?: string | null;
  placesLived?: string | null;
  isCollapsed: number;
  positionX: number;
  positionY: number;
  // Only present for members returned by virtual view endpoints.
  sourceWorkspaceId?: string;
  sourceWorkspaceName?: string;
  sourceWorkspaceIds?: string[];
  sourceWorkspaceNames?: string[];
  mergedFromIds?: string[];
  isMerged?: boolean;
  /** A living person a public link hides: only their place in the tree is sent. */
  hidden?: boolean;
}

/** A lightweight member hit returned by the authenticated cross-tree search. */
export interface MemberSearchHitDB extends MemberDB {
  workspaceId: string;
  workspaceName: string;
}

/** A section label on a `WorkspaceSearchHitDB`, readable by the caller. */
export interface WorkspaceSearchSectionLabelDB {
  id: string;
  name: string;
}

/** A workspace-search hit (#1024): the member surface plus every section
 *  label the caller may read. `unassigned` is only ever true for a
 *  whole-workspace caller — a scoped caller cannot distinguish "no section"
 *  from "a section they cannot see". */
export interface WorkspaceSearchHitDB extends MemberDB {
  sections: WorkspaceSearchSectionLabelDB[];
  unassigned: boolean;
}

/** One page of `WorkspaceService.searchWorkspace()` results. */
export interface WorkspaceSearchResultDB {
  items: WorkspaceSearchHitDB[];
  total: number;
  has_more: boolean;
  next_cursor: string | null;
}

export interface RelationDB {
  from_member_id: string;
  to_member_id: string;
  relation_type: string;
}

export interface MemberUpdate {
  gender?: Gender | null;
  academicTitle?: string | null;
  firstName?: string;
  middleNames?: string | null;
  baptismalName?: string | null;
  lastName?: string;
  maidenName?: string | null;
  imageData?: string | null;
  dateOfBirth?: string | null;
  dateOfDeath?: string | null;
  deceased?: boolean;
  adopted?: boolean;
  paternalParentId?: string | null;
  maternalParentId?: string | null;
  additionalData?: string | null;
  birthplace?: string | null;
  hometown?: string | null;
  cemetery?: string | null;
  placesLived?: string | null;
  isCollapsed?: boolean;
  positionX?: number;
  positionY?: number;
}

function parsePlacesLived(raw: string | null | undefined): PlaceLived[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PlaceLived[]) : [];
  } catch {
    return [];
  }
}

export function mapMemberFromDB(
  row: MemberDB,
  relations: RelationDB[] = [],
  diseases: Disease[] = [],
): Member {
  return {
    id: row.id,
    gender: (row.gender as Gender) || null,
    academicTitle: row.academicTitle ?? null,
    firstName: row.firstName,
    middleNames: row.middleNames,
    baptismalName: row.baptismalName,
    lastName: row.lastName,
    maidenName: row.maidenName,
    imageData: row.imageData,
    deceased: !!row.deceased,
    adopted: !!row.adopted,
    date: {
      birth: row.dateOfBirth ?? "",
      death: row.dateOfDeath,
      birthSort: row.dateOfBirthSort ?? null,
      deathSort: row.dateOfDeathSort ?? null,
    },
    parents: {
      paternalParent: null,
      maternalParent: null,
    },
    additionalData: row.additionalData ?? null,
    birthplace: row.birthplace ?? null,
    hometown: row.hometown ?? null,
    cemetery: row.cemetery ?? null,
    placesLived: parsePlacesLived(row.placesLived),
    isCollapsed: !!row.isCollapsed,
    position: snapToGrid({ x: row.positionX, y: row.positionY }),
    relations: relations.map((r) => ({
      fromMemberId: r.from_member_id,
      toMemberId: r.to_member_id,
      relationType: r.relation_type as RelationType,
    })),
    diseases: diseases,
    sourceWorkspaceId: row.sourceWorkspaceId,
    sourceWorkspaceName: row.sourceWorkspaceName,
    sourceWorkspaceIds: row.sourceWorkspaceIds,
    sourceWorkspaceNames: row.sourceWorkspaceNames,
    mergedFromIds: row.mergedFromIds,
    isMerged: row.isMerged,
  };
}

export function mapMemberToDB(member: Member): MemberDB {
  return {
    id: member.id,
    gender: member.gender,
    academicTitle: member.academicTitle ?? null,
    firstName: member.firstName,
    middleNames: member.middleNames,
    baptismalName: member.baptismalName,
    lastName: member.lastName,
    maidenName: member.maidenName,
    imageData: member.imageData,
    dateOfBirth: member.date.birth || null,
    dateOfDeath: member.date.death,
    deceased: member.deceased,
    adopted: member.adopted,
    positionX: member.position.x,
    positionY: member.position.y,
    additionalData: member.additionalData ? member.additionalData : null,
    birthplace: member.birthplace ?? null,
    hometown: member.hometown ?? null,
    cemetery: member.cemetery ?? null,
    placesLived:
      member.placesLived.length > 0 ? JSON.stringify(member.placesLived) : null,
    isCollapsed: member.isCollapsed ? 1 : 0,
  };
}

export function createMember(position: { x: number; y: number }): Member {
  return {
    id: crypto.randomUUID(),
    gender: null,
    academicTitle: null,
    firstName: "",
    middleNames: null,
    baptismalName: null,
    lastName: "",
    maidenName: null,
    imageData: null,
    deceased: false,
    adopted: false,
    date: { birth: "", death: null },
    parents: { paternalParent: null, maternalParent: null },
    additionalData: null,
    birthplace: null,
    hometown: null,
    cemetery: null,
    placesLived: [],
    isCollapsed: false,
    position: snapToGrid(position),
  };
}
