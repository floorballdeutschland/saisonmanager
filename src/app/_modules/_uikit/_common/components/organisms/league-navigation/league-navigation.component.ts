import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  ViewEncapsulation,
} from '@angular/core';
import { GameOperation, League, Season } from '@floorball/types';

@Component({
  selector: 'fb-league-navigation',
  templateUrl: './league-navigation.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class LeagueNavigationComponent {
  @Input()
  leagues!: League[];

  // Auf der Startseite (kein Spielbetrieb gewählt) zeigt das Seitenmenü statt
  // der Liga-Liste diese Spielbetriebe als Einstiegspunkte an.
  @Input()
  associations: GameOperation[] = [];

  // Nur auf der Startseite einblenden – steuert der Aufrufer bei.
  @Input()
  showAssociations = false;

  @Input()
  selectedAssociation!: GameOperation | null;

  @Input()
  seasons: Season[] = [];

  @Input()
  selectedSeasonId: number | null = null;

  /** Gewählte Liga; ihre Gruppe steht in der Liste offen (fe#724). */
  @Input()
  selectedLeagueId: number | null = null;

  @Output()
  seasonChange = new EventEmitter<number>();

  onSeasonChange(event: Event) {
    const id = parseInt((event.target as HTMLSelectElement).value, 10);
    this.seasonChange.emit(id);
  }
}
