import { Activity } from "@/types/activity";
import { ShareArea } from "@/types/workspace";

const TARGET_AREAS: Record<string, ShareArea> = {
  disease: "diseases",
  document: "sources",
  document_file: "sources",
  event: "events",
  gallery_image: "gallery",
  story: "stories",
};

const isFilled = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : !!value;

/** The areas undoing this delete brings content back to: the record's own,
 *  and what went with a deleted person. The backend enforces the same rule
 *  (``undo_areas`` in ``activity_areas.py``); this only hides the button. */
export function undoAreas(activity: Activity): ShareArea[] {
  const areas = new Set<ShareArea>([
    TARGET_AREAS[activity.targetType] ?? "tree",
  ]);
  const snapshot = activity.details?.snapshot as
    | (Record<string, unknown> & { member?: Record<string, unknown> })
    | undefined;
  if (isFilled(snapshot?.diseases)) areas.add("diseases");
  if (isFilled(snapshot?.citations)) areas.add("sources");
  if (isFilled(snapshot?.member?.additional_data)) areas.add("stories");
  if (isFilled(snapshot?.member?.image_data)) areas.add("gallery");
  return [...areas];
}
