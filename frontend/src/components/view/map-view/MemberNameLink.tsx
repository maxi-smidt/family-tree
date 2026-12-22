// Renders a member's name as a clickable inline button that jumps to them in
// the tree view. Shared by every popup on the map, so they look and behave
// the same.
export function MemberNameLink({
  id,
  name,
  title,
  onShowMember,
}: {
  id: string;
  name: string;
  title: string;
  onShowMember: (memberId: string) => void;
}) {
  return (
    <button
      type="button"
      className="underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
      title={title}
      aria-label={title}
      onClick={() => onShowMember(id)}
    >
      {name}
    </button>
  );
}
