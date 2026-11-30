/**
 * Die Spiele, für die Livestreams eingerichtet werden.
 *
 * Was hier steht, kommt aus `GET admin/streaming/games`. Der Abruf setzt auf
 * `Game#meta_hash` auf -- deshalb tragen die Wappenfelder dieselben Namen wie
 * beim Thumbnail-Stapel und lassen sich ohne Umbau weiterreichen.
 */
export interface StreamingGameDay {
  id: number;
  number: number;
  /** `YYYY-MM-DD`. */
  date: string;
  league_id: number;
  hosting_club: string | null;
  hosting_club_id: number | null;
  /**
   * Hat der Ausrichter die Zusage, dass wir während seiner Übertragung nicht
   * öffentlich senden? Steht am Spieltag und nicht am Spiel, weil sie am
   * Ausrichter hängt -- gesendet wird aus der Halle.
   */
  hosting_club_unlisted: boolean;
  arena: { name: string | null; city: string | null } | null;
}

/** Ein Verein in der Pflegeliste der Zusagen. */
export interface StreamingHost {
  id: number;
  name: string;
  short_name: string | null;
  stream_default_unlisted: boolean;
}

export interface StreamingLeague {
  id: number;
  name: string;
  short_name: string | null;
  /** Name der YouTube-Playlist, leer = keine. */
  stream_playlist: string | null;
}

/**
 * Eine bereits angelegte Übertragung.
 *
 * Ihr Vorhandensein ist der Schutz gegen ein zweites Anlegen -- und der muss
 * hier sitzen, in der Liste: Wenn der Server gefragt wird, ist das
 * YouTube-Kontingent schon ausgegeben.
 */
export interface StreamingBroadcast {
  broadcast_id: string;
  watch_url: string;
  created_at: string;
  ended_at: string | null;
  ended_reason: string | null;
  /** Wird nach Ablauf der Frist automatisch öffentlich geschaltet. */
  promote_to_public: boolean;
  /** Zeitpunkt der automatischen Freischaltung, oder null. */
  promoted_at: string | null;
}

/**
 * Was der Server nach einer gemeldeten Übertragung zurückgibt.
 *
 * `link_written` beantwortet die Frage, die sonst niemand beantworten kann:
 * warum im öffentlichen Spielplan (k)ein Link steht.
 */
export interface StreamingBroadcastResult extends StreamingGame {
  link_written?: boolean;
  link_skipped_reason?: string | null;
}

export interface StreamingGame {
  id: number;
  game_number: string | null;
  start_time: string;
  /** Anwurf als ISO-Zeitpunkt in Europe/Berlin, oder null ohne gepflegte Zeit. */
  start_at: string | null;
  home_team_name: string;
  guest_team_name: string;
  home_team_logo?: string | null;
  home_team_small_logo?: string | null;
  guest_team_logo?: string | null;
  guest_team_small_logo?: string | null;
  /** Öffentliche Spielseite; vom Server gebaut (Game#url), nicht hier. */
  public_url: string | null;
  live_stream_link: string | null;
  vod_link: string | null;
  /** Streamschlüssel des AUSRICHTERS, nicht der Heimmannschaft. */
  stream_key: string | null;
  streamable: boolean;
  /**
   * Seit api#877 je Spiel: Im Pokal spielt ein Ausrichter nacheinander mit
   * verschiedenen Mannschaften. Die Mannschaft, deren Schlüssel genutzt wird.
   */
  stream_key_team?: StreamingKeyTeam | null;
  /** liga | team | verein | auswahl, oder null ohne Schlüssel. */
  stream_key_source?: 'liga' | 'team' | 'verein' | 'auswahl' | null;
  /** Mehrere Schlüssel im Verein: Erst eine Auswahl macht das Spiel anlegbar. */
  stream_key_choice_required?: boolean;
  /** Klartext, warum es keinen Schlüssel gibt (z. B. Ausrichter ohne Schlüssel). */
  stream_key_missing_reason?: string | null;
  /** Die Auswahl, nur bei mehr als einem Kandidaten. */
  stream_key_options?: StreamingKeyOption[];
  /** Spiele derselben Liste, die sich mit diesem den Schlüssel zeitlich teilen. */
  stream_key_conflicts?: number[];
  /**
   * Sichtbarkeit, mit der dieses Spiel angelegt wird, wenn niemand etwas
   * anderes einstellt. Je Spiel, weil ein Wochenende beide Fälle enthält.
   */
  privacy_default: 'public' | 'unlisted';
  game_day: StreamingGameDay | null;
  league: StreamingLeague | null;
  broadcast: StreamingBroadcast | null;
}

