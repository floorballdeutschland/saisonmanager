import { League } from 'src/app/_models/league.interface';
import {
  LeagueNavItem,
  buildLeagueNavigation,
  groupIdOfLeague,
  shortLabelInGroup,
} from './league-navigation-tree';

function league(id: number, name: string, extra: Partial<League> = {}): League {
  return { id, name, league_ids_preround: [], ...extra } as League;
}

/**
 * Kompakte Sicht: Gruppenname bzw. '-' und die Ligen als "Tiefe:Anzeige",
 * „Hauptrunde“ als HR.
 */
function shape(items: LeagueNavItem[]): [string, string[]][] {
  return items.map((item) => [
    item.kind === 'group' ? item.name : '-',
    item.entries.map((e) => `${e.depth}:${e.mainRound ? 'HR' : e.label}`),
  ]);
}

describe('buildLeagueNavigation (fe#724)', () => {
  it('ohne Gruppen und Verweise bleibt die Liste flach und in API-Reihenfolge', () => {
    const items = buildLeagueNavigation([
      league(1, 'A'),
      league(2, 'B'),
      league(3, 'C'),
    ]);
    expect(shape(items)).toEqual([
      ['-', ['0:A']],
      ['-', ['0:B']],
      ['-', ['0:C']],
    ]);
  });

  it('rückt Folgeligen ohne Gruppe unter ihre Hauptrunde ein', () => {
    const items = buildLeagueNavigation([
      league(1, 'Liga'),
      league(2, 'Pokal'),
      league(3, 'Playoffs', { league_ids_preround: [1] }),
    ]);
    expect(shape(items)).toEqual([
      ['-', ['0:Liga', '1:Playoffs']],
      ['-', ['0:Pokal']],
    ]);
  });

  it('wertet den Altverweis league_id_preround aus, wenn die Liste leer ist', () => {
    const items = buildLeagueNavigation([
      league(1, 'Liga'),
      league(2, 'Playoffs', { league_ids_preround: [], league_id_preround: 1 }),
    ]);
    expect(shape(items)).toEqual([['-', ['0:Liga', '1:Playoffs']]]);
  });

  it('gruppiert nach league_group_id; die Gruppe steht bei ihrer ersten Liga', () => {
    const g1 = { league_group_id: 10, league_group_name: '1. FBL Herren' };
    const g2 = { league_group_id: 20, league_group_name: '2. FBL Herren' };
    const staffel = (label: string) => ({ ...g2, group_label: label });
    const dm = { league_group_id: 30, league_group_name: 'DM' };
    const items = buildLeagueNavigation([
      league(1, '1. FBL Herren', g1),
      league(2, '1. FBL Damen'),
      league(3, '2. FBL Herren Nord/West', staffel('Staffel Nord/West')),
      league(4, '2. FBL Herren Süd/Ost', g2),
      league(5, 'FD-Pokal'),
      league(6, 'DM U17', dm),
      league(7, 'DM U15', dm),
      league(8, '1. FBL Herren Playoffs', {
        ...g1,
        league_ids_preround: [1],
      }),
      league(9, '2. FBL Herren Playoffs', {
        ...g2,
        league_ids_preround: [3, 4],
      }),
    ]);
    expect(shape(items)).toEqual([
      ['1. FBL Herren', ['0:HR', '1:Playoffs']],
      ['-', ['0:1. FBL Damen']],
      ['2. FBL Herren', ['0:Staffel Nord/West', '0:Süd/Ost', '1:Playoffs']],
      ['-', ['0:FD-Pokal']],
      ['DM', ['0:U17', '0:U15']],
    ]);
  });

  it('zeigt eine Gruppe mit nur einer Liga ohne Kopf', () => {
    const items = buildLeagueNavigation([
      league(1, '1. FBL Damen', {
        league_group_id: 5,
        league_group_name: '1. FBL Damen',
      }),
    ]);
    // Ohne Kopf auch ohne Kürzung: hier stünde sonst nur „Hauptrunde“.
    expect(shape(items)).toEqual([['-', ['0:1. FBL Damen']]]);
    expect(items[0].kind).toBe('leagues');
  });

  it('rückt nicht ein, wenn die Hauptrunde in einem anderen Abschnitt steht', () => {
    const items = buildLeagueNavigation([
      league(1, 'Hauptrunde', { league_group_id: 1, league_group_name: 'G' }),
      league(2, 'Zweite', { league_group_id: 1, league_group_name: 'G' }),
      league(3, 'Endrunde', { league_ids_preround: [1] }),
    ]);
    expect(shape(items)).toEqual([
      ['G', ['0:Hauptrunde', '0:Zweite']],
      ['-', ['0:Endrunde']],
    ]);
  });

  it('begrenzt die Einrücktiefe und verschluckt zirkuläre Verweise nicht', () => {
    const items = buildLeagueNavigation([
      league(1, 'A'),
      league(2, 'B', { league_ids_preround: [1] }),
      league(3, 'C', { league_ids_preround: [2] }),
      league(4, 'D', { league_ids_preround: [3] }),
      league(5, 'X', { league_ids_preround: [6] }),
      league(6, 'Y', { league_ids_preround: [5] }),
    ]);
    expect(shape(items)).toEqual([
      ['-', ['0:A', '1:B', '2:C', '2:D']],
      ['-', ['0:X', '1:Y']],
    ]);
  });

  it('groupIdOfLeague findet die Gruppe der gewählten Liga', () => {
    const g = { league_group_id: 7, league_group_name: 'G' };
    const items = buildLeagueNavigation([
      league(1, 'A', g),
      league(2, 'B', g),
      league(3, 'C'),
    ]);
    expect(groupIdOfLeague(items, 2)).toBe(7);
    expect(groupIdOfLeague(items, 3)).toBeNull();
    expect(groupIdOfLeague(items, null)).toBeNull();
  });
});

describe('shortLabelInGroup (fe#724)', () => {
  const l = (name: string, group_label: string | null = null) => ({
    name,
    group_label,
  });

  it('nimmt die gepflegte Bezeichnung vor allem anderen', () => {
    expect(
      shortLabelInGroup(
        l('2. FBL Herren Nord/West', ' Staffel Nord/West '),
        '2. FBL Herren'
      )
    ).toEqual({ label: 'Staffel Nord/West', mainRound: false });
  });

  it('heißt die Liga wie die Gruppe, ist sie die Hauptrunde', () => {
    expect(shortLabelInGroup(l('1. FBL Herren'), '1. fbl herren')).toEqual({
      label: '',
      mainRound: true,
    });
  });

  it('kürzt den Gruppennamen nur an einer Wortgrenze', () => {
    expect(
      shortLabelInGroup(l('1. FBL Herren - Playoffs'), '1. FBL Herren')
    ).toEqual({ label: 'Playoffs', mainRound: false });
    expect(shortLabelInGroup(l('1. FBL Herrenpokal'), '1. FBL Herren')).toEqual(
      { label: '1. FBL Herrenpokal', mainRound: false }
    );
  });

  it('lässt fremde Namen und fehlende Gruppen unverändert', () => {
    expect(shortLabelInGroup(l('U17 Damen Trophy'), 'Trophys')).toEqual({
      label: 'U17 Damen Trophy',
      mainRound: false,
    });
    expect(shortLabelInGroup(l('Liga'), null)).toEqual({
      label: 'Liga',
      mainRound: false,
    });
  });
});
