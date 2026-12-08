import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { SessionService } from '@floorball/core';
import {
  FinalStanding,
  FinalStandingPlace,
  GameScheduleEntry,
} from '@floorball/types';
import { Subject, takeUntil } from 'rxjs';

/**
 * Endplatzierung eines Turniers (fe#714, api#998). Bewusst eine Rangliste ohne
 * Punkte- und Torspalten, damit sie nicht mit der Tabelle der Vorrunde bzw.
 * Gruppenphase verwechselt wird. Unter jedem Team steht, was den Platz
 * entschieden hat.
 */
@Component({
  selector: 'fb-tournament-final-standing',
  templateUrl: './tournament-final-standing.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class TournamentFinalStandingComponent implements OnInit, OnDestroy {
  private _destroy$ = new Subject<boolean>();

  @Input() standing?: FinalStanding | null;

  // Spielplan der Liga: Gegner und Ergebnis der entscheidenden Spiele.
  @Input() matches: GameScheduleEntry[] = [];

  // Hinweise zu Widersprüchen sind Arbeitshinweise für die Spielleitung, nichts
  // für die Öffentlichkeit: nur für angemeldete Admins und SBK.
  canSeeIssues = false;

  constructor(private _sessionService: SessionService) {}

  ngOnInit(): void {
    this._sessionService.currentUser$
      .pipe(takeUntil(this._destroy$))
      .subscribe((user) => {
        this.canSeeIssues = !!user?.permissions?.['menu_item_league_admin'];
      });
  }

  ngOnDestroy(): void {
    this._destroy$.next(true);
    this._destroy$.complete();
  }

  // Ein geteilter Platz steht nur in der ersten Zeile seines Bereichs, wie
  // in einer Tabelle mit Gleichstand.
  showLabel(index: number): boolean {
    const places = this.standing?.places ?? [];
    const place = places[index];
    const previous = places[index - 1];
    return (
      !previous ||
      previous.place_from !== place.place_from ||
      previous.place_to !== place.place_to
    );
  }

  /**
   * Zweite Zeile unter dem Team. Das Ergebnis steht aus Sicht des Teams
   * („8:7 gegen …“), damit der Sieger nicht neben einem scheinbar verlorenen
   * Heim-Gast-Ergebnis steht.
   */
  sourceText(place: FinalStandingPlace): string {
    const source = place.source;
    if (!source) return '';

    if (source.kind === 'group') {
      // Bei nur einer Gruppe ist es die Vorrunde, sonst die genannte Gruppe.
      const where = this._groupCount() > 1 ? source.group_name : 'Vorrunde';
      return `${where}, ${source.position}. Platz`;
    }

    const match = this.matches.find((m) => m.game_id === source.game_id);
    const view = match ? this._teamView(match, place.team_id) : null;
    if (!view) {
      // Ohne Spielplan-Eintrag bleibt es bei der Angabe der API.
      if (place.provisional) return `${source.title} · noch offen`;
      return source.result_string
        ? `${source.title} · ${source.result_string}`
        : source.title;
    }

    if (place.provisional || !view.score) {
      return `${source.title} gegen ${view.opponent} · noch offen`;
    }
    return `${source.title} · ${view.score} gegen ${view.opponent}`;
  }

  private _teamView(
    match: GameScheduleEntry,
    teamId: number | null
  ): { opponent: string; score: string | null } | null {
    const isHome = teamId != null && match.home_team_id === teamId;
    const isGuest = teamId != null && match.guest_team_id === teamId;
    if (!isHome && !isGuest) return null;

    const opponent = isHome ? match.guest_team_name : match.home_team_name;
    const result = match.ended ? match.result : null;
    if (!result || result.home_goals == null || result.guest_goals == null) {
      return { opponent, score: null };
    }

    const own = isHome ? result.home_goals : result.guest_goals;
    const other = isHome ? result.guest_goals : result.home_goals;
    const postfix = result.postfix?.short?.trim();
    return {
      opponent,
      score: `${own}:${other}${postfix ? ` ${postfix}` : ''}`,
    };
  }

  private _groupCount(): number {
    return new Set(
      (this.standing?.places ?? [])
        .map((p) => (p.source?.kind === 'group' ? p.source.group_name : null))
        .filter((g) => !!g)
    ).size;
  }
}
