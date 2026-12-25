import { EdgeProps, getStraightPath } from "@xyflow/react";
import { EdgeLine } from "@/components/view/tree-view/edge/EdgeLine";

export const RelationEdge = ({
  sourceX,
  sourceY,
  targetX,
  targetY,
  style = {},
  markerEnd,
  interactionWidth = 40,
}: EdgeProps) => {
  const [edgePath] = getStraightPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  });

  return (
    <EdgeLine
      path={edgePath}
      markerEnd={markerEnd}
      style={style}
      interactionWidth={interactionWidth}
    />
  );
};
