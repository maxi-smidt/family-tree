import { BaseEdge, EdgeProps } from "@xyflow/react";
import { isDashed, splitEdgePath } from "@/utils/edgePath";

type EdgeLineProps = Pick<
  EdgeProps,
  "style" | "markerEnd" | "interactionWidth"
> & { path: string };

/**
 * The line of a canvas edge.
 *
 * The browser works out every dash of a dashed line, also far outside the
 * screen, and in a wide tree a line can be 100,000 pixels long. It only skips
 * what is off screen for a plain straight line, so a dashed line with bends is
 * drawn as one element per straight part.
 */
export const EdgeLine = ({
  path,
  style,
  markerEnd,
  interactionWidth = 20,
}: EdgeLineProps) => {
  const parts = isDashed(style?.strokeDasharray) ? splitEdgePath(path) : [path];
  if (parts.length === 1) {
    return (
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        style={style}
        interactionWidth={interactionWidth}
      />
    );
  }

  return (
    <>
      {parts.map((part, index) => (
        <path
          key={index}
          d={part}
          fill="none"
          className="react-flow__edge-path"
          style={style}
          markerEnd={index === parts.length - 1 ? markerEnd : undefined}
        />
      ))}
      {interactionWidth > 0 && (
        <path
          d={path}
          fill="none"
          strokeOpacity={0}
          strokeWidth={interactionWidth}
          className="react-flow__edge-interaction"
        />
      )}
    </>
  );
};
