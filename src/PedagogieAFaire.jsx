import React from "react";
import "./pedagogieVague2.css";
import BandeauLecture from "./BandeauLecture.jsx";
import { peutOuvrir } from "./permissionsCatalog.js";
import { chargerAFaire, chargerControlesIncomplets } from "./pedagogieCharge.js";
import { jourLocal, fmtEntier } from "./pedagogieStats.js";
import { useLecture, pl } from "./pedagogieHook.js";

// "A faire" : 6 cartes cliquables en haut du tableau de bord Pedagogie. Chaque carte n'apparait que si le role peut ouvrir la page qu'elle ouvre.
const CARTES = [
  { id: "sans-classe", page: "assignments", pageNom: "Assignations", titre: "Élèves sans classe" },
  { id: "attente", page: "examens_admission", pageNom: "Examens d'admission", titre: "Inscriptions en attente" },
  { id: "sans-enseignant", page: "matieres", pageNom: "Matières & Enseignants", titre: "Matières sans enseignant" },
  { id: "controles", page: "saisie-notes", pageNom: "Saisie des notes", titre: "Contrôles incomplets" },
  { id: "periodes", page: "notes", pageNom: "Notes & Évaluations", titre: "Périodes à fermer" },
  { id: "fiches", page: "students", pageNom: "Élèves", titre: "Fiches élèves incomplètes" }
];

function Carte({ c, valeur, hint, ton, onOuvrir, chargement, panne, onRetry }) {
  const classe = "pd-card pg2-carte" + (ton ? " " + ton : "");
  return (
    <div className={classe} data-testid={"pg2-carte-" + c.id} onClick={onOuvrir}>
      <div className="pd-lbl">{c.titre}</div>
      <div className={"pd-val" + (chargement || panne ? " mute" : "")} data-testid={"pg2-valeur-" + c.id}>{chargement ? "…" : panne ? "—" : fmtEntier(valeur)}</div>
      <div className="pd-hint" data-testid={"pg2-hint-" + c.id}>{chargement ? "calcul en cours" : panne ? "lecture impossible" : hint}</div>
      {panne
        ? <button type="button" className="pg2-ouvrir" data-testid={"pg2-retry-" + c.id} title={panne} onClick={(e) => { e.stopPropagation(); onRetry(); }}>{"Réessayer"}</button>
        : <button type="button" className="pg2-ouvrir" data-testid={"pg2-ouvrir-" + c.id}>{"Ouvrir " + c.pageNom + " →"}</button>}
    </div>
  );
}

export default function PedagogieAFaire({ d, lecteur, anneeId, can, onNavigate }) {
  const droit = (page) => !can || peutOuvrir(can, page, "pedagogie");
  const visibles = CARTES.filter((c) => droit(c.page));
  const voir = { matieres: droit("matieres"), periodes: droit("notes"), eleves: droit("students") };
  const voirControles = droit("saisie-notes");
  const surMesure = visibles.length > 0 ? lecteur : null;
  const p1 = useLecture(surMesure, () => chargerAFaire({ lecteur, anneeId, voir, aujourdhui: jourLocal() }), anneeId, "Les chiffres de « À faire »");
  const p2 = useLecture(surMesure && voirControles ? lecteur : null, (estActuel) => chargerControlesIncomplets({ lecteur, anneeId, aujourdhui: jourLocal(), estActuel }), anneeId, "Ce chiffre");
  if (!d || !visibles.length) return null;           // le tableau de bord n'est pas encore charge, ou le role n'ouvre aucune de ces pages
  const ouvrir = (page) => () => { if (onNavigate) onNavigate(page); };
  const a = p1.donnees || {};
  const carte = (c) => {
    const base = { c, onOuvrir: ouvrir(c.page) };
    const zero = (v, hint, tonSiPlein) => ({ valeur: v, hint: v === 0 ? "Rien à faire ✓" : hint, ton: v === 0 ? "good" : tonSiPlein });
    const attente = p1.statut === "charge";
    if (c.id === "sans-classe") return <Carte {...base} {...zero(d.a_assigner, "à assigner", "warn")} />;
    if (c.id === "attente") return <Carte {...base} {...zero(d.en_attente, "examen d'admission à saisir", "warn")} />;
    if (c.id === "sans-enseignant") {
      const s = a.sansEnseignant;
      return <Carte {...base} chargement={attente} {...(s ? zero(s.matieres, "dans " + s.classes + " " + pl(s.classes, "classe", "classes"), "bad") : {})} />;
    }
    if (c.id === "controles") {
      if (p2.statut === "erreur") return <Carte {...base} panne={p2.erreur} onRetry={p2.reessayer} />;
      const r = p2.donnees;
      return <Carte {...base} chargement={p2.statut === "charge"} {...(r ? zero(r.controles, r.notes + " " + pl(r.notes, "note manquante", "notes manquantes"), "warn") : {})} />;
    }
    if (c.id === "periodes") {
      const f = a.aFermer;
      const noms = f && f.length && f.length <= 2 ? f.map((p) => p.nom).join(", ") + " " : "";
      return <Carte {...base} chargement={attente} {...(f ? zero(f.length, noms + pl(f.length, "terminée", "terminées") + ", saisie encore ouverte", "warn") : {})} />;
    }
    return <Carte {...base} chargement={attente} {...(a.fiches !== null && a.fiches !== undefined ? zero(a.fiches, "sexe ou date de naissance manquants", "") : {})} />;
  };
  return (
    <div className="pd-section pg2-bloc" data-testid="pg2-afaire">
      <h3>{"À faire"}<small>{"(cliquer pour ouvrir la page)"}</small></h3>
      {p1.statut === "erreur"
        ? <BandeauLecture erreur={p1.erreur} onRetry={() => { p1.reessayer(); if (voirControles) p2.reessayer(); }} />
        : <div className="pg2-grille">{visibles.map((c) => <React.Fragment key={c.id}>{carte(c)}</React.Fragment>)}</div>}
    </div>
  );
}
