import { League } from 'src/app/_models/league.interface';

/** Eine Liga in der Navigation, mit Einrücktiefe unter ihrer Hauptrunde. */
export interface LeagueNavEntry {
  league: League;
  depth: number;
  /** Angezeigter Text; in einer Gruppe ohne den doppelten Gruppennamen. */
  label: string;
  /** Liga heißt wie ihre Gruppe: als „Hauptrunde“ anzeigen (übersetzt). */
  mainRound: boolean;
}

/**
 * Bezeichnung einer Liga unter ihrem Gruppenkopf (fe#724). Der Liganame bleibt
 * überall sonst vollständig; nur in der aufgeklappten Gruppe wäre er doppelt:
 *
 * - gepflegte Bezeichnung (`group_label`), wenn gesetzt,
 * - sonst der Name ohne den Gruppennamen davor („2. FBL Herren Nord/West“ in
 *   „2. FBL Herren“ → „Nord/West“),
 * - heißt die Liga genau wie die Gruppe: Hauptrunde,
 * - passt der Name nicht zur Gruppe: der volle Name.
 */
export function shortLabelInGroup(
  league: Pick<League, 'name' | 'group_label'>,
  groupName: string | null | undefined
): { label: string; mainRound: boolean } {
  const name = (league.name ?? '').trim();
  const custom = league.group_label?.trim();
  if (custom) return { label: custom, mainRound: false };

  const group = (groupName ?? '').trim();
  if (!group) return { label: name, mainRound: false };

  const lowerName = name.toLocaleLowerCase('de');
  const lowerGroup = group.toLocaleLowerCase('de');
  if (lowerName === lowerGroup) return { label: '', mainRound: true };

  // Nur an einer Wortgrenze kürzen: „1. FBL Herren“ steckt zwar in
  // „1. FBL Herrenpokal“, die Liga heißt deshalb aber nicht „pokal“.
  if (lowerName.startsWith(lowerGroup)) {
    const rest = name.slice(group.length);
    if (/^[\s\-–—:,/(]/.test(rest)) {
      const trimmed = rest.replace(/^[\s\-–—:,/]+/, '').trim();
      return trimmed
        ? { label: trimmed, mainRound: false }
        : { label: '', mainRound: true };
    }
  }
  return { label: name, mainRound: false };
}

/**
 * Ein Eintrag der obersten Ebene der Ligennavigation (fe#724):
 * - `leagues`: Ligen ohne Kopf, also eine ungruppierte Liga samt ihrer
 *   Folgeligen oder eine Gruppe mit nur einer Liga.
 * - `group`: eine Ligagruppe (api#1012) mit Kopf, aufklappbar.
 */
export type LeagueNavItem =
  | { kind: 'leagues'; entries: LeagueNavEntry[] }
  | { kind: 'group'; id: number; name: string; entries: LeagueNavEntry[] };

/** Tiefer wird nicht eingerückt, sonst bleibt in der Seitenleiste kein Platz. */
export const LEAGUE_NAV_MAX_DEPTH = 2;

/**
 * Baut aus der flachen Ligenliste (Reihenfolge der API = `order_key`) die
 * Navigation:
 *
 * - Ligen mit `league_group_id` stehen in ihrer Gruppe. Eine Gruppe steht dort,
 *   wo ihre erste Liga steht; eine eigene Reihenfolge haben Gruppen nicht.
 * - Innerhalb einer Gruppe, und ebenso unter den ungruppierten Ligen, stehen
 *   Folgeligen (Playoffs, Playdowns) eingerückt unter ihrer Hauptrunde
 *   (`league_ids_preround`). Verweist eine Liga auf mehrere Hauptrunden (z. B.
 *   zwei Staffeln), steht sie unter der letzten. Hauptrunden in einem anderen
 *   Abschnitt zählen nicht: Dann steht die Liga ohne Einrückung in ihrem.
 * - Ohne Gruppen bleibt die Liste flach wie bisher, nur Folgeligen rücken ein.
 */
export function buildLeagueNavigation(leagues: League[]): LeagueNavItem[] {
  const index = new Map<number, number>();
  leagues.forEach((league, i) => index.set(league.id, i));

  const ungrouped: League[] = [];
  const groups = new Map<number, { name: string; members: League[] }>();
  for (const league of leagues) {
    const groupId = league.league_group_id;
    if (groupId == null) {
      ungrouped.push(league);
      continue;
    }
    const group = groups.get(groupId);
    if (group) {
      group.members.push(league);
    } else {
      groups.set(groupId, {
        name: league.league_group_name || '',
        members: [league],
      });
    }
  }

  // Oberste Ebene mit ihrer Ankerposition (Index der ersten Liga) sammeln,
  // am Ende danach sortieren.
  const anchored: { anchor: number; item: LeagueNavItem }[] = [];

  // Ungruppiert: jede Hauptrunde mit ihren Folgeligen ein eigener Eintrag.
  let current: LeagueNavEntry[] | null = null;
  for (const entry of orderWithFollowers(ungrouped, index)) {
    if (entry.depth === 0 || !current) {
      current = [entry];
      anchored.push({
        anchor: index.get(entry.league.id) ?? 0,
        item: { kind: 'leagues', entries: current },
      });
    } else {
      current.push(entry);
    }
  }

  for (const [id, group] of groups) {
    const ordered = orderWithFollowers(group.members, index);
    const anchor = Math.min(
      ...group.members.map((league) => index.get(league.id) ?? 0)
    );
    // Eine Gruppe mit nur einer Liga braucht keinen Kopf: Er würde dieselbe
    // Bezeichnung zweimal zeigen und einen Klick mehr kosten.
    anchored.push({
      anchor,
      item:
        ordered.length === 1
          ? { kind: 'leagues', entries: ordered }
          : {
              kind: 'group',
              id,
              name: group.name,
              entries: ordered.map((entry) => ({
                ...entry,
                ...shortLabelInGroup(entry.league, group.name),
              })),
            },
    });
  }

  return anchored.sort((a, b) => a.anchor - b.anchor).map((a) => a.item);
}

/**
 * Ordnet die Ligen eines Abschnitts: jede Hauptrunde, direkt darunter ihre
 * Folgeligen (rekursiv), sonst in der Reihenfolge der API.
 */
function orderWithFollowers(
  members: League[],
  index: Map<number, number>
): LeagueNavEntry[] {
  const inSection = new Set(members.map((league) => league.id));
  const children = new Map<number, League[]>();
  const roots: League[] = [];

  for (const league of members) {
    const parentId = lastParentInSection(league, inSection, index);
    if (parentId == null) {
      roots.push(league);
    } else {
      const list = children.get(parentId) ?? [];
      list.push(league);
      children.set(parentId, list);
    }
  }

  const result: LeagueNavEntry[] = [];
  const visited = new Set<number>();
  const visit = (league: League, depth: number) => {
    if (visited.has(league.id)) return;
    visited.add(league.id);
    result.push({
      league,
      depth: Math.min(depth, LEAGUE_NAV_MAX_DEPTH),
      label: league.name,
      mainRound: false,
    });
    for (const child of children.get(league.id) ?? []) {
      visit(child, depth + 1);
    }
  };
  roots.forEach((league) => visit(league, 0));

  // Zirkuläre Verweise (A → B → A) haben keine Wurzel. Solche Ligen nicht
  // verschlucken, sondern flach anhängen.
  members
    .filter((league) => !visited.has(league.id))
    .forEach((league) => visit(league, 0));

  return result;
}

function lastParentInSection(
  league: League,
  inSection: Set<number>,
  index: Map<number, number>
): number | null {
  const ids = league.league_ids_preround?.length
    ? league.league_ids_preround
    : league.league_id_preround != null
      ? [league.league_id_preround]
      : [];

  let parent: number | null = null;
  for (const id of ids) {
    if (id === league.id || !inSection.has(id)) continue;
    if (parent == null || (index.get(id) ?? 0) > (index.get(parent) ?? 0)) {
      parent = id;
    }
  }
  return parent;
}

/** Id der Gruppe, in der die Liga steht (für das Aufklappen), sonst null. */
export function groupIdOfLeague(
  items: LeagueNavItem[],
  leagueId: number | null | undefined
): number | null {
  if (leagueId == null) return null;
  for (const item of items) {
    if (
      item.kind === 'group' &&
      item.entries.some((entry) => entry.league.id === leagueId)
    ) {
      return item.id;
    }
  }
  return null;
}
