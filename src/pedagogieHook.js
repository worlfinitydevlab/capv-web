// Tableau de bord Pedagogie, vague 2 : chargement d'un bloc (en cours / chiffres / erreur avec "Reessayer").
// Un chargement perime (l'annee ou le lecteur a change, ou le bloc a ete ferme) est ignore : jamais de chiffres d'une autre annee.
import { useState, useEffect, useRef } from "react";

// Meme formule que les autres pages (BandeauLecture) : une lecture en echec n'affiche aucun chiffre
export function messageLectureBloc(e, quoi) {
  const m = e && e.message ? e.message : String(e || "erreur inconnue");
  return "Lecture impossible : " + m + ". " + (quoi || "Les chiffres de ce bloc") + " ne sont pas affichés de façon fiable. Vérifiez la connexion puis réessayez.";
}

// charger(estActuel) -> promesse des donnees ; relu quand `lecteur`, `cle` ou le bouton "Reessayer" changent.
export function useLecture(lecteur, charger, cle, quoi) {
  const [etat, setEtat] = useState({ statut: lecteur ? "charge" : "inactif", donnees: null, erreur: "" });
  const [essai, setEssai] = useState(0);
  const version = useRef(0);
  useEffect(() => {
    if (!lecteur) { setEtat({ statut: "inactif", donnees: null, erreur: "" }); return undefined; }
    const v = ++version.current;
    const estActuel = () => v === version.current;
    setEtat({ statut: "charge", donnees: null, erreur: "" });
    Promise.resolve().then(() => charger(estActuel)).then(
      (donnees) => { if (estActuel()) setEtat({ statut: "ok", donnees, erreur: "" }); },
      (e) => { if (e && e.annule) return; if (estActuel()) setEtat({ statut: "erreur", donnees: null, erreur: messageLectureBloc(e, quoi) }); }
    );
    return () => { version.current++; };
  }, [lecteur, essai, cle]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { ...etat, reessayer: () => setEssai((n) => n + 1) };
}

export const pl = (n, un, plusieurs) => (Number(n) > 1 ? plusieurs : un);
