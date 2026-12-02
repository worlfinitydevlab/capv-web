// Lecture fiable des chiffres d'argent (Lot 1 de la modernisation des finances).
// Le serveur ne renvoie jamais plus de 1000 lignes par lecture : tout total d'argent doit lire TOUTES les lignes.
//   - lireToutes(supabase, table, colonnes, filtre)  : lit une table en entier, par pages de 1000
//   - lireParLots(supabase, table, colonnes, colonneIn, ids, filtre) : idem pour une liste d'identifiants (par lots de 80)
// Si une lecture echoue, ces fonctions LEVENT une erreur : la page affiche alors un message clair
// (voir BandeauLecture) au lieu d'un total faux calcule sur des lignes manquantes.
import { lireToutes } from "./comptesOutils.js";
import { lireParLots } from "./comptesVue.js";

export { lireToutes, lireParLots };

export function messageLecture(e) {
  const m = e && e.message ? e.message : String(e || "erreur inconnue");
  return "Lecture impossible : " + m + ". Les chiffres de cette page ne sont pas affichés de façon fiable. Vérifiez la connexion puis réessayez.";
}
