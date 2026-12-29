import { EdgeProps, getSmoothStepPath } from "@xyflow/react";
import { EdgeLine } from "@/components/view/tree-view/edge/EdgeLine";

/** React Flow's "smoothstep" edge, drawn through {@link EdgeLine}. */
export const SmoothStepRelationEdge = ({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
  interactionWidth,
  borderRadius,
}: EdgeProps & { borderRadius?: number }) => {
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius,
  });
  return (
    <EdgeLine
      path={path}
      style={style}
      markerEnd={markerEnd}
      interactionWidth={interactionWidth}
    />
  );
};

/** React Flow's "step" edge: the same route with square corners. */
export const StepRelationEdge = (props: EdgeProps) => (
  <SmoothStepRelationEdge {...props} borderRadius={0} />
);
