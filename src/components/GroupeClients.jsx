import React from "react";
import "../planComptable.css";

// Groupe deroulant des comptes clients des eleves (par classe), pour le Bilan et la Balance. Affichage seulement.
//   groupe : element "groupe" de structurerGroupes   ouverts : Set des cles ouvertes   basculer(cle)
//   Les montants sont affichés par les fonctions recues (le Bilan et la Balance n'ont pas les memes colonnes)
const Chevron = ({ ouvert, onClick }) => (
  <button type="button" className="pc-chevron" aria-label={ouvert ? "Replier" : "Déplier"} onClick={(e) => { e.stopPropagation(); onClick(); }}>{ouvert ? "▾" : "▸"}</button>
);

// Bilan : lignes "receipt-line"
export function GroupeBilan({ groupe, ouverts, basculer, fmt }) {
  const ouvert = ouverts.has(groupe.cle);
  return (
    <div className="gc-groupe">
      <div className="receipt-line gc-entete" onClick={() => basculer(groupe.cle)} title="Afficher ou masquer les classes">
        <span className="gc-titre"><Chevron ouvert={ouvert} onClick={() => basculer(groupe.cle)} />{groupe.numero ? groupe.numero + " - " : ""}{groupe.nom}<span className="gc-petit">{groupe.nb} compte(s) d'élève, par classe</span></span>
        <strong>{fmt(groupe.totaux.solde)} HTG</strong>
      </div>
      {ouvert && groupe.classes.map((cl) => {
        const co = ouverts.has(cl.cle);
        return (
          <div key={cl.cle}>
            <div className="receipt-line gc-classe" onClick={() => basculer(cl.cle)}>
              <span className="gc-titre"><Chevron ouvert={co} onClick={() => basculer(cl.cle)} />{cl.nom}<span className="gc-petit">{cl.nb} élève(s)</span></span>
              <strong>{fmt(cl.totaux.solde)} HTG</strong>
            </div>
            {co && cl.lignes.map((r) => (
              <div key={r.id} className="receipt-line gc-eleve"><span>{r.numero} - {r.nom}</span><strong>{fmt(r.solde)} HTG</strong></div>
            ))}
            {co && cl.masquees > 0 && <div className="gc-note">{cl.masquees} compte(s) à zéro non affiché(s)</div>}
          </div>
        );
      })}
    </div>
  );
}

// Balance : lignes de tableau (colonnes Numero, Compte, Debit, Credit)
export function GroupeBalance({ groupe, ouverts, basculer, fmt }) {
  const ouvert = ouverts.has(groupe.cle);
  const col = (v) => (v > 0 ? fmt(v) : "-");
  return (
    <>
      <tr className="gc-entete" onClick={() => basculer(groupe.cle)} title="Afficher ou masquer les classes">
        <td>{groupe.numero}</td>
        <td><span className="gc-titre"><Chevron ouvert={ouvert} onClick={() => basculer(groupe.cle)} />{groupe.nom}<span className="gc-petit">{groupe.nb} compte(s) d'élève, par classe</span></span></td>
        <td>{col(groupe.totaux.solde_debit)}</td><td>{col(groupe.totaux.solde_credit)}</td>
      </tr>
      {ouvert && groupe.classes.map((cl) => {
        const co = ouverts.has(cl.cle);
        return (
          <React.Fragment key={cl.cle}>
            <tr className="gc-classe" onClick={() => basculer(cl.cle)}>
              <td></td>
              <td><span className="gc-titre"><Chevron ouvert={co} onClick={() => basculer(cl.cle)} />{cl.nom}<span className="gc-petit">{cl.nb} élève(s)</span></span></td>
              <td>{col(cl.totaux.solde_debit)}</td><td>{col(cl.totaux.solde_credit)}</td>
            </tr>
            {co && cl.lignes.map((r) => (
              <tr key={r.id} className="gc-eleve"><td>{r.numero}</td><td>{r.nom}</td><td>{col(r.solde_debit)}</td><td>{col(r.solde_credit)}</td></tr>
            ))}
            {co && cl.masquees > 0 && <tr><td></td><td colSpan="3" className="gc-note">{cl.masquees} compte(s) à zéro non affiché(s)</td></tr>}
          </React.Fragment>
        );
      })}
    </>
  );
}
