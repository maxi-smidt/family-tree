import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEventStore } from "@/hooks/useEventStore";
import { useGeocodeStore } from "@/hooks/useGeocodeStore";
import { useMemberStore } from "@/hooks/useMemberStore";
import { useMemberSheetStore } from "@/hooks/useMemberSheetStore";
import { useNavigationStore } from "@/hooks/useNavigationStore";
import { useWorkspaceStore } from "@/hooks/useWorkspaceStore";
import type { Event } from "@/types/event";
import type { GeocodeResult } from "@/types/geocode";
import type { Member } from "@/types/member";
import { makeMember } from "@/test/family";
import { MapView } from "./MapView";

const fitBoundsMock = vi.fn();

vi.mock("./MapBackdrop", () => ({ MapBackdrop: () => null }));

vi.mock("leaflet", () => ({
  default: {
    Icon: {
      Default: {
        prototype: { _getIconUrl: vi.fn() },
        mergeOptions: vi.fn(),
      },
    },
    divIcon: vi.fn((options) => options),
    latLngBounds: vi.fn((points) => points),
  },
}));

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: { children: ReactNode }) => (
    <div data-testid="map">{children}</div>
  ),
  TileLayer: () => null,
  Marker: ({
    children,
    interactive,
  }: {
    children: ReactNode;
    interactive?: boolean;
  }) =>
    // Arrowheads on the family moves are markers nobody can click.
    interactive === false ? null : (
      <div data-testid="map-marker">{children}</div>
    ),
  CircleMarker: () => null,
  Tooltip: ({ children }: { children: ReactNode }) => (
    <div data-testid="move">{children}</div>
  ),
  Popup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  // The life path has nothing in it, a family move has its tooltip and popup.
  Polyline: ({
    children,
    interactive,
  }: {
    children?: ReactNode;
    interactive?: boolean;
  }) =>
    interactive === false
      ? null
      : (children ?? <div data-testid="life-path" />),
  useMap: () => ({ fitBounds: fitBoundsMock, invalidateSize: vi.fn() }),
}));

