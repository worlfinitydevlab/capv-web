import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "../AuthContext.jsx";
import { getAuthedClient } from "../supabaseClient.js";
import { Fenetre, Bascule, Resume } from "../pedagogie/Fenetre.jsx";
import { lireToutes, sansAccentMin } from "../comptesOutils.js";
import { fmt, nomEleve, lireParLots, etatFactures, LIBELLE_ETAT, CLASSE_ETAT } from "../comptesVue.js";
import "../planComptable.css";

const jour = (d) => String(d || "").slice(0, 10);
const cmpFr = (a, b) => String(a || "").localeCompare(String(b || ""), "fr", { numeric: true, sensitivity: "base" });

// Un frais d'une classe : tous les eleves avec leur facture, ce qu'ils ont paye (chaque recu) et ce qui reste.
// Les eleves places dans la classe qui n'ont pas de facture pour ce frais sont listes a part. Lecture seule.
//   frais : ligne class_fees { id, nom, montant, monnaie, class_uuid }   classe : { id, nom }   annee : annee en cours
export default function FraisEleves({ frais, classe, annee, fermer }) {
  const { token } = useAuth();
  const [donnees, setDonnees] = useState(null);
  const [erreur, setErreur] = useState("");
  const [filtre, setFiltre] = useState("tous");
  const [recherche, setRecherche] = useState("");
  const [ouvert, setOuvert] = useState("");

  useEffect(() => {
    let vivant = true;
    setDonnees(null); setErreur(""); setOuvert("");
    (async () => {
      const supabase = getAuthedClient(token);
      const factures = await lireToutes(supabase, "client_factures", "*", (q) => q.eq("class_fee_uuid", frais.id));
      const paiements = await lireParLots(supabase, "payments", "*", "facture_uuid", factures.map((f) => f.id));
      const places = await lireToutes(supabase, "assignments", "student_uuid", (q) => { const r = q.eq("class_uuid", classe.id).is("deleted_at", null); return annee ? r.eq("academic_year_uuid", annee.id) : r; });
      const idsPlaces = places.map((a) => a.student_uuid);
      const eleves = await lireParLots(supabase, "students", "id, matricule, nom, prenom, deleted_at", "id", factures.map((f) => f.student_uuid).concat(idsPlaces));
      if (vivant) setDonnees({ factures: etatFactures(factures, paiements), paiements, idsPlaces: new Set(idsPlaces), eleves });
    })().catch((e) => { if (vivant) setErreur("Lecture impossible : " + ((e && e.message) || "erreur")); });
    return () => { vivant = false; };
  }, [frais.id, classe.id, token, annee && annee.id]);

  const lignes = useMemo(() => {
    if (!donnees) return [];
    const factParEleve = new Map(), payParFacture = new Map();
    for (const f of donnees.factures) { const l = factParEleve.get(f.student_uuid) || []; l.push(f); factParEleve.set(f.student_uuid, l); }
    for (const p of donnees.paiements) { const l = payParFacture.get(p.facture_uuid) || []; l.push(p); payParFacture.set(p.facture_uuid, l); }
    const sortie = [];
    for (const e of donnees.eleves) {
      const fs = factParEleve.get(e.id) || [];
      const actives = fs.filter((f) => !f.annulee);
      if (actives.length === 0) {
        if (fs.length === 0 && !donnees.idsPlaces.has(e.id)) continue;
        sortie.push({ eleve: e, factures: fs, etat: fs.length ? "annulee" : "non_facture", net: 0, paye: 0, reste: 0, recus: [] });
        continue;
      }
      const net = actives.reduce((s, f) => s + f.net, 0), paye = actives.reduce((s, f) => s + f.paye, 0), reste = actives.reduce((s, f) => s + f.reste, 0);
      const recus = actives.flatMap((f) => (payParFacture.get(f.id) || []).map((p) => ({ ...p, facture: f.numero }))).sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
      sortie.push({ eleve: e, factures: actives, etat: reste === 0 ? "payee" : (paye > 0 ? "partielle" : "impayee"), net, paye, reste, recus });
    }
    return sortie.sort((a, b) => cmpFr(a.eleve.nom, b.eleve.nom) || cmpFr(a.eleve.prenom, b.eleve.prenom));
  }, [donnees]);

  const facturees = lignes.filter((l) => l.factures.length > 0 && l.etat !== "annulee");
  const nbNon = lignes.filter((l) => l.etat === "non_facture").length;
  const somme = (cle) => facturees.reduce((s, l) => s + l[cle], 0);
  const compte = (etat) => lignes.filter((l) => l.etat === etat).length;
  const mot = sansAccentMin(recherche);
  const visibles = lignes.filter((l) => (filtre === "tous" || l.etat === filtre) && (!mot || sansAccentMin([l.eleve.matricule, l.eleve.nom, l.eleve.prenom].join(" ")).indexOf(mot) >= 0));
  const monnaie = frais.monnaie || "HTG";

  return (
    <Fenetre
      titre={"Frais : " + frais.nom}
      sousTitre={"Classe " + classe.nom + " · " + fmt(frais.montant) + " " + monnaie + " par élève" + (annee ? " · année " + (annee.nom || "") : "")}
      largeur="1060px"
      fermer={fermer}
      pied={<button type="button" className="btn-gray-cancel" onClick={fermer}>Fermer</button>}
    >
      {erreur && <div className="login-error">{erreur}</div>}
      {!erreur && !donnees && <p className="wf-texte">Chargement des élèves et de leurs transactions...</p>}
      {donnees && (
        <>
          <Resume lignes={[["Élèves facturés", String(facturees.length)], ["À payer (réductions déduites)", fmt(somme("net")) + " " + monnaie], ["Payé", fmt(somme("paye")) + " " + monnaie], ["Reste à payer", fmt(somme("reste")) + " " + monnaie]]} />
          {nbNon > 0 && <div className="wf-avis"><strong>{nbNon} élève(s) placé(s) sans facture pour ce frais</strong><div>Ils n'apparaissent pas à la Caisse pour ce frais. Utilise « Facturer les élèves déjà placés » dans la fenêtre des frais de la classe.</div></div>}
          <div className="pc-outils">
            <input type="search" className="wf-recherche" value={recherche} placeholder="Chercher un élève (nom, matricule)..." onChange={(e) => setRecherche(e.target.value)} />
            <Bascule valeur={filtre} onChange={setFiltre} options={[["tous", "Tous (" + lignes.length + ")"], ["payee", "Payés (" + compte("payee") + ")"], ["partielle", "Partiels (" + compte("partielle") + ")"], ["impayee", "Impayés (" + compte("impayee") + ")"], ["non_facture", "Non facturés (" + nbNon + ")"]]} />
          </div>
          <div className="pc-defile">
            <table className="data-table">
              <thead><tr><th>Matricule</th><th>Élève</th><th>Facture</th><th className="pc-droite">À payer</th><th className="pc-droite">Payé</th><th className="pc-droite">Reste</th><th>État</th><th className="pc-droite">Reçus</th></tr></thead>
              <tbody>
                {visibles.length === 0 && <tr><td colSpan="8" className="table-empty">{lignes.length === 0 ? "Aucun élève n'est facturé ni placé pour ce frais." : "Aucun élève ne correspond."}</td></tr>}
                {visibles.map((l) => (
                  <React.Fragment key={l.eleve.id}>
                    <tr className={l.recus.length || l.factures.length ? "pc-cliquable" : ""} onClick={() => setOuvert(ouvert === l.eleve.id ? "" : l.eleve.id)}>
                      <td>{l.eleve.matricule}</td>
                      <td><strong>{nomEleve(l.eleve)}</strong>{l.eleve.deleted_at ? <span className="wf-petit">Élève supprimé</span> : null}</td>
                      <td>{l.factures.map((f) => f.numero).join(", ") || "—"}</td>
                      <td className="pc-droite">{l.factures.length && l.etat !== "annulee" ? fmt(l.net) : ""}</td>
                      <td className="pc-droite">{l.factures.length && l.etat !== "annulee" ? fmt(l.paye) : ""}</td>
                      <td className="pc-droite">{l.factures.length && l.etat !== "annulee" ? <strong>{fmt(l.reste)}</strong> : ""}</td>
                      <td>{l.etat === "non_facture" ? <span className="badge badge-gray">Non facturé</span> : <span className={CLASSE_ETAT[l.etat]}>{LIBELLE_ETAT[l.etat]}</span>}</td>
                      <td className="pc-droite">{l.recus.length || ""}</td>
                    </tr>
                    {ouvert === l.eleve.id && (
                      <tr className="pc-detail"><td colSpan="8">
                        {l.factures.map((f) => (
                          <p key={f.id} className="pc-note">Facture {f.numero} : {fmt(f.montant_brut)} {monnaie}{Number(f.reduction) ? ", réduction " + fmt(f.reduction) : ""}, à payer {fmt(f.net)}.</p>
                        ))}
                        {l.recus.length === 0 ? <p className="pc-note">Aucun paiement pour ce frais.</p> : (
                          <table className="data-table pc-interne">
                            <thead><tr><th>Reçu</th><th>Date</th><th className="pc-droite">Montant</th><th>Caissier</th><th>État</th></tr></thead>
                            <tbody>
                              {l.recus.map((p) => (
                                <tr key={p.id} style={{ opacity: p.statut && p.statut !== "valide" ? 0.55 : 1 }}>
                                  <td>{p.receipt_number}</td><td>{jour(p.created_at)}</td><td className="pc-droite">{fmt(p.montant)} {p.monnaie || monnaie}</td><td>{p.nom_caissier || ""}</td>
                                  <td>{p.statut && p.statut !== "valide" ? <span className="badge badge-gray">Annulé</span> : <span className="badge badge-ok">Valide</span>}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Fenetre>
  );
}
