import {
  ChangeDetectionStrategy,
  Component,
  Input,
  ViewEncapsulation,
} from '@angular/core';
import { GameScheduleEntry } from '@floorball/types';
import { seriesGameLabel } from 'src/app/_helpers/_utils/game-series';

@Component({
  selector: 'fb-match-encounter',
  templateUrl: './match-encounter.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class MatchEncounterComponent {
  @Input()
  match!: GameScheduleEntry;

  @Input()
  baseRoute: string[] = ['../'];

  @Input()
  withMatchDay = false;

  @Input()
  widthMatchTitle = false;

  @Input()
  currentIndex?: number;

  @Input()
  widthTreeView?: boolean;

  /** „Halbfinale 1 · Spiel 2 von 3“ für Spiele einer Playoff-Serie. */
  get seriesLabel(): string | null {
    return this.match ? seriesGameLabel(this.match) : null;
  }
}
