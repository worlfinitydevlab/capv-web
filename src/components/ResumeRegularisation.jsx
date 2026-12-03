import React from "react";
import { fmt, nomEleve } from "../comptesVue.js";
import { resumePlans } from "../regularisationFactures.js";
import "../planComptable.css";

const fl = (a, b) => (Number(a) === Number(b) ? fmt(b) : fmt(a) + " → " + fmt(b));

// Apercu de ce qui va changer dans les factures (et au grand livre) : rien n'est ecrit tant que la personne n'a pas confirme.
//   plans : plans calcules par regularisationFactures.js   manque : comptes comptables introuvables   libelleCompte : "4500" etc.
export default function ResumeRegularisation({ plans, manque, titreEcritures }) {
  const lignesPlans = (plans || []).filter((p) => p.lignes.length > 0);
  const r = resumePlans(plans || []);
  const plusieurs = lignesPlans.length > 1;
  const avecMontant = lignesPlans.some((p) => p.lignes.some((l) => l.brutAvant !== l.brutApres));
  const note = (l) => {
    const n = [];
    if (l.tropPercu > 0) n.push("Trop-perçu " + fmt(l.tropPercu));
    if (!l.changeFacture) n.push("Écriture seulement");
    else if (l.nomApres !== l.nom) n.push("Nouveau nom");
    if (l.echeanceApres !== l.echeanceAvant && l.changeFacture && l.brutAvant === l.brutApres && l.reductionAvant === l.reductionApres) n.push("Nouvelle échéance");
    return n.join(" · ");
  };
  return (
    <>
      <div className="pc-defile" data-testid="rg-tableau">
        <table className="data-table">
          <thead>
            <tr>
              {plusieurs && <th>Élève</th>}
              <th>Facture</th>
              {avecMontant && <th style={{ textAlign: "right" }}>Montant</th>}
              <th style={{ textAlign: "right" }}>Réduction</th>
              <th style={{ textAlign: "right" }}>À payer</th>
              <th style={{ textAlign: "right" }}>Payé</th>
              <th>Remarque</th>
            </tr>
          </thead>
          <tbody>
            {lignesPlans.map((p) => p.lignes.map((l, i) => (
              <tr key={l.factureId} data-testid="rg-ligne">
                {plusieurs && <td>{i === 0 ? <><strong>{nomEleve(p.eleve)}</strong><span className="wf-petit">{p.eleve.matricule || ""}</span></> : ""}</td>}
                <td><strong>{l.nomApres || l.nom}</strong><span className="wf-petit">{l.numero}</span></td>
                {avecMontant && <td style={{ textAlign: "right" }}>{fl(l.brutAvant, l.brutApres)}</td>}
                <td style={{ textAlign: "right" }}>{fl(l.reductionAvant, l.reductionApres)}</td>
                <td style={{ textAlign: "right" }}>{fl(l.netAvant, l.netApres)}</td>
                <td style={{ textAlign: "right" }}>{fmt(l.paye)}</td>
                <td style={{ color: l.tropPercu > 0 ? "var(--err)" : "var(--text-dim)", fontSize: "12px" }}>{note(l)}</td>
              </tr>
            )))}
            {r.factures === 0 && <tr><td colSpan={plusieurs ? 7 : 6} className="table-empty">Aucune facture à modifier.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="wf-texte" data-testid="rg-total">
        <strong>{r.factures} facture(s)</strong> pour {r.eleves} élève(s)
        {r.brut !== 0 ? " · montant " + (r.brut > 0 ? "+" : "−") + fmt(Math.abs(r.brut)) : ""}
        {" · réduction " + (r.reduction >= 0 ? "+" : "−") + fmt(Math.abs(r.reduction))}
        {" · à payer " + (r.net >= 0 ? "+" : "−") + fmt(Math.abs(r.net))}
        {" · " + r.ecritures + " écriture(s) au grand livre"}
      </p>
      {r.nbTropPercu > 0 && (
        <div className="wf-avis" role="status" data-testid="rg-trop-percu">
          <strong>Trop-perçu</strong>
          <div>{r.nbTropPercu} facture(s) ont déjà reçu plus que leur nouveau montant ({fmt(r.tropPercu)} en tout). Le compte de l'élève passera en crédit : à rembourser ou à reporter. Rien n'est remboursé automatiquement.</div>
        </div>
      )}
      {manque && manque.length > 0 && (
        <div className="login-error" data-testid="rg-manque">Le compte {manque.join(", ")} est introuvable dans le plan comptable : les écritures ne peuvent pas être passées. Créez-le dans le Plan comptable, puis recommencez. Rien n'a été modifié.</div>
      )}
      {titreEcritures && <p className="wf-petit">{titreEcritures}</p>}
    </>
  );
}
