import React, { useMemo } from "react";
import { optionsFiltres, changerFiltre, filtreActif, FILTRE_VIDE } from "../programmeEleves.js";

// Barre de filtres d'une liste d'eleves de programme : recherche, Section, Classe, Salle.
//   lignes   : toutes les lignes du programme (voir lignesProgramme)
//   filtre   : { section, classe, salle, q }
//   onChange : recoit le nouveau filtre
//   ordre    : ordre des classes (Regles academiques), pour classer les classes et les sections
//   affiches : nombre d'eleves apres filtre
// Programme d'UNE section : pas de choix de section (elle est rappelee), puis Classe et Salle.
// Programme de TOUT l'etablissement (ou de plusieurs sections) : Section, puis Classe, puis Salle.
const champ = { padding: "9px 12px", borderRadius: "10px", border: "1.5px solid var(--line)", background: "var(--bg-soft)", fontSize: "14px", maxWidth: "100%" };

export default function FiltresEleves({ lignes, filtre, onChange, ordre, affiches }) {
  const opt = useMemo(() => optionsFiltres(lignes, ordre, filtre), [lignes, ordre, filtre.section, filtre.classe]);
  const actif = filtreActif(filtre);
  const modifier = (cle, valeur) => onChange(changerFiltre(filtre, cle, valeur));
  return (
    <div className="form-card" style={{ marginBottom: "14px", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }} data-testid="filtres-eleves">
      <input value={filtre.q} onChange={(e) => modifier("q", e.target.value)} placeholder="Chercher dans la liste..." style={{ ...champ, width: "220px" }} aria-label="Chercher dans la liste" />
      {opt.sections.length > 1 && (
        <select value={filtre.section} onChange={(e) => modifier("section", e.target.value)} style={champ} aria-label="Section">
          <option value="">Toutes les sections</option>
          {opt.sections.map((s) => <option key={s.id} value={s.id}>{s.nom} ({s.n})</option>)}
        </select>
      )}
      {opt.sections.length === 1 && <span className="badge badge-blue" title="Ce programme concerne une seule section">Section : {opt.sections[0].nom}</span>}
      <select value={filtre.classe} onChange={(e) => modifier("classe", e.target.value)} style={champ} aria-label="Classe">
        <option value="">Toutes les classes</option>
        {opt.classes.map((c) => <option key={c.id} value={c.id}>{c.nom} ({c.n})</option>)}
      </select>
      <select value={filtre.salle} onChange={(e) => modifier("salle", e.target.value)} style={champ} disabled={!filtre.classe} aria-label="Salle">
        <option value="">{filtre.classe ? "Toutes les salles" : "Salle (choisir d'abord une classe)"}</option>
        {opt.salles.map((x) => <option key={x.id} value={x.id}>{x.nom} ({x.n})</option>)}
      </select>
      {actif && <button className="btn-gray-cancel btn-sm" onClick={() => onChange(FILTRE_VIDE)}>Réinitialiser</button>}
      <span style={{ marginLeft: "auto", fontSize: "13px", color: "var(--text-soft)" }} data-testid="filtres-compte">
        {affiches} élève{affiches > 1 ? "s" : ""}{affiches !== lignes.length ? " sur " + lignes.length : ""}
      </span>
    </div>
  );
}
