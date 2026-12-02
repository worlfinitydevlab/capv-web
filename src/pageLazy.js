import { lazy } from "react";

// Chaque page du site est un "morceau" de code telecharge seulement quand on l'ouvre.
// Apres une mise en ligne, un onglet reste parfois ouvert sur l'ancienne version : les anciens morceaux n'existent plus sur le serveur.
// Dans ce cas (et seulement si la connexion marche), le site se recharge tout seul UNE fois pour prendre la nouvelle version.
// Le drapeau garde l'heure du rechargement : pas de deuxieme rechargement automatique pendant 60 secondes (jamais de boucle).
// Si la page reste introuvable, PageSuspense.jsx affiche un message avec un bouton "Recharger".
const CLE = "capv_morceau_recharge";
const DELAI = 60000;

function rechargementRecent() {
  try {
    const t = Number(sessionStorage.getItem(CLE));
    return t > 0 && Date.now() - t < DELAI;
  } catch (e) { return true; }   // stockage indisponible : on ne recharge pas (pas de risque de boucle)
}

export function chargerMorceau(importer) {
  return importer().catch((e) => {
    const enLigne = typeof navigator === "undefined" || navigator.onLine !== false;
    if (enLigne && !rechargementRecent()) {
      try { sessionStorage.setItem(CLE, String(Date.now())); } catch (x) { throw e; }
      window.location.reload();
      return new Promise(() => {});   // la page repart de zero : rien a afficher entre-temps
    }
    throw e;
  });
}

// Bouton "Recharger" : la personne decide elle-meme, on repart propre
export function oublierRechargement() { try { sessionStorage.removeItem(CLE); } catch (e) {} }

export function pageLazy(importer) {
  const C = lazy(() => chargerMorceau(importer));
  C.precharger = importer;   // utilise par App.jsx pour commencer le telechargement avant la fin du chargement des droits
  return C;
}