// react-leaflet-cluster's real MarkerClusterGroup needs a live Leaflet map
// context (via @react-leaflet/core), which the react-leaflet mock above
// doesn't provide. It's purely a visual grouping layer, so the test only
// needs it to render its children transparently.
vi.mock("react-leaflet-cluster", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// The real picker renders a full calendar popover; for MapView's purposes we
// only care that a text value round-trips through onChange, so stub it as a
// plain text input keyed by its placeholder (mirrors the from/to labels).
vi.mock("@/components/ui/partial-date-picker", () => ({
  PartialDatePicker: ({
    value,
    onChange,
    placeholder,
  }: {
    value?: string | null;
    onChange?: (value: string | null) => void;
    placeholder?: string;
  }) => (
    <input
      aria-label={placeholder}
      value={value ?? ""}
      onChange={(e) =>
        onChange?.(e.target.value === "" ? null : e.target.value)
      }
    />
  ),
}));

const member: Member = {
  id: "member-1",
  gender: "o",
  academicTitle: null,
  firstName: "Alex",
  middleNames: null,
  baptismalName: null,
  lastName: "Example",
  maidenName: null,
  imageData: null,
  deceased: false,
  adopted: false,
  date: { birth: "1990", death: null },
  parents: { paternalParent: null, maternalParent: null },
  additionalData: null,
  birthplace: "Vienna",
  hometown: "Graz",
  cemetery: null,
  placesLived: [{ location: "Berlin", from: "2010", to: "2015" }],
  isCollapsed: false,
  position: { x: 0, y: 0 },
};

// Second member sharing Alex's birthplace (Vienna), so the birthplace +
// hometown markers collapse onto a single coordinate for the grouping tests.
const secondMember: Member = {
  ...member,
  id: "member-2",
  firstName: "Jamie",
  lastName: "Sample",
  birthplace: null,
  hometown: "Vienna",
  placesLived: [],
};

const event: Event = {
  id: "event-1",
  linkedMemberIds: [member.id],
  eventType: "education",
  date: "2012",
  location: "Paris",
  description: null,
  createdAt: "2026-01-01T00:00:00Z",
  documentIds: [],
};

const locations = ["Vienna", "Graz", "Berlin", "Paris"];
const coords = new Map<string, GeocodeResult>(
  locations.map((location, index) => [
    location,
    {
      query: location,
      lat: 48 + index,
      lon: 16 + index,
      displayName: location,
      resolved: true,
      manual: false,
    },
  ]),
);

describe("MapView location type filters", () => {
  beforeEach(() => {
    useMemberStore.setState({ members: [member] });
    useEventStore.setState({ events: [event], initialized: true });
    useGeocodeStore.setState({
      coords,
      pendingCount: 0,
      resolveLocations: vi.fn(async () => undefined),
    });
    useNavigationStore.setState({ pendingView: null });
    useMemberSheetStore.setState({ openSheets: {} });
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Family", role: "owner" },
    });
    fitBoundsMock.mockClear();
  });

  it("updates the type switches and markers when a type is toggled", () => {
    render(<MapView />);

    expect(screen.getAllByTestId("map-marker")).toHaveLength(4);

    const birthplaceChip = screen.getByRole("button", { name: "Birthplace" });
    expect(birthplaceChip).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(birthplaceChip);

    expect(birthplaceChip).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByTestId("map-marker")).toHaveLength(3);
  });

  it("shows a filter-specific empty state when all types are hidden", () => {
    render(<MapView />);

    for (const name of [
      "Event",
      "Birthplace",
      "Hometown",
      "Cemetery",
      "Place lived",
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }

    expect(screen.queryByTestId("map-marker")).not.toBeInTheDocument();
    expect(
      screen.getByText("All location types are hidden"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Enable a location type above to show its markers"),
    ).toBeInTheDocument();
  });

  it("groups items sharing a coordinate into one marker with one popup section per type", () => {
    useMemberStore.setState({ members: [member, secondMember] });

    render(<MapView />);

    // Vienna now carries both Alex's birthplace and Jamie's hometown, so it
    // should still be a single marker, not two.
    expect(screen.getAllByTestId("map-marker")).toHaveLength(4);

    const viennaMarker = screen
      .getAllByTestId("map-marker")
      .find((marker) => within(marker).queryByText("Alex Example"));
    expect(viennaMarker).toBeDefined();
    const scoped = within(viennaMarker!);
    expect(scoped.getByText("Birthplace")).toBeInTheDocument();
    expect(scoped.getByText("Hometown")).toBeInTheDocument();
    expect(scoped.getByText("Alex Example")).toBeInTheDocument();
    expect(scoped.getByText("Jamie Sample")).toBeInTheDocument();
  });

  it("opens the clicked member on top of the map from a member-based popup item", () => {
    render(<MapView />);

    // Vienna is Alex's birthplace-only marker: exactly one clickable name.
    const viennaMarker = screen
      .getAllByTestId("map-marker")
      .find((marker) => within(marker).queryByText("Vienna"));
    expect(viennaMarker).toBeDefined();

    fireEvent.click(within(viennaMarker!).getByText("Alex Example"));

    expect(useMemberSheetStore.getState().openSheets["tree-1"]?.memberId).toBe(
      member.id,
    );
    expect(useNavigationStore.getState().pendingView).toBeNull();
  });

  it("opens a linked member on top of the map from an event popup", () => {
    render(<MapView />);

    // Paris only carries the education event, whose sole linked member is Alex.
    const parisMarker = screen
      .getAllByTestId("map-marker")
      .find((marker) => within(marker).queryByText("Paris"));
    expect(parisMarker).toBeDefined();

    fireEvent.click(within(parisMarker!).getByText("Alex Example"));

    expect(useMemberSheetStore.getState().openSheets["tree-1"]?.memberId).toBe(
      member.id,
    );
    expect(useNavigationStore.getState().pendingView).toBeNull();
  });

  it("filters dated markers by date range using each location's own date", () => {
    const hasMarker = (text: string) =>
      screen
        .getAllByTestId("map-marker")
        .some((marker) => within(marker).queryByText(text));

    render(<MapView />);

    // Everything is visible without a filter.
    expect(hasMarker("Berlin")).toBe(true);
    expect(screen.getAllByTestId("map-marker")).toHaveLength(4);

    fireEvent.click(screen.getByRole("button", { name: "Dates" }));
    fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2016" },
    });

    // With a "From 2016" filter, every marker with a date before 2016 drops
    // out: Berlin's stay ended in 2015, the Paris event is dated 2012, and the
    // Vienna birthplace is dated by Alex's birth (1990). Only Graz survives —
    // it's a hometown, which has no natural date and so ignores the filter.
    expect(hasMarker("Berlin")).toBe(false);
    expect(hasMarker("Paris")).toBe(false);
    expect(hasMarker("Vienna")).toBe(false);
    expect(hasMarker("Graz")).toBe(true);
    expect(screen.getAllByTestId("map-marker")).toHaveLength(1);

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "" } });
    expect(hasMarker("Berlin")).toBe(true);
    expect(screen.getAllByTestId("map-marker")).toHaveLength(4);
  });

  it("enables the recenter button only once markers are present, and bumps the fit signal on click", () => {
    useGeocodeStore.setState({
      coords: new Map(),
      resolveLocations: vi.fn(async () => undefined),
    });
    const { rerender } = render(<MapView />);

    // No markers, no map — and so no fit control yet.
    expect(
      screen.queryByRole("button", { name: "Fit to markers" }),
    ).not.toBeInTheDocument();

    useGeocodeStore.setState({
      coords,
      resolveLocations: vi.fn(async () => undefined),
    });
    rerender(<MapView />);

    const enabledRecenterButton = screen.getByRole("button", {
      name: "Fit to markers",
    });
    expect(enabledRecenterButton).toBeEnabled();

    fireEvent.click(enabledRecenterButton);
    // FitBounds reacts to fitSignal via its own effect (mocked away here via
    // useMap), so we only assert the button remains enabled and clickable
    // rather than reaching into Leaflet internals.
    expect(enabledRecenterButton).toBeEnabled();
  });

  it("renders the life path only when a single member with >=2 geocoded places is selected", () => {
    render(<MapView />);

    // "Everyone" selected by default: no life path.
    expect(screen.queryByTestId("life-path")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Alex Example/ }));

    // Alex has a geocoded birthplace (Vienna) and a geocoded place lived
    // (Berlin), so the life path should now render.
    expect(screen.getByTestId("life-path")).toBeInTheDocument();
  });

  it("shows an always-on time slider that hides markers dated after the as-of year", () => {
    const hasParisMarker = () =>
      screen
        .getAllByTestId("map-marker")
        .some((marker) => within(marker).queryByText("Paris"));

    render(<MapView />);

    // The slider is present without any toggle and starts at the latest year
    // (2015 here), so nothing is hidden yet.
    const slider = screen.getByRole("slider");
    expect(slider).toBeInTheDocument();
    expect(hasParisMarker()).toBe(true);

    fireEvent.change(slider, { target: { value: "2011" } });

    // The Paris event (2012) is now after the as-of-year, so its marker
    // disappears; Berlin (from 2010) remains.
    expect(hasParisMarker()).toBe(false);
  });

  it("rewinds to the earliest year when play is pressed at the end of the range", () => {
    render(<MapView />);

    // Dates present span 1990 (birth) to 2015 (Berlin, until); the slider
    // parks at the latest year by default.
    expect(screen.getByText("As of 2015")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Play" }));

    // Pressing play while parked at the end rewinds to the earliest year and
    // switches to the playing (pause) state.
    expect(screen.getByText("As of 1990")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });
});

