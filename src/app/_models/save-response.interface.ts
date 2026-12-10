/**
 * Antwort der API beim Speichern von Spiel und Spieltag. `warnings` sind
 * Hinweise, die das Speichern nicht verhindert haben, etwa ein Ausrichter, der
 * nicht mehr zu den Mannschaften passt (#921).
 */
export interface SaveResponseWithWarnings {
  success: boolean;
  warnings?: string[];
}
