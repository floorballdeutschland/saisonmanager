/**
 * Zustand des Overlay-Zugangs eines Spieltags (GameDayOverlayLink).
 *
 * Bewusst ohne Token: Der Klartext existiert einmalig in der Antwort auf das
 * Erzeugen, gespeichert ist serverseitig nur sein Digest. Jede spätere Auskunft
 * kann deshalb nur sagen, ob ein Zugang läuft, bis wann und von wem.
 */
export interface OverlayLinkState {
  active: boolean;
  /**
   * Beginn des Gültigkeitsfensters (7 Tage vor dem Spieltag). Fehlt bei
   * einer API vor dem Fenster und bei Altbestand, der ab Ausgabe gilt.
   */
  valid_from?: string | null;
  expires_at?: string | null;
  created_by?: string | null;
}

/**
 * Lesetoken eines Vereins für eigene Overlays (GameDayOverlayReadLink,
 * feedback#82). Liest dieselben Daten wie der Overlay-Zugang des Ausrichters,
 * aber ohne dessen Steuerzustand, und schreibt nichts.
 */
export interface OverlayReadLinkState extends OverlayLinkState {
  club?: string;
}

/** Antwort auf das Erzeugen: der Klartext existiert nur hier. */
export interface OverlayReadLinkCreated extends OverlayReadLinkState {
  token: string;
  overlay_url: string;
  games: {
    id: number;
    start_time?: string | null;
    home_team?: string | null;
    guest_team?: string | null;
    overlay_url: string;
    live_url: string;
  }[];
}