/** Eine Mannschaft, deren Streamschlüssel ein Spiel nutzt (api#877). */
export interface StreamingKeyTeam {
  team_id: number;
  team_name: string;
  league_name: string | null;
  /** Die letzten vier Zeichen, nie der ganze Schlüssel. */
  stream_key_hint: string | null;
}

export interface StreamingKeyOption extends StreamingKeyTeam {
  selected: boolean;
  /** Spiele, mit denen sich der Schlüssel bei dieser Wahl überschnitte. */
  conflicts: number[];
}

/** Zuschnitt der Liste: ein Zeitraum oder ein Spieltag einer Liga. */
export type StreamingFilter =
  | { from: string; to: string }
  | { leagueId: number; gameDayNumber: number };

export interface StreamingBroadcastInput {
  broadcast_id: string;
  privacy_status: string;
  title?: string;
  stream_id?: string;
  /**
   * Ist die Übertragung an ihren Stream gebunden?
   *
   * Erst dann gibt der Server den Link für den öffentlichen Spielplan frei --
   * eine ungebundene Übertragung empfängt kein Signal, ihr Link wäre dort tot,
   * und der Wächter überspringt sie, beendet sie also auch nie.
   */
  bound?: boolean;
  /** Mannschaft des gebundenen Schlüssels (api#877), null bei Ligaspielen. */
  stream_key_team_id?: number | null;
}

/**
 * Titel- und Beschreibungsvorlage samt der jeweiligen Vorgabe.
 *
 * Die Vorgaben kommen mit, damit die Maske ein „zurücksetzen" anbieten kann,
 * ohne den Text ein zweites Mal zu kennen.
 */
export interface StreamingTemplates {
  title: string;
  description: string;
  default_title: string;
  default_description: string;
}

/**
 * Eine Mannschaft in der Pflegeliste der Streamschlüssel.
 *
 * Der Schlüssel selbst steht bewusst NICHT darin: Wer ihn hat, sendet auf den
 * Verbandskanal, und die Liste ist zum Pflegen da und nicht zum Nachschlagen.
 * `stream_key_hint` trägt die letzten vier Zeichen -- genug, um zu erkennen, ob
 * der eingetragene derselbe ist, und zu wenig, um damit zu senden.
 */
export interface StreamingTeam {
  id: number;
  name: string;
  club_name: string | null;
  league_id: number;
  league_name: string | null;
  has_stream_key: boolean;
  stream_key_hint: string | null;
}

/**
 * Woran der Livestream-Wächter hängt.
 *
 * `source` unterscheidet den über die Oberfläche verbundenen Zugang ('db') von
 * den Umgebungsvariablen am Container ('env') -- davon hängt ab, ob ein
 * Neuverbinden überhaupt etwas ändert. `may_connect` beantwortet die Rolle:
 * Verbinden darf nur ein Admin, und das steht nicht in den Berechtigungen, die
 * im Browser liegen.
 */
export interface StreamingYoutubeStatus {
  connected: boolean;
  source: 'db' | 'env' | null;
  /** Liegt überhaupt ein über die Oberfläche verbundener Zugang vor? */
  stored_present: boolean;
  /**
   * Wird dieser gespeicherte Zugang auch benutzt?
   *
   * Nach einem Wechsel der Client-Kennung oder des Schlüssels fällt der Server
   * still auf die Umgebung zurück. Ohne diese Angabe stünde auf der Seite
   * weiter Kanal und Zeitpunkt eines Zugangs, den niemand mehr benutzt.
   */
  stored_active: boolean;
  channel_id: string | null;
  channel_title: string | null;
  connected_at: string | null;
  connected_by: string | null;
  can_connect: boolean;
  may_connect: boolean;
  missing_settings: string[];
  client_id: string | null;
}
