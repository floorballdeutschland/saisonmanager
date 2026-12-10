import {
  ChangeDetectionStrategy,
  Component,
  Input,
  ViewEncapsulation,
} from '@angular/core';
import { Game } from '@floorball/types';
import {
  seriesGameLabel,
  seriesScoreForGame,
} from 'src/app/_helpers/_utils/game-series';

@Component({
  selector: 'fb-match-header',
  templateUrl: './match-header.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class MatchHeaderComponent {
  @Input()
  game!: Game;

  /** „Halbfinale 1 · Spiel 2 von 3“, nur bei Spielen einer Playoff-Serie. */
  get seriesLabel(): string | null {
    return this.game ? seriesGameLabel(this.game) : null;
  }

  /** Serienstand aus Sicht von Heim und Gast dieses Spiels. */
  get seriesScore(): string | null {
    return this.game ? seriesScoreForGame(this.game) : null;
  }
}
