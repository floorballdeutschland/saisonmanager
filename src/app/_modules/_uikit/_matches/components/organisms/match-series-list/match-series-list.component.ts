import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnChanges,
  ViewEncapsulation,
} from '@angular/core';
import { GameScheduleEntry } from '@floorball/types';
import {
  groupBySeries,
  ScheduleBlock,
} from 'src/app/_helpers/_utils/game-series';

/**
 * Begegnungen eines Reiters, Playoff-Serien als Block (fe#219): Überschrift
 * mit Teams und Serienstand, darunter die Spiele der Serie. Spiele ohne Serie
 * folgen gesammelt darunter, nach Serien mit einer Überschrift „Weitere
 * Spiele“; ohne Serien stehen sie wie in `fb-match-encounter-list`.
 */
@Component({
  selector: 'fb-match-series-list',
  templateUrl: './match-series-list.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class MatchSeriesListComponent implements OnChanges {
  @Input()
  matches: GameScheduleEntry[] = [];

  @Input()
  baseRoute: string[] = ['../'];

  blocks: ScheduleBlock[] = [];

  ngOnChanges(): void {
    this.blocks = groupBySeries(this.matches ?? []);
  }
}
