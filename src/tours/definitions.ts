/**
 * Definizione dei tour dell'app.
 *
 * "welcome": tour di benvenuto in 8 passi, parte al primo accesso alla Home.
 * Primo e ultimo passo sono schermate intere (nessun bersaglio); i passi
 * intermedi evidenziano un elemento della Home: pulsanti dell'intestazione
 * nativa e scheda Amici (non misurabili: `fixedRect`, posizioni stimate in
 * TourOverlay), chip delle categorie e prima card lista (misurate dai
 * componenti con useTourTarget/TourTargetView).
 *
 * "todoCreate" e "categories" sono suggerimenti contestuali, una volta sola:
 * alla prima lista aperta e dopo la prima categoria creata.
 */
export type TourId = "welcome" | "todoCreate" | "categories";

export type RouteName = "Home" | "ListDetail" | "Profile";

/** Posizione stimata di un elemento nativo (intestazione/tab bar), calcolata
 * in TourOverlay: `headerRight` = indice da destra tra i pulsanti
 * dell'intestazione (0 "+", 1 "⋯", 2 campanella, 3 assistente); `tab` =
 * indice della scheda su `of` schede. */
export type FixedRect = { headerRight: number } | { tab: number; of: number };

export interface TourStep {
  /** Id passato a useTourTarget()/TourTargetView nel componente target. */
  targetId?: string;
  /** Bersaglio nativo non misurabile con un ref (vedi FixedRect). */
  fixedRect?: FixedRect;
  /** Schermata intera senza bersaglio: benvenuto (con "Inizia il tour") o
   * finale (con "Crea la prima lista"). */
  screen?: "welcome" | "finish";
  title: string;
  description: string;
  /** Se presente, il tour naviga verso questa schermata prima dello step. */
  navigateTo?: { screen: RouteName; params?: Record<string, unknown> };
}

export interface TourDefinition {
  id: TourId;
  steps: TourStep[];
}

export const TOURS: Record<TourId, TourDefinition> = {
  welcome: {
    id: "welcome",
    steps: [
      {
        screen: "welcome",
        title: "Benvenuto su Taskly",
        description: "Un minuto per scoprire come organizzare le tue liste.",
      },
      {
        fixedRect: { headerRight: 0 },
        title: "Crea tutto da qui",
        description: "Il pulsante + apre il menu: Nuova lista, Nuova categoria, Trova utenti.",
      },
      {
        targetId: "category-picker-button",
        title: "Categorie",
        description: "Filtra le liste con le chip. Tieni premuta una chip per modificarla.",
      },
      {
        targetId: "home-first-list",
        title: "Le tue liste",
        description: "Tocca una card per aprirla, tienila premuta per vedere le azioni.",
      },
      {
        fixedRect: { headerRight: 1 },
        title: "Altre azioni",
        description: "Il menu ⋯: seleziona più liste, ordina, categorie A–Z, richieste di amicizia.",
      },
      {
        fixedRect: { headerRight: 3 },
        title: "Assistente",
        description: "Chiedi all'IA di creare liste, aggiungere e completare ToDo.",
      },
      {
        fixedRect: { tab: 1, of: 4 },
        title: "Amici",
        description: "Nella scheda Amici trovi persone, richieste e chi ha accesso alle tue liste.",
      },
      {
        screen: "finish",
        title: "Sei pronto!",
        description: "Crea la tua prima lista e inizia a organizzarti.",
      },
    ],
  },
  todoCreate: {
    id: "todoCreate",
    steps: [
      {
        targetId: "todo-input-field",
        title: "Aggiungi una ToDo",
        description: "Scrivi il nome e premi la freccia: quantità e descrizione sono facoltative.",
      },
      {
        targetId: "list-first-row",
        title: "Scorri la riga",
        description: "A destra completi, a sinistra modifichi, sposti o elimini (con Annulla).",
      },
      {
        targetId: "list-first-handle",
        title: "Riordina",
        description: "Tieni premuta la maniglia a destra e trascina per cambiare l'ordine.",
      },
    ],
  },
  categories: {
    id: "categories",
    steps: [
      {
        targetId: "category-picker-button",
        title: "Nuova categoria",
        description: "Filtra le tue liste per categoria: tocca una chip.",
      },
    ],
  },
};
