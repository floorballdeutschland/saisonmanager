import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { SessionService } from '@floorball/core';
import { FinalStanding, FinalStandingPlace } from '@floorball/types';
import { Subject, takeUntil } from 'rxjs';

/**
 * Endplatzierung eines Turniers (fe#714, api#998). Bewusst eine Rangliste ohne
 * Punkte- und Torspalten, damit sie nicht mit der Tabelle der Vorrunde bzw.
 * Gruppenphase verwechselt wird. Je Platz steht, was ihn entschieden hat.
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

  sourceText(place: FinalStandingPlace): string {
    const source = place.source;
    if (!source) return '';
    if (source.kind === 'group') {
      const groups = new Set(
        (this.standing?.places ?? [])
          .map((p) => (p.source?.kind === 'group' ? p.source.group_name : null))
          .filter((g) => !!g)
      );
      // Bei nur einer Gruppe ist es die Vorrunde, sonst die genannte Gruppe.
      const where = groups.size > 1 ? source.group_name : 'Vorrunde';
      return `${where}, Platz ${source.position}`;
    }
    if (place.provisional) return `${source.title} – noch nicht entschieden`;
    return source.result_string
      ? `${source.title}, ${source.result_string}`
      : source.title;
  }
}
