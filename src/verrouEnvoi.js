// Verrou d'envoi et messages d'erreur lisibles (CAPV Web).
//
//   const [envoi, garder] = useVerrou();
//   const submit = () => garder(submitBrut)();            // 2e clic (meme dans la meme fraction de seconde) = ignore
//   <button onClick={submit} disabled={envoi}>{envoi ? "Enregistrement..." : "Enregistrer"}</button>
//
// Le verrou (useRef) est pris tout de suite, avant tout "await" : il couvre aussi le temps de la verification du mot de passe.
// Il est toujours rendu dans "finally" : une erreur ne laisse jamais le bouton bloque.
import { useRef, useState, useCallback } from "react";

export function useVerrou() {
  const verrou = useRef(false);
  const [enCours, setEnCours] = useState(false);
  const garder = useCallback((fn) => async (...args) => {
    if (verrou.current) return undefined;
    verrou.current = true;
    setEnCours(true);
    try { return await fn(...args); }
    finally { verrou.current = false; setEnCours(false); }
  }, []);
  return [enCours, garder];
}

const REFUS_BASE = [
  ["cet eleve a ete supprime", "Cet élève a été supprimé : on ne peut plus le placer dans une classe."],
  ["la classe n'existe pas", "Cette classe n'existe plus. Actualisez la page."],
  ["la classe a ete supprimee", "Cette classe a été supprimée. Actualisez la page."],
  ["n'appartient pas a l'annee", "Cette classe n'appartient pas à l'année choisie."],
  ["la salle n'existe pas", "Cette salle n'existe plus. Actualisez la page."],
  ["la salle n'appartient pas", "Cette salle n'appartient pas à cette classe."]
];

// Traduit un refus de la base de donnees en phrase claire (sinon renvoie le message d'origine).
export function messageBase(e, parDefaut) {
  const m = String((e && e.message) || e || "");
  if (m.indexOf("ux_assignments_un_eleve_par_annee") >= 0) return "Cet élève est déjà placé dans une autre classe cette année. Actualisez la page.";
  if (m.indexOf("ux_assignments_eleve_classe_annee") >= 0) return "Cet élève est déjà assigné à cette classe pour cette année.";
  if (m.indexOf("ux_payroll_employe_periode") >= 0) return "Cet employé a déjà été payé pour cette période.";
  if (m.indexOf("Affectation refusee") >= 0) {
    const bas = m.toLowerCase();
    const trouve = REFUS_BASE.find((x) => bas.indexOf(x[0]) >= 0);
    if (trouve) return trouve[1];
  }
  if ((e && e.code === "23505") || m.indexOf("duplicate key") >= 0) return "Un enregistrement identique existe déjà (numéro déjà utilisé). Réessayez ou actualisez la page.";
  return m || parDefaut || "Erreur";
}