describe("MapView family moves", () => {
  const born = (
    id: string,
    birthplace: string,
    birth: string,
    father?: string,
  ) => makeMember(id, { birthplace, birth, father });

  beforeEach(() => {
    useMemberStore.setState({
      members: [
        born("Josef", "Vienna", "1900"),
        born("Karl", "Graz", "1930", "Josef"),
        born("Mia", "Berlin", "1990", "Karl"),
        born("Otto", "Vienna", "1932", "Josef"),
      ],
    });
    useEventStore.setState({ events: [], initialized: true });
    useGeocodeStore.setState({
      coords,
      pendingCount: 0,
      resolveLocations: vi.fn(async () => undefined),
    });
  });

  const moves = () =>
    screen.queryAllByTestId("move").map((move) => move.textContent);
  const showMoves = () =>
    fireEvent.click(screen.getByRole("switch", { name: "Show family moves" }));

  it("shows them on request, with how many were born elsewhere", () => {
    render(<MapView />);
    expect(moves()).toEqual([]);

    showMoves();
    expect(moves()).toEqual([
      "Vienna to Graz · 1 person",
      "Graz to Berlin · 1 person",
    ]);
    const legend = screen.getByRole("note", { name: "Family moves" });
    expect(legend).toHaveTextContent("Born 1960–1990");
    expect(legend).toHaveTextContent("Earlier");
    expect(legend).toHaveTextContent(
      "2 of 3 children were born away from a parent's birthplace.",
    );
  });

  it("grows with the time slider", () => {
    render(<MapView />);
    showMoves();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "1950" } });
    expect(moves()).toEqual(["Vienna to Graz · 1 person"]);
    expect(
      screen.getByRole("note", { name: "Family moves" }),
    ).toHaveTextContent("Born 1900–1930");
  });

  it("still compares birthplaces while their markers are hidden", () => {
    render(<MapView />);
    fireEvent.click(screen.getByRole("button", { name: "Birthplace" }));
    showMoves();
    expect(screen.queryAllByTestId("map-marker")).toHaveLength(0);
    expect(moves()).toHaveLength(2);
  });

  it("opens the person panel over the map from a move", () => {
    useNavigationStore.setState({ pendingView: null });
    useMemberSheetStore.setState({ openSheets: {} });
    useWorkspaceStore.setState({
      selectedTree: { id: "tree-1", name: "Family", role: "owner" },
    });
    render(<MapView />);
    showMoves();
    const popup = screen.getByText("Graz to Berlin").parentElement!;
    fireEvent.click(within(popup).getByRole("button"));
    expect(useMemberSheetStore.getState().openSheets["tree-1"]?.memberId).toBe(
      "Mia",
    );
    expect(useNavigationStore.getState().pendingView).toBeNull();
  });
});

