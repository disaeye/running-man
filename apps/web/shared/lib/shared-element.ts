/**
 * Shared-element names for list → detail transitions.
 *
 * A View Transition pairs two elements by giving them the same
 * `view-transition-name`: the one on the page being left and the one on the
 * page being entered. Naming them is therefore a contract between two
 * components that never see each other, which is why the names are built here
 * rather than spelled out at each call site — a typo on one side silently
 * degrades to a cross-fade, with no error to find.
 *
 * The name must be unique per page: two elements sharing one name make the
 * browser skip the transition entirely. Keying by entity id keeps that true
 * even when a list renders the same kind of row many times.
 */
export type SharedElementKind = "activity-title" | "activity-distance";

/** The CSS property that pairs two elements across a View Transition. */
export function sharedElementStyle(kind: SharedElementKind, id: string): { viewTransitionName: string } {
  // `view-transition-name` must be a valid CSS ident: the id is a UUID, which
  // already is, but a prefix guarantees the name never starts with a digit.
  return { viewTransitionName: `vt-${kind}-${id}` };
}
