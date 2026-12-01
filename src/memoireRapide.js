// "Memoire rapide" : privilege accorde par l'administrateur, appareil par appareil (page Appareils, capacite memoire_rapide).
// Un appareil qui l'a : le site retrouve le module ouvert apres F5 (et, plus tard, garde des donnees de reference sur l'appareil).
// Un appareil qui ne l'a pas : rien n'est garde, F5 renvoie au tableau de bord (comportement d'origine).
// Le serveur reste la reference : DeviceContext relit la capacite a chaque ouverture et met ce drapeau local a jour.
// Le drapeau local ne sert qu'a decider tout de suite, sans attendre le reseau, si l'appareil avait le privilege la derniere fois.
export const CAP_MEMOIRE = "memoire_rapide";
const CLE = "capv_memoire_rapide";

export function memoireRapideLocale() {
  try { return window.localStorage.getItem(CLE) === "1"; } catch (e) { return false; }
}

export function memoriserMemoireRapide(oui) {
  try {
    if (oui) window.localStorage.setItem(CLE, "1");
    else window.localStorage.removeItem(CLE);
  } catch (e) { /* stockage indisponible : l'appareil se comporte comme sans privilege */ }
}