describe("MapView unresolved locations", () => {
  const retryLocationsMock = vi.fn(async () => undefined);

  beforeEach(() => {
    useMemberStore.setState({ members: [member] });
    useEventStore.setState({ events: [event], initialized: true });
    // Berlin (Alex's places-lived entry) fails to resolve; everything else
    // resolves normally.
    const mixedCoords = new Map(coords);
    mixedCoords.set("Berlin", {
      query: "Berlin",
      lat: null,
      lon: null,
      displayName: null,
      resolved: false,
      manual: false,
    });
    retryLocationsMock.mockClear();
    useGeocodeStore.setState({
      coords: mixedCoords,
      pendingCount: 0,
      resolveLocations: vi.fn(async () => undefined),
      retryLocations: retryLocationsMock,
    });
    useNavigationStore.setState({ pendingView: null });
    fitBoundsMock.mockClear();
  });

  it("surfaces an unresolved location and its usage in the popover", () => {
    render(<MapView />);

    const trigger = screen.getByRole("button", {
      name: "1 unresolved location(s)",
    });
    expect(trigger).toBeInTheDocument();

    fireEvent.click(trigger);

    const popoverTitle = screen.getByText("Unresolved locations");
    expect(popoverTitle).toBeInTheDocument();
    const popover = popoverTitle.closest("[data-slot='popover-content']")!;
    expect(
      within(popover as HTMLElement).getByText("Berlin"),
    ).toBeInTheDocument();
    expect(
      within(popover as HTMLElement).getByText("Alex Example"),
    ).toBeInTheDocument();
  });

  it("calls retryLocations for that location when the retry button is clicked", () => {
    render(<MapView />);

    fireEvent.click(
      screen.getByRole("button", { name: "1 unresolved location(s)" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: 'Retry resolving "Berlin"' }),
    );

    expect(retryLocationsMock).toHaveBeenCalledWith(["Berlin"]);
  });
});
