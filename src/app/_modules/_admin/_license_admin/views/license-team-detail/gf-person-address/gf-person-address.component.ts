import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';

/**
 * Zustimmung der Person im Zweitlizenz- und Tauschantrag (api#1087): Die
 * Adresse der Person bzw. der Sorgeberechtigten ist Pflicht. Gibt es keine,
 * wählt der Verein ausdrücklich das Formular, das er nach dem Antrag druckt
 * und unterschrieben hochlädt.
 */
@Component({
  selector: 'fb-gf-person-address',
  templateUrl: './gf-person-address.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfPersonAddressComponent {
  /** Adresse hinterlegt; `null`, wenn das hier nicht bekannt ist (Tausch). */
  @Input() onFile: boolean | null | undefined = null;
  /** Eindeutiger Namenszusatz der Felder, wenn mehrere auf der Seite stehen. */
  @Input() fieldId = 'request';
  @Input() email = '';
  @Output() emailChange = new EventEmitter<string>();
  @Input() form = false;
  @Output() formChange = new EventEmitter<boolean>();
}
